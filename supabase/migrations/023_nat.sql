-- 023: NAT (seção 5 da T1): SNAT com IP pool, DNAT com VIP, pedido de VIP e de IP pool, aviso de Central NAT. Roteiro em
-- docs/deploy-nat.md.
--
-- O que muda (compatível com o código no ar):
--   - objetos_categoria_check mais largo: + vip | grupo_vip | ippool.
--   - objetos.espaco (coluna GERADA, 016) RECRIADA: vip e grupo_vip dividem o espaço de nomes 'endereco' com address e
--     addrgrp; ippool é o espaço dele. O Postgres não troca a expressão de uma coluna gerada sem recriá-la: o índice único
--     objetos_empresa_localidade_espaco_nome_hash_key sai e volta igual, na mesma transação. Nenhum dado se perde (a coluna é
--     calculada da categoria) e o valor das linhas atuais não muda. A tabela objetos fica travada por instantes.
--   - localidades.central_nat boolean null. true = `set central-nat enable`; false = importada com o TXT novo, sem Central
--     NAT; null = ainda não importada com o TXT novo (não se sabe).
--   - tasks.nat_info text null, CIFRADO (AAD isendit:tasks.nat_info), JSON conforme o type do chamado:
--       regrafw: { "pool": "<nome>" } (null sem IP pool)
--       vip:     { "extip", "mappedip", "extintf", "portforward", "protocolo", "extport", "mappedport" }
--       ippool:  { "tipo": "overload" | "one-to-one", "inicio", "fim" }
--     CHECK de valor cifrado (nasce cifrada, sem legado).
--   - tasks_type_check mais largo: + vip | ippool (NOT VALID, como na 002 e na 016).
--   - função NOVA importar_config_nat (a importar_config_t1 + central_nat e o espaço de nomes dos VIPs). A
--     importar_config_t1 continua: o código no ar a chama.
--   - criar_chamado RECRIADA a partir da 020 (mesma assinatura e retorno): grava nat_info e a religação conhece vip (espaço
--     dos endereços) e ippool. Para os tipos de antes, nada muda.
--
-- Regra num firewall com Central NAT: o servidor grava tasks.nat = null (a coluna já é nullable).
--
-- QUANDO RODAR: depois da 022 e ANTES de testar no `vercel dev` e do deploy.
--
-- Erros de negócio (traduzidos no servidor): IS404 = localidade não é desta empresa; IS422 = chamado inválido.

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) A 020 está aplicada (criar_chamado grava o número reservado). Esperado: true.
-- select pg_get_functiondef('public.criar_chamado(uuid, jsonb, bigint[], jsonb)'::regprocedure) like '%v_linha.numero, %';
--
-- 2) Nada desta migration existe ainda. Esperado: 0 linhas.
-- select table_name, column_name from information_schema.columns
--  where table_schema = 'public'
--    and ((table_name = 'localidades' and column_name = 'central_nat')
--      or (table_name = 'tasks' and column_name = 'nat_info'));
--
-- 3) Só o índice único conhecido usa objetos.espaco. Esperado: 1 linha,
--    objetos_empresa_localidade_espaco_nome_hash_key.
-- select indexname, indexdef from pg_indexes
--  where schemaname = 'public' and tablename = 'objetos' and indexdef like '%espaco%';
--
-- 4) Guarde o resultado: a conferência 3 tem que dar o mesmo.
-- select categoria, espaco, count(*) from public.objetos group by 1, 2 order by 1, 2;

begin;

-- =============================================================================================
-- objetos: categorias de NAT e espaço de nomes
-- =============================================================================================
alter table public.objetos drop constraint if exists objetos_categoria_check;
alter table public.objetos
  add constraint objetos_categoria_check
  check (categoria in (
    'endereco', 'grupo_endereco', 'servico', 'grupo_servico', 'usuario', 'grupo_usuario',
    'grupo_perfis', 'perfil_ssl', 'perfil_av', 'perfil_web', 'perfil_dns', 'perfil_app', 'perfil_ips',
    'vip', 'grupo_vip', 'ippool'
  )) not valid;
alter table public.objetos validate constraint objetos_categoria_check;

-- Sem CASCADE de propósito: se algo além do índice depender da coluna, a migration para aqui e nada muda.
drop index if exists public.objetos_empresa_localidade_espaco_nome_hash_key;
alter table public.objetos drop column if exists espaco;
alter table public.objetos
  add column espaco text generated always as (
    case
      when categoria in ('endereco', 'grupo_endereco', 'vip', 'grupo_vip') then 'endereco'
      when categoria in ('servico', 'grupo_servico') then 'servico'
      else categoria
    end
  ) stored;

