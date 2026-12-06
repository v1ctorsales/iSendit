-- 016: T0 (inventário do FortiGate por categoria). Uma migration só para as 3 fases da T0.
--
-- O que muda (só aditivo, compatível com o código no ar):
--   - objetos.categoria text not null default 'endereco' + CHECK (endereco | grupo_endereco | servico | grupo_servico |
--     usuario | grupo_usuario). As linhas atuais ficam 'endereco' (inclusive os addrgrp antigos: dividem o espaço de
--     nomes; a próxima importação corrige a categoria).
--   - objetos.espaco: coluna GERADA (stored) com o espaço de nomes do FortiOS (endereco+grupo_endereco = 'endereco',
--     servico+grupo_servico = 'servico', usuario, grupo_usuario). A tabela é reescrita uma vez (lock curto).
--   - índice único novo objetos_empresa_localidade_espaco_nome_hash_key (empresa, localidade, espaco, nome_hash) where
--     nome_hash is not null; DEPOIS sai o objetos_empresa_localidade_nome_hash_key (010). O código no ar só grava
--     endereços (categoria padrão), então o índice novo garante para ele o mesmo que o antigo.
--   - importar_config_cifrado (a do código no ar, 011) RECRIADA com a mesma assinatura e o mesmo retorno, mudando só o
--     alvo do "on conflict" para o índice novo (sem isso, a importação no ar quebraria ao sair o índice antigo).
--   - interfaces.tipo text not null default 'interface' + CHECK (interface | zona | sdwan) e interfaces.membros text null
--     (CIFRADO: JSON de array com os nomes das interfaces membro; AAD isendit:interfaces.membros).
--   - localidades.regras_nomes text null (CIFRADO: JSON de array com os nomes das regras do firewall; AAD
--     isendit:localidades.regras_nomes) e localidades.importado_em timestamptz null.
--   - tasks.protocolo text null (CIFRADO; usado na fase 3, pedido de serviço) e tasks_type_check mais largo:
--     regrafw | ip | fqdn | addressGroup | mac | servico | grupoServico (NOT VALID, como na 002).
--   - CHECK de valor cifrado (null, '' ou 'enc:v...') nas três colunas cifradas novas (nascem cifradas, sem legado).
--   - função nova importar_config_t0.
--
-- QUANDO RODAR: ANTES do deploy da T0. O código no ar continua funcionando (colunas com default/nullable, CHECKs mais
-- largos, importar_config_cifrado com o mesmo contrato).
--
-- Erros de negócio (traduzidos no servidor): IS404 = localidade não é desta empresa (404 nao_encontrada).

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) Objetos por tipo (as linhas atuais viram categoria 'endereco').
-- select tipo, origem, count(*) from public.objetos group by 1, 2 order by 1, 2;
--
-- 2) Interfaces por localidade (todas viram tipo 'interface'; as zonas antigas só ganham o tipo na próxima importação).
-- select empresa, localidade, count(*) from public.interfaces group by 1, 2 order by 3 desc;
--
-- 3) O índice único da 010 existe? Esperado: 1 linha, objetos_empresa_localidade_nome_hash_key.
-- select indexname, indexdef from pg_indexes
--  where schemaname = 'public' and tablename = 'objetos' and indexname like 'objetos_%nome_hash%';
--
-- 4) O CHECK de tasks.type (esperado: tasks_type_check, da 002) e os tipos em uso (todos na lista nova).
-- select conname, pg_get_constraintdef(oid) from pg_constraint
--  where conrelid = 'public.tasks'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ 'type';
-- select type, count(*) from public.tasks group by 1 order by 1;
--
-- 5) Nenhuma coluna nova já existe (esperado: 0 linhas).
-- select table_name, column_name from information_schema.columns
--  where table_schema = 'public'
--    and ((table_name = 'objetos' and column_name in ('categoria', 'espaco'))
--      or (table_name = 'interfaces' and column_name in ('tipo', 'membros'))
--      or (table_name = 'localidades' and column_name in ('regras_nomes', 'importado_em'))
--      or (table_name = 'tasks' and column_name = 'protocolo'));

begin;

-- =============================================================================================
-- objetos: categoria e espaço de nomes
-- =============================================================================================
alter table public.objetos
  add column if not exists categoria text not null default 'endereco';

alter table public.objetos drop constraint if exists objetos_categoria_check;
alter table public.objetos
  add constraint objetos_categoria_check
  check (categoria in ('endereco', 'grupo_endereco', 'servico', 'grupo_servico', 'usuario', 'grupo_usuario'));

