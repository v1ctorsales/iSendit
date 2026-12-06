-- 017: T1 (perfis de segurança na regra, dependências entre chamados e "novo objeto" sem sair da regra). Uma migration
-- só para as 3 fases da T1: a fase 1 usa as categorias de perfil, o modo NGFW, tasks.perfis e importar_config_t1; a
-- fase 2 usa tarefa_dependencias e os eventos 'dependencia' da linha do tempo (as funções SQL dela vêm na fase 2).
-- Roteiro em docs/deploy-t1.md.
--
-- O que muda (só aditivo, compatível com o código no ar, o da T0):
--   - objetos_categoria_check mais largo: as 6 da 016 + grupo_perfis | perfil_ssl | perfil_av | perfil_web | perfil_dns
--     | perfil_app | perfil_ips. A coluna gerada objetos.espaco (016) já devolve a própria categoria para o que não é
--     endereço nem serviço: cada categoria de perfil é o seu espaço de nomes, sem mudar a coluna nem o índice único.
--   - localidades.ngfw_modo text null + CHECK (profile-based | policy-based). Null = ainda não importada com o TXT da T1.
--   - tasks.perfis text null, CIFRADO (AAD isendit:tasks.perfis): JSON com os perfis escolhidos na regra
--     ({ "tipo": "individual", "inspecao": "flow", "ssl": "...", "av": "...", ... } ou { "tipo": "grupo", "grupo": "..." }).
--     CHECK de valor cifrado (nasce cifrada, sem legado).
--   - FASE 2: tabela tarefa_dependencias (o chamado tarefa_id depende do chamado depende_de), RLS ligado sem policies.
--   - FASE 2: tarefa_mensagens.tipo aceita 'dependencia'; colunas dependencia_tarefa_id (o chamado referido; FK on delete
--     set null) e evento (cancelada | religada | desbloqueada). O texto desses eventos NÃO é gravado: o front monta a
--     frase nos dois idiomas com o numero e o nome do chamado referido (tasks.nome é legível: nada a cifrar).
--   - função nova importar_config_t1 (a importar_config_t0 + ngfw_modo). A importar_config_t0 e a importar_config_cifrado
--     continuam (o código no ar chama a da T0) e não mudam.
--
-- Nenhuma função existente é recriada.
--
-- QUANDO RODAR: ANTES do deploy da T1. O código no ar continua funcionando (CHECKs mais largos, colunas nullable,
-- tabela e função novas que ele não usa).
--
-- Erros de negócio (traduzidos no servidor): IS404 = localidade não é desta empresa (404 nao_encontrada).

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) CHECKs atuais que esta migration troca. Esperado: objetos_categoria_check (016, 6 categorias) e
--    tarefa_mensagens_tipo_check (015: mensagem, status, responsavel). Nenhum outro CHECK em tarefa_mensagens.tipo.
-- select conrelid::regclass as tabela, conname, pg_get_constraintdef(oid) as definicao
--   from pg_constraint
--  where (conrelid = 'public.objetos'::regclass and conname = 'objetos_categoria_check')
--     or (conrelid = 'public.tarefa_mensagens'::regclass and contype = 'c')
--  order by 1, 2;
--
-- 2) Categorias e tipos de evento em uso (todos devem estar nas listas novas).
-- select categoria, espaco, count(*) from public.objetos group by 1, 2 order by 1, 2;
-- select tipo, count(*) from public.tarefa_mensagens group by 1 order by 1;
--
-- 3) Nada desta migration existe ainda. Esperado: 0 linhas e tabela null.
-- select table_name, column_name from information_schema.columns
--  where table_schema = 'public'
--    and ((table_name = 'localidades' and column_name = 'ngfw_modo')
--      or (table_name = 'tasks' and column_name = 'perfis')
--      or (table_name = 'tarefa_mensagens' and column_name in ('dependencia_tarefa_id', 'evento')));
-- select to_regclass('public.tarefa_dependencias') as tabela;
--
-- 4) tasks.id é bigint (as FKs novas usam o mesmo tipo). Esperado: bigint.
-- select data_type from information_schema.columns
--  where table_schema = 'public' and table_name = 'tasks' and column_name = 'id';

begin;

-- =============================================================================================
-- objetos: categorias de perfil (fase 1)
-- =============================================================================================
alter table public.objetos drop constraint if exists objetos_categoria_check;
alter table public.objetos
  add constraint objetos_categoria_check
  check (categoria in (
    'endereco', 'grupo_endereco', 'servico', 'grupo_servico', 'usuario', 'grupo_usuario',
    'grupo_perfis', 'perfil_ssl', 'perfil_av', 'perfil_web', 'perfil_dns', 'perfil_app', 'perfil_ips'
  )) not valid;
alter table public.objetos validate constraint objetos_categoria_check;

-- =============================================================================================
-- localidades: modo NGFW (fase 1)
-- =============================================================================================
alter table public.localidades
  add column if not exists ngfw_modo text null;