create unique index objetos_empresa_localidade_espaco_nome_hash_key
  on public.objetos (empresa, localidade, espaco, nome_hash) where nome_hash is not null;

-- =============================================================================================
-- localidades: Central NAT
-- =============================================================================================
alter table public.localidades
  add column if not exists central_nat boolean null;

-- =============================================================================================
-- tasks: dados de NAT (cifrados) e tipos novos
-- =============================================================================================
alter table public.tasks
  add column if not exists nat_info text null;

alter table public.tasks drop constraint if exists tasks_nat_info_cifrado_check;
alter table public.tasks
  add constraint tasks_nat_info_cifrado_check
  check (nat_info is null or nat_info = '' or nat_info like 'enc:v%') not valid;
alter table public.tasks validate constraint tasks_nat_info_cifrado_check;

alter table public.tasks drop constraint if exists tasks_type_check;
alter table public.tasks
  add constraint tasks_type_check
  check (type in ('regrafw', 'ip', 'fqdn', 'addressGroup', 'mac', 'servico', 'grupoServico', 'vip', 'ippool')) not valid;

-- =============================================================================================
-- importar_config_nat (a importar_config_t1 da 017 + central_nat e o espaço dos VIPs)
-- =============================================================================================
-- p_central_nat: true | false | null (null = o arquivo não veio com os comandos novos). Sempre grava o que recebeu: uma
-- importação com o TXT antigo apaga os VIPs e pools da localidade, então ela volta a "não se sabe".
create or replace function public.importar_config_nat(
  p_empresa uuid,
  p_localidade text,
  p_interfaces jsonb,
  p_objetos jsonb,
  p_regras_nomes text,
  p_ngfw_modo text,
  p_central_nat boolean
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
  v_importado_em timestamptz;
begin
  -- Trava a localidade: duas importações da mesma localidade ao mesmo tempo rodam uma depois da outra.
  perform 1 from localidades where empresa = v_empresa and nome = p_localidade for update;
  if not found then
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
          where t.id = o.tarefa_id and t.status in ('aberto', 'em_andamento', 'aguardando_cliente')
       )
     );

  insert into interfaces (nome, localidade, empresa, tipo, membros)
  select e.nome, p_localidade, v_empresa, e.tipo, e.membros
    from (
      select distinct on (x.value ->> 'nome')
             x.value ->> 'nome' as nome,
             coalesce(nullif(x.value ->> 'tipo', ''), 'interface') as tipo,
             nullif(x.value ->> 'membros', '') as membros,
             x.ordinality as ordem
        from jsonb_array_elements(coalesce(p_interfaces, '[]'::jsonb)) with ordinality as x
       where coalesce(x.value ->> 'nome', '') <> ''
       order by x.value ->> 'nome', x.ordinality
    ) e
   order by e.ordem;
  get diagnostics v_interfaces = row_count;

  with entrada as (
    select x.value ->> 'nome' as nome,
           x.value ->> 'nome_hash' as nome_hash,
           x.value ->> 'tipo' as tipo,
           x.value ->> 'info' as info,
           coalesce(nullif(x.value ->> 'categoria', ''), 'endereco') as categoria,
           x.ordinality as ordem
      from jsonb_array_elements(coalesce(p_objetos, '[]'::jsonb)) with ordinality as x
     where coalesce(x.value ->> 'nome', '') <> ''
       and coalesce(x.value ->> 'nome_hash', '') <> ''
  ),
  com_espaco as (
    select e.*,
           case
             when e.categoria in ('endereco', 'grupo_endereco', 'vip', 'grupo_vip') then 'endereco'
             when e.categoria in ('servico', 'grupo_servico') then 'servico'
             else e.categoria
           end as espaco
      from entrada e
  ),
  unicos as (
    select distinct on (c.espaco, c.nome_hash) c.*
      from com_espaco c
     order by c.espaco, c.nome_hash, c.ordem
  )
  insert into objetos (nome, nome_hash, tipo, info, categoria, localidade, empresa, origem, tarefa_id)
  select u.nome, u.nome_hash, u.tipo, u.info, u.categoria, p_localidade, v_empresa, 'import', null
    from unicos u
   order by u.ordem
  on conflict (empresa, localidade, espaco, nome_hash) where nome_hash is not null do update
     set nome = excluded.nome, tipo = excluded.tipo, info = excluded.info, categoria = excluded.categoria,
         origem = 'import', tarefa_id = null;
  get diagnostics v_objetos = row_count;

  select count(*) into v_mantidos
    from objetos
   where empresa = v_empresa and localidade = p_localidade and origem = 'tarefa';

  update localidades
     set regras_nomes = nullif(p_regras_nomes, ''),
         importado_em = now(),
         ngfw_modo = coalesce(nullif(p_ngfw_modo, ''), 'profile-based'),
         central_nat = p_central_nat
   where empresa = v_empresa and nome = p_localidade
  returning importado_em into v_importado_em;

  return jsonb_build_object(
    'interfaces', v_interfaces,
    'objetos', v_objetos,
    'objetos_de_tarefa_mantidos', v_mantidos,
    'importado_em', v_importado_em
  );
