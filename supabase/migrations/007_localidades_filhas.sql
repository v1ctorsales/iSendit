-- 007: localidades liberadas por empresa Filha.
--
-- O que muda:
--   - tabela nova `localidades_filhas (localidade_id, filha_uuid)`: N:N entre localidades da Pai e as Filhas dela.
--     A localidade continua da Pai (`localidades.empresa`) e o nome continua único por Pai: interfaces, objetos,
--     tarefas e as funções da 004 seguem ligadas pelo NOME e não mudam. O vínculo usa o ID da localidade
--     (renomear não mexe nele; excluir a localidade apaga os vínculos em cascata).
--   - localidade sem vínculo = nenhuma Filha vê (só a Pai). Nenhuma Filha ganha acesso por omissão.
--   - backfill: cada localidade vai para as Filhas que já enviaram tarefa para ela; numa Pai com uma Filha só,
--     todas as localidades dessa Pai vão para essa Filha. O resto fica sem Filha (a Pai libera em Configurações).
--   - 4 funções novas (RPC), no padrão da 004: listar_localidades, filha_acessa_localidade,
--     definir_filhas_localidade, criar_localidade.
--
-- Compatível com o código no ar: só cria uma tabela, um índice e funções novas, e insere linhas na tabela nova.
-- Nada que o código atual usa é alterado ou apagado. Sem o deploy, o app continua igual (todas as Filhas
-- veem todas as localidades da Pai).
--
-- QUANDO RODAR: ANTES do deploy do código das localidades por Filha, e o mais perto possível dele.
--   O código novo chama as funções desta migration: deploy sem ela = 500 na lista de localidades e no envio de
--   regras e objetos, para todos.
--   Localidades criadas pelo código antigo ENTRE esta migration e o deploy ficam sem vínculo (nenhuma Filha vê).
--   Por isso: rode a 007 pouco antes do deploy, ou rode de novo só o bloco "1c. Backfill" logo antes dele
--   (é idempotente: on conflict do nothing).
--
-- Ordem: 1a (prévia, só leitura, comentada) → conferir → rodar o arquivo inteiro → conferir o resultado do fim.
--
-- Tipos (docs/schema-atual.md): localidades.id bigint; empresas.uuid uuid (UNIQUE empresas_uuid_key);
-- localidades.empresa e empresas."empresaPai_uuid" são TEXT; tasks.empresa_origem_uuid uuid;
-- tasks.empresa_destino_uuid text. Os casts abaixo são explícitos.
--
-- Erros de negócio (traduzidos no servidor, server/actions/rede.js):
--   IS404 = localidade não encontrada (ou não é desta Pai) → HTTP 404
--   IS409 = já existe uma localidade com esse nome         → HTTP 409 (o UNIQUE também dá 23505 → 409)
--   IS422 = uma das Filhas não é Filha desta Pai            → HTTP 400 filha_invalida

-- =============================================================================================
-- 1a. PRÉVIA (só leitura). Rode ANTES do resto, sozinha, e confira:
--     - nenhuma Filha recebe localidade de outra (o histórico pode ter tarefa enviada para a localidade
--       "errada", já que hoje todas as Filhas veem todas as localidades da Pai);
--     - quais localidades ficariam sem Filha (motivo = 'sem_filha').
-- =============================================================================================
-- with filhas as (
--   select f.uuid, f.nome, f."empresaPai_uuid" as pai
--     from public.empresas f
--    where f."empresaPai_uuid" is not null and f.destinataria is not true
-- ),
-- unica as (
--   select pai, min(uuid::text)::uuid as filha from filhas group by pai having count(*) = 1
-- ),
-- historico as (
--   select distinct l.id as localidade_id, f.uuid as filha
--     from public.localidades l
--     join public.tasks t on t.empresa_destino_uuid = l.empresa and t.localidade = l.nome
--     join filhas f on f.uuid = t.empresa_origem_uuid and f.pai = l.empresa
-- ),
-- propostos as (
--   select localidade_id, filha, 'historico' as motivo from historico
--   union
--   select l.id, u.filha, 'unica_filha' from public.localidades l join unica u on u.pai = l.empresa
-- )
-- select p.nome as pai, l.nome as localidade, coalesce(f.nome, '(nenhuma)') as filha,
--        coalesce(string_agg(distinct pr.motivo, ', '), 'sem_filha') as motivo
--   from public.localidades l
--   left join public.empresas p on p.uuid::text = l.empresa
--   left join propostos pr on pr.localidade_id = l.id
--   left join public.empresas f on f.uuid = pr.filha
--  group by p.nome, l.nome, f.nome
--  order by p.nome, l.nome, f.nome;

-- =============================================================================================
-- 1b. Estrutura
-- =============================================================================================
create table if not exists public.localidades_filhas (
  localidade_id bigint not null references public.localidades(id) on delete cascade,
  filha_uuid    uuid   not null references public.empresas(uuid) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (localidade_id, filha_uuid)
);