alter table public.objetos
  add column if not exists espaco text generated always as (
    case
      when categoria in ('endereco', 'grupo_endereco') then 'endereco'
      when categoria in ('servico', 'grupo_servico') then 'servico'
      else categoria
    end
  ) stored;

create unique index if not exists objetos_empresa_localidade_espaco_nome_hash_key
  on public.objetos (empresa, localidade, espaco, nome_hash) where nome_hash is not null;

-- importar_config_cifrado (011) com o "on conflict" no índice novo. Mesma assinatura, mesmo retorno: o código no ar
-- manda objetos sem categoria (= 'endereco'), e o índice novo vale para eles como o antigo.
create or replace function public.importar_config_cifrado(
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
          where t.id = o.tarefa_id and t.status in ('aberto', 'em_andamento', 'aguardando_cliente')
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

  insert into objetos (nome, nome_hash, tipo, info, localidade, empresa, origem, tarefa_id)
  select o.nome, o.nome_hash, o.tipo, o.info, p_localidade, v_empresa, 'import', null
    from (
      select distinct on (x.value ->> 'nome_hash')
             x.value ->> 'nome' as nome,
             x.value ->> 'nome_hash' as nome_hash,
             x.value ->> 'tipo' as tipo,
             x.value ->> 'info' as info,
             x.ordinality as ordem
        from jsonb_array_elements(coalesce(p_objetos, '[]'::jsonb)) with ordinality as x
       where coalesce(x.value ->> 'nome', '') <> ''
         and coalesce(x.value ->> 'nome_hash', '') <> ''
       order by x.value ->> 'nome_hash', x.ordinality
    ) o
   order by o.ordem
  on conflict (empresa, localidade, espaco, nome_hash) where nome_hash is not null do update
     set nome = excluded.nome, tipo = excluded.tipo, info = excluded.info, categoria = 'endereco', origem = 'import',
         tarefa_id = null;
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

-- Só agora o índice da 010 sai (a função acima já não depende dele).
drop index if exists public.objetos_empresa_localidade_nome_hash_key;

-- =============================================================================================
-- interfaces: tipo e membros (cifrado)
-- =============================================================================================
alter table public.interfaces
  add column if not exists tipo text not null default 'interface';
alter table public.interfaces
  add column if not exists membros text null;

alter table public.interfaces drop constraint if exists interfaces_tipo_check;
alter table public.interfaces
  add constraint interfaces_tipo_check check (tipo in ('interface', 'zona', 'sdwan'));

alter table public.interfaces drop constraint if exists interfaces_membros_cifrado_check;
alter table public.interfaces
  add constraint interfaces_membros_cifrado_check
  check (membros is null or membros = '' or membros like 'enc:v%') not valid;
alter table public.interfaces validate constraint interfaces_membros_cifrado_check;

-- =============================================================================================
-- localidades: nomes das regras (cifrado) e data da última importação
-- =============================================================================================
alter table public.localidades
  add column if not exists regras_nomes text null;
alter table public.localidades
  add column if not exists importado_em timestamptz null;

alter table public.localidades drop constraint if exists localidades_regras_nomes_cifrado_check;
alter table public.localidades
  add constraint localidades_regras_nomes_cifrado_check
  check (regras_nomes is null or regras_nomes = '' or regras_nomes like 'enc:v%') not valid;
alter table public.localidades validate constraint localidades_regras_nomes_cifrado_check;

-- =============================================================================================
-- tasks: protocolo (cifrado, fase 3) e tipos novos
-- =============================================================================================
alter table public.tasks
  add column if not exists protocolo text null;

alter table public.tasks drop constraint if exists tasks_protocolo_cifrado_check;
alter table public.tasks
  add constraint tasks_protocolo_cifrado_check
  check (protocolo is null or protocolo = '' or protocolo like 'enc:v%') not valid;
alter table public.tasks validate constraint tasks_protocolo_cifrado_check;

alter table public.tasks drop constraint if exists tasks_type_check;
alter table public.tasks
  add constraint tasks_type_check
  check (type in ('regrafw', 'ip', 'fqdn', 'addressGroup', 'mac', 'servico', 'grupoServico')) not valid;

-- =============================================================================================
-- Função: importação da T0
-- =============================================================================================
-- Como importar_config_cifrado, com:
--   p_interfaces: [{ nome, tipo: interface|zona|sdwan, membros: texto cifrado | null }]
--   p_objetos:    [{ nome, nome_hash, tipo, info, categoria }] (nome e info cifrados; nome_hash calculado por espaço)
--   p_regras_nomes: texto cifrado (JSON de array) ou null (nenhum nome de regra no arquivo)
-- Numa transação: confere a localidade (IS404), apaga interfaces e objetos de import, MANTÉM os objetos de tarefas ainda
-- não concluídas (aberto, em_andamento, aguardando_cliente), insere tudo, dedup de objetos por (espaco, nome_hash) com
-- upsert (um objeto de tarefa mantido com o mesmo hash vira o importado, sem duplicar) e grava regras_nomes e
-- importado_em = now() na localidade.
create or replace function public.importar_config_t0(
  p_empresa uuid,
  p_localidade text,
  p_interfaces jsonb,
  p_objetos jsonb,
  p_regras_nomes text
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
             when e.categoria in ('endereco', 'grupo_endereco') then 'endereco'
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
     set regras_nomes = nullif(p_regras_nomes, ''), importado_em = now()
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

revoke execute on function public.importar_config_t0(uuid, text, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.importar_config_t0(uuid, text, jsonb, jsonb, text) to service_role;
revoke execute on function public.importar_config_cifrado(uuid, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.importar_config_cifrado(uuid, text, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';

commit;

-- =============================================================================================
-- Conferência (rode depois do commit)
-- =============================================================================================

-- 1) Colunas novas. Esperado: 7 linhas (objetos.categoria e espaco, interfaces.tipo e membros, localidades.regras_nomes
--    e importado_em, tasks.protocolo).
select table_name, column_name, data_type, is_nullable, column_default, is_generated
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'objetos' and column_name in ('categoria', 'espaco'))
     or (table_name = 'interfaces' and column_name in ('tipo', 'membros'))
     or (table_name = 'localidades' and column_name in ('regras_nomes', 'importado_em'))
     or (table_name = 'tasks' and column_name = 'protocolo'))
 order by 1, 2;

-- 2) Índices de objetos: o novo presente, o da 010 ausente. Esperado: só objetos_empresa_localidade_espaco_nome_hash_key.
select indexname, indexdef from pg_indexes
 where schemaname = 'public' and tablename = 'objetos' and indexname like 'objetos_%nome_hash%';

-- 3) CHECKs (convalidated = true, menos tasks_type_check, que fica NOT VALID como na 002).
select conrelid::regclass as tabela, conname, convalidated, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conname in ('objetos_categoria_check', 'interfaces_tipo_check', 'interfaces_membros_cifrado_check',
                   'localidades_regras_nomes_cifrado_check', 'tasks_protocolo_cifrado_check', 'tasks_type_check')
 order by 1, 2;

