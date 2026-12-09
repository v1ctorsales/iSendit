-- 020: auditoria, fase 1. Marcador `ISendIt#<nº do chamado>` no `set comment` de todo script. Roteiro em
-- docs/deploy-auditoria.md.
--
-- O número do chamado (011) era dado pelo trigger atribuir_numero_tarefa no INSERT, mas o script (cifrado pelo servidor)
-- é gerado antes e agora precisa do número. O que muda (só aditivo, compatível com o código no ar):
--   - função NOVA reservar_numero_chamado(p_empresa uuid) → integer: o mesmo upsert do trigger em tarefas_numeracao
--     (o contador sobe e o número novo volta). O servidor chama DEPOIS de toda validação (um 400/409 não gasta número)
--     e ANTES de gerar o script. Se o criar_chamado falhar depois da reserva, o número fica sem chamado (buraco na
--     sequência). Aceito: números de chamados apagados também não voltam (011).
--   - criar_chamado RECRIADA a partir da 019 (mesma assinatura e retorno): o insert passa a gravar `numero` vindo de
--     p_tarefa. Preenchido: tem que ser > 0 e <= tarefas_numeracao.ultimo da empresa (reservado por ela), senão IS422;
--     repetido cai no índice único (23505, o servidor responde 500). Null: o trigger numera como antes (é o que mantém o
--     código no ar funcionando entre esta migration e o deploy).
--   - O trigger, o contador e o índice único da 011 NÃO mudam.
--
-- QUANDO RODAR: depois da 019 e ANTES do deploy da auditoria (o código novo chama reservar_numero_chamado).
--
-- Erros de negócio (traduzidos no servidor):
--   IS422 = chamado inválido ou número não reservado pela empresa (criar_chamado); empresa ausente (reservar).

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) A 019 está aplicada (criar_chamado grava log_trafego) e a função nova ainda não existe.
--    Esperado: true e nenhuma linha.
-- select pg_get_functiondef('public.criar_chamado(uuid, jsonb, bigint[], jsonb)'::regprocedure) like '%log_trafego%';
-- select proname from pg_proc where pronamespace = 'public'::regnamespace and proname = 'reservar_numero_chamado';
--
-- 2) Contador em dia com os números já dados (o que a 011 garante). Esperado: nenhuma linha.
-- select t.empresa_destino_uuid, max(t.numero) as maior, n.ultimo
--   from public.tasks t
--   left join public.tarefas_numeracao n on n.empresa = t.empresa_destino_uuid
--  where t.numero is not null
--  group by t.empresa_destino_uuid, n.ultimo
-- having n.ultimo is null or n.ultimo < max(t.numero);

begin;

-- =============================================================================================
-- reservar_numero_chamado
-- =============================================================================================
-- O mesmo upsert do trigger da 011: trava a linha do contador da empresa até o fim da transação (dois pedidos ao mesmo
-- tempo nunca recebem o mesmo número). Chamada fora de transação (rpc), a reserva vale na hora.
create or replace function public.reservar_numero_chamado(p_empresa uuid)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_numero integer;
begin
  if p_empresa is null then
    raise exception 'Empresa obrigatória' using errcode = 'IS422';
  end if;
  insert into tarefas_numeracao (empresa, ultimo)
  values (p_empresa::text, 1)
  on conflict (empresa) do update set ultimo = tarefas_numeracao.ultimo + 1
  returning ultimo into v_numero;
  return v_numero;
end;
$$;

revoke execute on function public.reservar_numero_chamado(uuid) from public, anon, authenticated;
grant execute on function public.reservar_numero_chamado(uuid) to service_role;