create index if not exists localidades_filhas_filha_idx on public.localidades_filhas (filha_uuid);

-- Sem policies: só a service role (servidor) acessa. Seguro agora: o código no ar não usa esta tabela.
alter table public.localidades_filhas enable row level security;

-- =============================================================================================
-- 1c. Backfill (idempotente). Pode ser rodado de novo, sozinho, logo antes do deploy.
-- =============================================================================================

-- 1) Histórico: a Filha já enviou tarefa para a localidade (e é mesmo Filha daquela Pai).
insert into public.localidades_filhas (localidade_id, filha_uuid)
select distinct l.id, f.uuid
  from public.localidades l
  join public.tasks t
    on t.empresa_destino_uuid = l.empresa
   and t.localidade = l.nome
  join public.empresas f
    on f.uuid = t.empresa_origem_uuid
   and f."empresaPai_uuid" = l.empresa
   and f.destinataria is not true
on conflict do nothing;

-- 2) Pai com uma Filha só: todas as localidades dessa Pai vão para essa Filha.
insert into public.localidades_filhas (localidade_id, filha_uuid)
select l.id, u.filha
  from public.localidades l
  join (
    select f."empresaPai_uuid" as pai, min(f.uuid::text)::uuid as filha
      from public.empresas f
     where f."empresaPai_uuid" is not null and f.destinataria is not true
     group by f."empresaPai_uuid"
    having count(*) = 1
  ) u on u.pai = l.empresa
on conflict do nothing;

-- 3) OPCIONAL (comentado): liberar as localidades que ficaram SEM vínculo para TODAS as Filhas da Pai.
--    Mantém exatamente o comportamento de hoje para essas localidades: zero surpresa para as Filhas,
--    mas também nenhuma separação até a Pai ajustar em Configurações > Localidades.
--    Sem este bloco, elas ficam só com a Pai e aparecem destacadas para ela ("Nenhuma empresa Filha").
-- insert into public.localidades_filhas (localidade_id, filha_uuid)
-- select l.id, f.uuid
--   from public.localidades l
--   join public.empresas f
--     on f."empresaPai_uuid" = l.empresa
--    and f.destinataria is not true
--  where not exists (select 1 from public.localidades_filhas lf where lf.localidade_id = l.id)
--    and f.uuid is not null
-- on conflict do nothing;

-- =============================================================================================
-- 1d. Funções (RPC). security invoker, search_path fixo, uma transação por chamada.
-- =============================================================================================

-- Pai (p_filha null): todas as localidades da Pai, com as Filhas vinculadas (array vazio se nenhuma).
-- Filha: só as vinculadas a p_filha E da Pai p_pai (as Filhas de cada linha não importam para ela: vem vazio).
create or replace function public.listar_localidades(p_pai uuid, p_filha uuid default null)
returns table (id bigint, nome text, filhas uuid[])
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  if p_filha is null then
    return query
      select l.id, l.nome,
             coalesce(array_agg(lf.filha_uuid order by lf.filha_uuid) filter (where lf.filha_uuid is not null),
                      '{}'::uuid[])
        from localidades l
        left join localidades_filhas lf on lf.localidade_id = l.id
       where l.empresa = p_pai::text
       group by l.id, l.nome
       order by l.nome;
  else
    return query
      select l.id, l.nome, '{}'::uuid[]
        from localidades l
        join localidades_filhas lf on lf.localidade_id = l.id and lf.filha_uuid = p_filha
       where l.empresa = p_pai::text
       order by l.nome;
  end if;
end;
$$;

-- true se a localidade p_nome da Pai existe e está liberada para a Filha.
create or replace function public.filha_acessa_localidade(p_pai uuid, p_filha uuid, p_nome text)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select exists (
    select 1
      from localidades l
      join localidades_filhas lf on lf.localidade_id = l.id and lf.filha_uuid = p_filha
     where l.empresa = p_pai::text and l.nome = p_nome
  );
$$;

-- Confere que todas as Filhas são desta Pai (IS422 se alguma não for). Uso interno das duas abaixo.
create or replace function public._conferir_filhas(p_pai uuid, p_filhas uuid[])
returns uuid[]
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_filhas uuid[] := array(select distinct x from unnest(coalesce(p_filhas, '{}'::uuid[])) x where x is not null);
  v_validas integer;
begin
  select count(*) into v_validas
    from empresas e
   where e.uuid = any (v_filhas)
     and e."empresaPai_uuid" = p_pai::text
     and e.destinataria is not true;
  if v_validas <> coalesce(array_length(v_filhas, 1), 0) then
    raise exception 'Filha inválida' using errcode = 'IS422';
  end if;
  return v_filhas;
end;
$$;

-- Troca o conjunto de Filhas da localidade pelo novo (array vazio = nenhuma Filha).
create or replace function public.definir_filhas_localidade(p_pai uuid, p_nome text, p_filhas uuid[])
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id bigint;
  v_filhas uuid[];