-- 4) Dados: todos os objetos 'endereco'/'endereco', interfaces 'interface', nada importado pela T0 ainda.
select categoria, espaco, count(*) from public.objetos group by 1, 2;
select tipo, count(*) as interfaces, count(membros) as com_membros from public.interfaces group by 1;
select count(regras_nomes) as com_regras, count(importado_em) as com_data from public.localidades;

-- 5) Funções: security_definer = false, anon/authenticated sem execute, service_role executa.
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('importar_config_t0', 'importar_config_cifrado');

-- =============================================================================================
-- Reversão (só com o código da T0 fora do ar; apaga categorias, tipos, membros e nomes de regras):
--
-- begin;
-- drop function if exists public.importar_config_t0(uuid, text, jsonb, jsonb, text);
-- delete from public.objetos where categoria not in ('endereco', 'grupo_endereco');
-- create unique index if not exists objetos_empresa_localidade_nome_hash_key
--   on public.objetos (empresa, localidade, nome_hash) where nome_hash is not null;
-- -- (recrie aqui a importar_config_cifrado da 011, com "on conflict (empresa, localidade, nome_hash)")
-- drop index if exists public.objetos_empresa_localidade_espaco_nome_hash_key;
-- alter table public.objetos drop column if exists espaco;
-- alter table public.objetos drop constraint if exists objetos_categoria_check;
-- alter table public.objetos drop column if exists categoria;
-- alter table public.interfaces drop constraint if exists interfaces_membros_cifrado_check;
-- alter table public.interfaces drop constraint if exists interfaces_tipo_check;
-- alter table public.interfaces drop column if exists membros;
-- alter table public.interfaces drop column if exists tipo;
-- alter table public.localidades drop constraint if exists localidades_regras_nomes_cifrado_check;
-- alter table public.localidades drop column if exists regras_nomes;
-- alter table public.localidades drop column if exists importado_em;
-- alter table public.tasks drop constraint if exists tasks_protocolo_cifrado_check;
-- alter table public.tasks drop column if exists protocolo;
-- alter table public.tasks drop constraint if exists tasks_type_check;
-- alter table public.tasks add constraint tasks_type_check
--   check (type in ('regrafw', 'ip', 'fqdn', 'addressGroup')) not valid;
-- notify pgrst, 'reload schema';
-- commit;
