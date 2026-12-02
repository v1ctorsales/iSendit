-- 004: funções (RPC) chamadas só pelo servidor, com a service role. Depende da 002 e da 003.
-- Compatível com o código antigo: só cria funções novas, que ele não chama.
--
-- Todas: security invoker, search_path fixo, cada chamada é uma transação (tudo ou nada),
-- execute revogado de public/anon/authenticated.
--
-- Erros de negócio usam SQLSTATE próprio, que o servidor traduz:
--   IS404 = localidade não encontrada  → HTTP 404
--   IS409 = já existe uma localidade com esse nome → HTTP 409
--
-- As colunas de empresa são text com o uuid em minúsculas; os parâmetros são uuid (validados) e
-- comparados como texto.

-- ---------------------------------------------------------------------------------------------
-- Renomeia a localidade e tudo que aponta para ela pelo nome (corrige B7).
-- ---------------------------------------------------------------------------------------------
create or replace function public.renomear_localidade(p_empresa uuid, p_antigo text, p_novo text)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_empresa text := p_empresa::text;
  v_interfaces integer := 0;
  v_objetos integer := 0;
  v_tarefas integer := 0;
begin
  if p_antigo = p_novo then
    return jsonb_build_object('interfaces', 0, 'objetos', 0, 'tarefas', 0);
  end if;

  if exists (select 1 from localidades where empresa = v_empresa and nome = p_novo) then
    raise exception 'Já existe uma localidade com esse nome' using errcode = 'IS409';
  end if;

  update localidades set nome = p_novo where empresa = v_empresa and nome = p_antigo;
  if not found then
    raise exception 'Localidade não encontrada' using errcode = 'IS404';
  end if;

  -- Órfãos que já tinham o nome novo (de renomes do código antigo) não pertencem a esta localidade:
  -- sem isso, eles se misturariam a ela (e os objetos esbarrariam no unique).
  delete from interfaces where empresa = v_empresa and localidade = p_novo;
  delete from objetos where empresa = v_empresa and localidade = p_novo;

  update interfaces set localidade = p_novo where empresa = v_empresa and localidade = p_antigo;
  get diagnostics v_interfaces = row_count;

  update objetos set localidade = p_novo where empresa = v_empresa and localidade = p_antigo;
  get diagnostics v_objetos = row_count;

  update tasks set localidade = p_novo where empresa_destino_uuid = v_empresa and localidade = p_antigo;
  get diagnostics v_tarefas = row_count;

  return jsonb_build_object('interfaces', v_interfaces, 'objetos', v_objetos, 'tarefas', v_tarefas);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Exclui a localidade com interfaces e objetos (a outra metade do B7). As tarefas ficam (histórico).
-- Idempotente: localidade inexistente devolve zeros.
-- ---------------------------------------------------------------------------------------------
create or replace function public.excluir_localidade(p_empresa uuid, p_nome text)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_empresa text := p_empresa::text;
  v_interfaces integer := 0;
  v_objetos integer := 0;
  v_localidades integer := 0;
begin
  delete from interfaces where empresa = v_empresa and localidade = p_nome;
  get diagnostics v_interfaces = row_count;

  delete from objetos where empresa = v_empresa and localidade = p_nome;
  get diagnostics v_objetos = row_count;

  delete from localidades where empresa = v_empresa and nome = p_nome;
  get diagnostics v_localidades = row_count;

  return jsonb_build_object('localidades', v_localidades, 'interfaces', v_interfaces, 'objetos', v_objetos);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Importa o config de uma localidade numa transação só (B12).