end;
$$;

revoke execute on function public.importar_config_nat(uuid, text, jsonb, jsonb, text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.importar_config_nat(uuid, text, jsonb, jsonb, text, text, boolean) to service_role;

-- =============================================================================================
-- criar_chamado (a da 020 + nat_info, vip e ippool)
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
    nat_info,
    localidade, empresa_origem, empresa_destino, empresa_origem_uuid, empresa_destino_uuid, script, script_formato
  ) values (
    v_linha.numero, 'aberto', v_linha.autor, v_linha.autor_usuario, v_linha.autor_nome, v_linha.nome, v_linha.descricao,
    v_linha.observacao, v_linha.type, v_linha.porta, v_linha.nat, v_linha.acao,
    v_linha.interface_origem, v_linha.interface_destino, v_linha.objeto_origem, v_linha.objeto_destino, v_linha."user",
    v_linha.grupo, v_linha.perfis,
    v_linha.ip, v_linha.mascara, v_linha.mascara_cifrada, v_linha.fqdn, v_linha.membros, v_linha.protocolo,
    v_linha.log_trafego, v_linha.habilitada, v_linha.nat_info,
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
    -- 023: o VIP divide o espaço de nomes com os endereços; o IP pool tem o dele.
    when v_linha.type in ('ip', 'fqdn', 'mac', 'addressGroup', 'vip')
      then array['ip', 'fqdn', 'mac', 'addressGroup', 'vip']
    when v_linha.type in ('servico', 'grupoServico') then array['servico', 'grupoServico']
    when v_linha.type = 'ippool' then array['ippool']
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

notify pgrst, 'reload schema';

commit;

-- =============================================================================================
-- CONFERÊNCIA (rode depois do commit)
-- =============================================================================================
-- 1) Colunas. Esperado: 3 linhas (localidades.central_nat, objetos.espaco com is_generated = ALWAYS, tasks.nat_info).
select table_name, column_name, data_type, is_nullable, is_generated
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'localidades' and column_name = 'central_nat')
     or (table_name = 'objetos' and column_name = 'espaco')
     or (table_name = 'tasks' and column_name = 'nat_info'))
 order by 1, 2;

-- 2) O índice único voltou. Esperado: 1 linha, "CREATE UNIQUE INDEX ... (empresa, localidade, espaco, nome_hash) WHERE ...".
select indexname, indexdef from pg_indexes
 where schemaname = 'public' and tablename = 'objetos' and indexdef like '%espaco%';

-- 3) Espaços de nomes: o mesmo resultado da prévia 4 (nenhum vip, grupo_vip ou ippool ainda).
select categoria, espaco, count(*) from public.objetos group by 1, 2 order by 1, 2;

-- 4) CHECKs com os valores novos. Esperado: 3 linhas; convalidated = true, menos tasks_type_check (NOT VALID como antes).
select conname, convalidated, pg_get_constraintdef(oid) as definicao from pg_constraint
 where conname in ('objetos_categoria_check', 'tasks_type_check', 'tasks_nat_info_cifrado_check')
 order by 1;

-- 5) Funções. Esperado: 3 linhas; security_definer = false, anon e authenticated = false, service_role = true.
select p.proname, p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('importar_config_nat', 'importar_config_t1', 'criar_chamado')
 order by 1;

-- =============================================================================================
-- REVERSÃO (só com o código do NAT fora do ar; apaga VIPs e pools importados e o Central NAT lido):
--
-- 1) Antes, confira que não há chamado de VIP ou IP pool nem regra com pool. Se houver, fique com a 023: o código antigo
--    funciona com ela.
-- select type, count(*) from public.tasks where type in ('vip', 'ippool') or nat_info is not null group by 1;
--
-- 2) Rode de novo o bloco criar_chamado da 020_marcador_auditoria.sql e depois:
-- begin;
-- drop function if exists public.importar_config_nat(uuid, text, jsonb, jsonb, text, text, boolean);
-- delete from public.objetos where categoria in ('vip', 'grupo_vip', 'ippool');
-- alter table public.localidades drop column if exists central_nat;
-- alter table public.tasks drop constraint if exists tasks_nat_info_cifrado_check;
-- alter table public.tasks drop column if exists nat_info;
-- notify pgrst, 'reload schema';
-- commit;
-- (os CHECKs mais largos e a expressão de objetos.espaco podem ficar: valem para o código antigo do mesmo jeito.)