-- =============================================================================================
-- criar_chamado (a da 019 + numero reservado no insert)
-- =============================================================================================
create or replace function public.criar_chamado(
  p_empresa uuid,
  p_tarefa jsonb,
  p_depende_de bigint[],
  p_objeto jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_empresa text := p_empresa::text;
  v_linha tasks%rowtype;
  v_id bigint;
  v_numero integer;
  v_tipos text[];
  v_dep record;
  v_dependencias jsonb := '[]'::jsonb;
  v_religadas jsonb := '[]'::jsonb;
  v_mudou boolean;
  v_ultimo integer;
begin
  v_linha := jsonb_populate_record(null::tasks, p_tarefa);
  if v_linha.empresa_destino_uuid is distinct from v_empresa or v_linha.empresa_origem_uuid is null
     or coalesce(v_linha.localidade, '') = '' or coalesce(v_linha.type, '') = '' then
    raise exception 'Chamado inválido' using errcode = 'IS422';
  end if;

  -- 020: número reservado pelo servidor (reservar_numero_chamado) antes de gerar o script com o marcador ISendIt#<nº>.
  -- Tem que ser > 0 e já reservado por esta Administradora (<= o contador); repetido cai no índice único
  -- tasks_destino_numero_key (23505). Null (código de antes da 020) = o trigger atribuir_numero_tarefa numera.
  if v_linha.numero is not null then
    select ultimo into v_ultimo from tarefas_numeracao where empresa = v_empresa;
    if v_linha.numero <= 0 or v_ultimo is null or v_linha.numero > v_ultimo then
      raise exception 'Número de chamado não reservado' using errcode = 'IS422';
    end if;
  end if;

  insert into tasks (
    numero, status, autor, autor_usuario, autor_nome, nome, descricao, observacao, type, porta, nat, acao,
    interface_origem, interface_destino, objeto_origem, objeto_destino, "user", grupo, perfis,
    ip, mascara, mascara_cifrada, fqdn, membros, protocolo, log_trafego, habilitada,
    localidade, empresa_origem, empresa_destino, empresa_origem_uuid, empresa_destino_uuid, script, script_formato
  ) values (
    v_linha.numero, 'aberto', v_linha.autor, v_linha.autor_usuario, v_linha.autor_nome, v_linha.nome, v_linha.descricao,
    v_linha.observacao, v_linha.type, v_linha.porta, v_linha.nat, v_linha.acao,
    v_linha.interface_origem, v_linha.interface_destino, v_linha.objeto_origem, v_linha.objeto_destino, v_linha."user",
    v_linha.grupo, v_linha.perfis,
    v_linha.ip, v_linha.mascara, v_linha.mascara_cifrada, v_linha.fqdn, v_linha.membros, v_linha.protocolo,
    v_linha.log_trafego, v_linha.habilitada,
    v_linha.localidade, v_linha.empresa_origem, v_linha.empresa_destino, v_linha.empresa_origem_uuid, v_empresa,
    v_linha.script, coalesce(v_linha.script_formato, 'texto')
  )
  returning id, numero into v_id, v_numero;

  -- Dependências: só chamados desta Administradora e localidade ainda não concluídos (o servidor manda os candidatos
  -- do inventário; o banco confere). FOR SHARE: um cancelamento ou conclusão simultâneo espera esta transação.
  if coalesce(array_length(p_depende_de, 1), 0) > 0 then
    perform 1 from tasks
     where id = any(p_depende_de) and empresa_destino_uuid = v_empresa and localidade = v_linha.localidade
     for share;

    insert into tarefa_dependencias (tarefa_id, depende_de)
    select v_id, t.id
      from tasks t
     where t.id = any(p_depende_de)
       and t.id <> v_id
       and t.empresa_destino_uuid = v_empresa
       and t.localidade = v_linha.localidade
       and t.status in ('aberto', 'em_andamento', 'aguardando_cliente')
    on conflict (tarefa_id, depende_de) do nothing;

    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'numero', t.numero, 'nome', t.nome, 'type', t.type,
                                                 'status', t.status) order by t.numero, t.id), '[]'::jsonb)
      into v_dependencias
      from tarefa_dependencias d
      join tasks t on t.id = d.depende_de
     where d.tarefa_id = v_id;
  end if;

  -- Chamado de objeto: entra no inventário da Administradora já na abertura (como antes, agora na mesma transação).
  if p_objeto is not null then
    insert into objetos (nome, nome_hash, tipo, info, categoria, localidade, empresa, origem, tarefa_id)
    values (p_objeto ->> 'nome', p_objeto ->> 'nome_hash', nullif(p_objeto ->> 'tipo', ''), p_objeto ->> 'info',
            coalesce(nullif(p_objeto ->> 'categoria', ''), 'endereco'), v_linha.localidade, v_empresa, 'tarefa', v_id);
  end if;

  -- Religação (só chamados de objeto): o mesmo nome, no mesmo espaço de nomes, pedido de novo depois de cancelado.
  v_tipos := case
    when v_linha.type in ('ip', 'fqdn', 'mac', 'addressGroup') then array['ip', 'fqdn', 'mac', 'addressGroup']
    when v_linha.type in ('servico', 'grupoServico') then array['servico', 'grupoServico']
    else null
  end;
  if v_tipos is not null then
    for v_dep in
      select d.id as dep_id, t.id as tarefa_id, t.numero, t.status
        from tarefa_dependencias d
        join tasks c on c.id = d.depende_de
        join tasks t on t.id = d.tarefa_id
       where c.status = 'cancelado'
         and c.empresa_destino_uuid = v_empresa
         and c.localidade = v_linha.localidade
         and c.type = any(v_tipos)
         and lower(btrim(c.nome)) = lower(btrim(v_linha.nome))
         and t.id <> v_id
         and t.status in ('aberto', 'em_andamento', 'aguardando_cliente')
       order by t.id, d.id
       for update of d, t
    loop
      -- Duas dependências canceladas com o mesmo nome no mesmo chamado: a segunda vira repetida (unique) e sai.
      if exists (select 1 from tarefa_dependencias where tarefa_id = v_dep.tarefa_id and depende_de = v_id) then
        delete from tarefa_dependencias where id = v_dep.dep_id;
        continue;
      end if;
      update tarefa_dependencias set depende_de = v_id where id = v_dep.dep_id;

      insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, evento, dependencia_tarefa_id, automatico,
                                    autor_usuario, autor_nome)
      values (v_dep.tarefa_id, 'filha', v_linha.empresa_origem_uuid::text, 'dependencia', 'religada', v_id, true,
              v_linha.autor_usuario, v_linha.autor_nome);

      v_mudou := v_dep.status = 'aguardando_cliente';
      if v_mudou then
        update tasks set status = 'em_andamento' where id = v_dep.tarefa_id;
        insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, status_anterior, status_novo, automatico,
                                      autor_usuario, autor_nome)
        values (v_dep.tarefa_id, 'filha', v_linha.empresa_origem_uuid::text, 'status', 'aguardando_cliente',
                'em_andamento', true, v_linha.autor_usuario, v_linha.autor_nome);
      end if;
      v_religadas := v_religadas || jsonb_build_object('id', v_dep.tarefa_id, 'numero', v_dep.numero,
                                                       'status_mudou', v_mudou);
    end loop;
  end if;

  return jsonb_build_object('id', v_id, 'numero', v_numero, 'dependencias', v_dependencias,
                            'religadas', v_religadas);