alter table public.localidades drop constraint if exists localidades_ngfw_modo_check;
alter table public.localidades
  add constraint localidades_ngfw_modo_check
  check (ngfw_modo is null or ngfw_modo in ('profile-based', 'policy-based')) not valid;
alter table public.localidades validate constraint localidades_ngfw_modo_check;

-- =============================================================================================
-- tasks: perfis da regra, cifrado (fase 1)
-- =============================================================================================
alter table public.tasks
  add column if not exists perfis text null;

alter table public.tasks drop constraint if exists tasks_perfis_cifrado_check;
alter table public.tasks
  add constraint tasks_perfis_cifrado_check
  check (perfis is null or perfis = '' or perfis like 'enc:v%') not valid;
alter table public.tasks validate constraint tasks_perfis_cifrado_check;

-- =============================================================================================
-- tarefa_dependencias (fase 2: só a estrutura)
-- =============================================================================================
-- tarefa_id (a regra ou o grupo) depende de depende_de (o chamado do objeto). Apagar o chamado dependente leva as
-- dependências dele (cascade); o chamado do qual alguém depende não pode ser apagado enquanto houver dependência
-- (restrict: a fase 2 decide o que fazer antes).
create table if not exists public.tarefa_dependencias (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  tarefa_id bigint not null references public.tasks (id) on delete cascade,
  depende_de bigint not null references public.tasks (id) on delete restrict,
  constraint tarefa_dependencias_unica unique (tarefa_id, depende_de),
  constraint tarefa_dependencias_propria_check check (tarefa_id <> depende_de)
);

-- (tarefa_id, depende_de) já tem o índice do unique; estes cobrem as buscas pelas duas colunas sozinhas.
create index if not exists tarefa_dependencias_tarefa_idx on public.tarefa_dependencias (tarefa_id);
create index if not exists tarefa_dependencias_depende_de_idx on public.tarefa_dependencias (depende_de);

alter table public.tarefa_dependencias enable row level security;  -- sem policies: só a service role

-- =============================================================================================
-- tarefa_mensagens: eventos de dependência (fase 2: só a estrutura)
-- =============================================================================================
alter table public.tarefa_mensagens
  add column if not exists dependencia_tarefa_id bigint null;
alter table public.tarefa_mensagens
  add column if not exists evento text null;

alter table public.tarefa_mensagens drop constraint if exists tarefa_mensagens_dependencia_tarefa_id_fkey;
alter table public.tarefa_mensagens
  add constraint tarefa_mensagens_dependencia_tarefa_id_fkey
  foreign key (dependencia_tarefa_id) references public.tasks (id) on delete set null;

create index if not exists tarefa_mensagens_dependencia_idx on public.tarefa_mensagens (dependencia_tarefa_id)
  where dependencia_tarefa_id is not null;

alter table public.tarefa_mensagens drop constraint if exists tarefa_mensagens_tipo_check;
alter table public.tarefa_mensagens
  add constraint tarefa_mensagens_tipo_check
  check (tipo in ('mensagem', 'status', 'responsavel', 'dependencia')) not valid;
alter table public.tarefa_mensagens validate constraint tarefa_mensagens_tipo_check;

-- Nenhum outro CHECK pode continuar restringindo tipo (o da 015 tinha este mesmo nome): pare aqui se houver.
do $$
begin
  if exists (
    select 1 from pg_constraint
     where conrelid = 'public.tarefa_mensagens'::regclass and contype = 'c'
       and conname <> 'tarefa_mensagens_tipo_check'
       and pg_get_constraintdef(oid) ~ 'tipo = ANY'
  ) then
    raise exception 'Há outro CHECK em tarefa_mensagens.tipo: confira a prévia e remova-o antes';
  end if;
end;
$$;

alter table public.tarefa_mensagens drop constraint if exists tarefa_mensagens_evento_check;
alter table public.tarefa_mensagens
  add constraint tarefa_mensagens_evento_check
  check (evento is null or (tipo = 'dependencia' and evento in ('cancelada', 'religada', 'desbloqueada'))) not valid;
alter table public.tarefa_mensagens validate constraint tarefa_mensagens_evento_check;