--   p_interfaces: [{ "nome": "port1 (alias: WAN)" }, ...]          (na ordem de exibição)
--   p_objetos:    [{ "nome": "...", "tipo": "...", "info": "..." }, ...]
-- Apaga as interfaces e os objetos da localidade, MENOS os objetos criados por tarefa que ainda
-- está aberta ou em andamento (ainda não foram aplicados no firewall). Se o config trouxer um
-- objeto com o mesmo nome de um desses, o do config vence (já existe no firewall).
-- Nomes repetidos na entrada contam uma vez (a primeira ocorrência).
-- ---------------------------------------------------------------------------------------------
create or replace function public.importar_config(
  p_empresa uuid,
  p_localidade text,
  p_interfaces jsonb,
  p_objetos jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_empresa text := p_empresa::text;
  v_interfaces integer := 0;
  v_objetos integer := 0;
  v_mantidos integer := 0;
begin
  if not exists (select 1 from localidades where empresa = v_empresa and nome = p_localidade) then
    raise exception 'Localidade não encontrada' using errcode = 'IS404';
  end if;

  delete from interfaces where empresa = v_empresa and localidade = p_localidade;

  delete from objetos o
   where o.empresa = v_empresa
     and o.localidade = p_localidade
     and not (
       o.origem = 'tarefa'
       and exists (
         select 1 from tasks t
          where t.id = o.tarefa_id and t.status in ('aberto', 'em_andamento')
       )
     );

  insert into interfaces (nome, localidade, empresa)
  select e.nome, p_localidade, v_empresa
    from (
      select x.value ->> 'nome' as nome, min(x.ordinality) as ordem
        from jsonb_array_elements(coalesce(p_interfaces, '[]'::jsonb)) with ordinality as x
       where coalesce(x.value ->> 'nome', '') <> ''
       group by 1
    ) e
   order by e.ordem;
  get diagnostics v_interfaces = row_count;

  insert into objetos (nome, tipo, info, localidade, empresa, origem, tarefa_id)
  select o.nome, o.tipo, o.info, p_localidade, v_empresa, 'import', null
    from (
      select distinct on (x.value ->> 'nome')
             x.value ->> 'nome' as nome,
             x.value ->> 'tipo' as tipo,
             x.value ->> 'info' as info,
             x.ordinality as ordem
        from jsonb_array_elements(coalesce(p_objetos, '[]'::jsonb)) with ordinality as x
       where coalesce(x.value ->> 'nome', '') <> ''
       order by x.value ->> 'nome', x.ordinality
    ) o
   order by o.ordem
  on conflict (nome, empresa, localidade) do update
     set tipo = excluded.tipo, info = excluded.info, origem = 'import', tarefa_id = null;
  get diagnostics v_objetos = row_count;

  select count(*) into v_mantidos
    from objetos
   where empresa = v_empresa and localidade = p_localidade and origem = 'tarefa';

  return jsonb_build_object(
    'interfaces', v_interfaces,
    'objetos', v_objetos,
    'objetos_de_tarefa_mantidos', v_mantidos
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Contagem de tarefas por status, para os filtros da lista.
-- ---------------------------------------------------------------------------------------------
create or replace function public.contar_tarefas(p_empresa uuid, p_papel text)
returns table (status text, total bigint)
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  if p_papel = 'pai' then
    return query
      select t.status, count(*) from tasks t where t.empresa_destino_uuid = p_empresa::text group by t.status;
  elsif p_papel = 'filha' then
    return query
      select t.status, count(*) from tasks t where t.empresa_origem_uuid = p_empresa group by t.status;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Só o servidor (service role) executa.
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.renomear_localidade(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.excluir_localidade(uuid, text) from public, anon, authenticated;
revoke execute on function public.importar_config(uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.contar_tarefas(uuid, text) from public, anon, authenticated;

grant execute on function public.renomear_localidade(uuid, text, text) to service_role;
grant execute on function public.excluir_localidade(uuid, text) to service_role;
grant execute on function public.importar_config(uuid, text, jsonb, jsonb) to service_role;
grant execute on function public.contar_tarefas(uuid, text) to service_role;

-- Recarrega o cache de schema do PostgREST (para as funções aparecerem na API na hora).
notify pgrst, 'reload schema';

-- Conferência: as 4 funções, com security invoker (prosecdef = false) e sem execute para anon.
select p.proname,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('renomear_localidade', 'excluir_localidade', 'importar_config', 'contar_tarefas');