begin
  select l.id into v_id from localidades l where l.empresa = p_pai::text and l.nome = p_nome;
  if v_id is null then
    raise exception 'Localidade não encontrada' using errcode = 'IS404';
  end if;

  v_filhas := _conferir_filhas(p_pai, p_filhas);

  delete from localidades_filhas where localidade_id = v_id and not (filha_uuid = any (v_filhas));
  insert into localidades_filhas (localidade_id, filha_uuid)
  select v_id, f from unnest(v_filhas) f
  on conflict do nothing;

  return jsonb_build_object(
    'filhas',
    coalesce((select jsonb_agg(lf.filha_uuid order by lf.filha_uuid) from localidades_filhas lf where lf.localidade_id = v_id),
             '[]'::jsonb)
  );
end;
$$;

-- Cria a localidade e os vínculos na mesma transação. Nome repetido: o UNIQUE (empresa, nome) dá 23505.
create or replace function public.criar_localidade(p_pai uuid, p_nome text, p_filhas uuid[])
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id bigint;
  v_filhas uuid[];
begin
  v_filhas := _conferir_filhas(p_pai, p_filhas);

  if exists (select 1 from localidades where empresa = p_pai::text and nome = p_nome) then
    raise exception 'Já existe uma localidade com esse nome' using errcode = 'IS409';
  end if;

  insert into localidades (nome, empresa) values (p_nome, p_pai::text) returning id into v_id;

  insert into localidades_filhas (localidade_id, filha_uuid)
  select v_id, f from unnest(v_filhas) f;

  return jsonb_build_object('id', v_id, 'filhas', to_jsonb(v_filhas));
end;
$$;

-- Só o servidor (service role) executa.
revoke execute on function public.listar_localidades(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.filha_acessa_localidade(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public._conferir_filhas(uuid, uuid[]) from public, anon, authenticated;
revoke execute on function public.definir_filhas_localidade(uuid, text, uuid[]) from public, anon, authenticated;
revoke execute on function public.criar_localidade(uuid, text, uuid[]) from public, anon, authenticated;

grant execute on function public.listar_localidades(uuid, uuid) to service_role;
grant execute on function public.filha_acessa_localidade(uuid, uuid, text) to service_role;
grant execute on function public._conferir_filhas(uuid, uuid[]) to service_role;
grant execute on function public.definir_filhas_localidade(uuid, text, uuid[]) to service_role;
grant execute on function public.criar_localidade(uuid, text, uuid[]) to service_role;

-- Recarrega o cache de schema do PostgREST (para as funções aparecerem na API na hora).
notify pgrst, 'reload schema';

-- =============================================================================================
-- 1e. Conferência
-- =============================================================================================

-- A tabela com RLS ligado e sem policies (rls_ligado = true, policies = 0).
select c.relname as tabela,
       c.relrowsecurity as rls_ligado,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'localidades_filhas';

-- As funções: security_definer = false, anon_executa = false, service_role_executa = true.
select p.proname,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('listar_localidades', 'filha_acessa_localidade', '_conferir_filhas',
                     'definir_filhas_localidade', 'criar_localidade');

-- Resumo por Pai: localidades, com Filha, sem Filha (e os nomes das sem Filha).
select p.nome as pai,
       count(*) as localidades,
       count(*) filter (where exists (select 1 from public.localidades_filhas lf where lf.localidade_id = l.id))
         as com_filha,
       count(*) filter (where not exists (select 1 from public.localidades_filhas lf where lf.localidade_id = l.id))
         as sem_filha,
       string_agg(l.nome, ', ' order by l.nome)
         filter (where not exists (select 1 from public.localidades_filhas lf where lf.localidade_id = l.id))
         as nomes_sem_filha
  from public.localidades l
  left join public.empresas p on p.uuid::text = l.empresa
 group by p.nome
 order by p.nome;

-- Vínculos criados (Pai / localidade / Filha).
select p.nome as pai, l.nome as localidade, f.nome as filha
  from public.localidades_filhas lf
  join public.localidades l on l.id = lf.localidade_id
  join public.empresas f on f.uuid = lf.filha_uuid
  left join public.empresas p on p.uuid::text = l.empresa
 order by p.nome, l.nome, f.nome;

-- =============================================================================================
-- Reversão (SÓ se o código das localidades por Filha ainda NÃO estiver no ar):
-- drop function if exists public.criar_localidade(uuid, text, uuid[]);
-- drop function if exists public.definir_filhas_localidade(uuid, text, uuid[]);
-- drop function if exists public._conferir_filhas(uuid, uuid[]);
-- drop function if exists public.filha_acessa_localidade(uuid, uuid, text);
-- drop function if exists public.listar_localidades(uuid, uuid);
-- drop table if exists public.localidades_filhas;
-- notify pgrst, 'reload schema';
-- =============================================================================================