-- =============================================================================================
-- Função: importação da T1 (fase 1)
-- =============================================================================================
-- A importar_config_t0 (016), com o mesmo comportamento (trava a localidade, IS404, apaga interfaces e objetos de
-- import, MANTÉM os objetos de chamados ainda não concluídos, dedup/upsert por (espaco, nome_hash), grava regras_nomes e
-- importado_em) e mais p_ngfw_modo (profile-based | policy-based; o servidor sempre manda, padrão profile-based) em
-- localidades.ngfw_modo. As categorias de perfil caem no "else categoria" do espaço, como na coluna gerada.
create or replace function public.importar_config_t1(
  p_empresa uuid,
  p_localidade text,
  p_interfaces jsonb,
  p_objetos jsonb,
  p_regras_nomes text,
  p_ngfw_modo text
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
     set regras_nomes = nullif(p_regras_nomes, ''),
         importado_em = now(),
         ngfw_modo = coalesce(nullif(p_ngfw_modo, ''), 'profile-based')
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

revoke execute on function public.importar_config_t1(uuid, text, jsonb, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.importar_config_t1(uuid, text, jsonb, jsonb, text, text) to service_role;

notify pgrst, 'reload schema';

commit;

-- =============================================================================================
-- Conferência (rode depois do commit)
-- =============================================================================================

-- 1) Colunas novas. Esperado: 4 linhas (localidades.ngfw_modo, tasks.perfis, tarefa_mensagens.dependencia_tarefa_id
--    e evento), todas nullable.
select table_name, column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'localidades' and column_name = 'ngfw_modo')
     or (table_name = 'tasks' and column_name = 'perfis')
     or (table_name = 'tarefa_mensagens' and column_name in ('dependencia_tarefa_id', 'evento')))
 order by 1, 2;

-- 2) CHECKs e FKs (convalidated = true em todos).
select conrelid::regclass as tabela, conname, convalidated, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conname in ('objetos_categoria_check', 'localidades_ngfw_modo_check', 'tasks_perfis_cifrado_check',
                   'tarefa_mensagens_tipo_check', 'tarefa_mensagens_evento_check',
                   'tarefa_mensagens_dependencia_tarefa_id_fkey')
    or conrelid = 'public.tarefa_dependencias'::regclass
 order by 1, 2;

-- 3) tarefa_dependencias: RLS ligado, sem policies, vazia. Esperado: true, 0, 0.
select c.relrowsecurity as rls,
       (select count(*) from pg_policies where schemaname = 'public' and tablename = 'tarefa_dependencias') as policies,
       (select count(*) from public.tarefa_dependencias) as linhas
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'tarefa_dependencias';

-- 4) Índices novos. Esperado: tarefa_dependencias_tarefa_idx, tarefa_dependencias_depende_de_idx,
--    tarefa_dependencias_unica e tarefa_mensagens_dependencia_idx (+ o pkey).
select tablename, indexname from pg_indexes
 where schemaname = 'public'
   and (tablename = 'tarefa_dependencias' or indexname = 'tarefa_mensagens_dependencia_idx')
 order by 1, 2;

-- 5) Dados: nada mudou. Esperado: nenhuma localidade com ngfw_modo, nenhuma tarefa com perfis, nenhum objeto de perfil.
select count(ngfw_modo) as com_ngfw from public.localidades;
select count(perfis) as com_perfis from public.tasks;
select count(*) as perfis from public.objetos where categoria like 'perfil_%' or categoria = 'grupo_perfis';

-- 6) Funções: security_definer = false, anon/authenticated sem execute, service_role executa. Esperado: as 3.
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('importar_config_t1', 'importar_config_t0', 'importar_config_cifrado');

-- =============================================================================================
-- Reversão (só com o código da T1 fora do ar; apaga perfis importados, modo NGFW, perfis das regras e dependências):
--
-- begin;
-- drop function if exists public.importar_config_t1(uuid, text, jsonb, jsonb, text, text);
-- alter table public.tarefa_mensagens drop constraint if exists tarefa_mensagens_evento_check;
-- delete from public.tarefa_mensagens where tipo = 'dependencia';
-- alter table public.tarefa_mensagens drop constraint if exists tarefa_mensagens_tipo_check;
-- alter table public.tarefa_mensagens
--   add constraint tarefa_mensagens_tipo_check check (tipo in ('mensagem', 'status', 'responsavel')) not valid;
-- alter table public.tarefa_mensagens validate constraint tarefa_mensagens_tipo_check;
-- drop index if exists public.tarefa_mensagens_dependencia_idx;
-- alter table public.tarefa_mensagens drop constraint if exists tarefa_mensagens_dependencia_tarefa_id_fkey;
-- alter table public.tarefa_mensagens drop column if exists evento;
-- alter table public.tarefa_mensagens drop column if exists dependencia_tarefa_id;
-- drop table if exists public.tarefa_dependencias;
-- alter table public.tasks drop constraint if exists tasks_perfis_cifrado_check;
-- alter table public.tasks drop column if exists perfis;
-- alter table public.localidades drop constraint if exists localidades_ngfw_modo_check;
-- alter table public.localidades drop column if exists ngfw_modo;
-- delete from public.objetos where categoria like 'perfil_%' or categoria = 'grupo_perfis';
-- alter table public.objetos drop constraint if exists objetos_categoria_check;
-- alter table public.objetos add constraint objetos_categoria_check
--   check (categoria in ('endereco', 'grupo_endereco', 'servico', 'grupo_servico', 'usuario', 'grupo_usuario'));
-- notify pgrst, 'reload schema';
-- commit;