end;
$$;

revoke execute on function public.criar_chamado(uuid, jsonb, bigint[], jsonb) from public, anon, authenticated;
grant execute on function public.criar_chamado(uuid, jsonb, bigint[], jsonb) to service_role;

commit;

-- =============================================================================================
-- CONFERÊNCIA (depois do commit). NÃO chame reservar_numero_chamado aqui: gastaria um número.
-- =============================================================================================
-- 1) As 2 funções: security invoker (security_definer = false), search_path = public. Esperado: 2 linhas, false.
-- select p.proname, p.prosecdef as security_definer, p.proconfig
--   from pg_proc p
--  where p.pronamespace = 'public'::regnamespace and p.proname in ('reservar_numero_chamado', 'criar_chamado');
--
-- 2) Sem execute para anon/authenticated. Esperado: 4 linhas, todas false.
-- select f, r, has_function_privilege(r, f, 'execute')
--   from unnest(array['public.reservar_numero_chamado(uuid)',
--                     'public.criar_chamado(uuid, jsonb, bigint[], jsonb)']) as f,
--        unnest(array['anon', 'authenticated']) as r;
--
-- 3) criar_chamado grava o numero. Esperado: true.
-- select pg_get_functiondef('public.criar_chamado(uuid, jsonb, bigint[], jsonb)'::regprocedure) like '%v_linha.numero, %';
--
-- REVERTER (só se o código novo ainda não está no ar): rode de novo o bloco criar_chamado da 019 e
-- -- drop function if exists public.reservar_numero_chamado(uuid);
