-- 008: cada localidade pertence a UMA empresa Filha (substitui o N:N da 007).
--
-- A 007 (já aplicada) criou:
--   - tabela public.localidades_filhas (localidade_id bigint → localidades.id on delete cascade,
--     filha_uuid uuid → empresas.uuid on delete cascade, created_at, PK (localidade_id, filha_uuid)),
--     índice localidades_filhas_filha_idx (filha_uuid), RLS ligado sem policies;
--   - funções listar_localidades(uuid, uuid), filha_acessa_localidade(uuid, uuid, text),
--     _conferir_filhas(uuid, uuid[]), definir_filhas_localidade(uuid, text, uuid[]), criar_localidade(uuid, text, uuid[]).
--
-- O que muda:
--   - coluna nova localidades.filha_uuid uuid NULL, FK empresas(uuid) ON DELETE SET NULL (apagar uma Filha devolve as
--     localidades dela para a Pai, sem Filha; nada do inventário se perde) + índice (empresa, filha_uuid).
--     Nullable no banco: o código no ar não a conhece e a conversão pode deixar localidades sem Filha. A obrigatoriedade
--     é do servidor e da tela (criar e salvar).
--   - conversão: um vínculo só na localidades_filhas → essa Filha; Pai com uma Filha só → essa Filha; o resto fica SEM
--     Filha (nenhuma Filha vê; a Pai escolhe em Configurações > Localidades).
--   - funções: as 5 da 007 saem; entram criar_localidade(uuid, text, uuid) e atualizar_localidade(uuid, text, text, uuid).
--     Listar e checar acesso viram consultas simples no servidor (sem função).
--   - a tabela localidades_filhas NÃO é apagada aqui: fica como registro até o deploy novo estar conferido
--     (supabase/sql/pos-deploy-localidades-filhas.sql, depois do deploy).
--
-- Compatível com o código no ar (main): coluna nova, nullable, sem default (os inserts antigos gravam null); as funções
-- removidas e as novas não são usadas por ele.
--
-- QUANDO RODAR: ANTES do deploy do código novo, e o mais perto possível dele. Deploy sem a 008 = 500 na lista de
-- localidades e nos envios de regras e objetos (a coluna não existe).
-- Localidades criadas pelo código antigo entre a 008 e o deploy ficam sem Filha. O bloco "Conversão 2" (Pai com uma
-- Filha só) pode ser rodado de novo logo antes do deploy (só mexe onde filha_uuid is null).
--
-- Erros de negócio (traduzidos em server/actions/rede.js):
--   IS404 = localidade não encontrada (ou de outra Pai) → 404
--   IS409 / 23505 = já existe uma localidade com esse nome → 409
--   IS422 = a Filha não é Filha desta Pai (ou não foi informada) → 400 filha_invalida

-- =============================================================================================
-- PRÉVIA (só leitura). Rode ANTES, sozinha (descomente), e confira as decisões, principalmente 'varias_filhas'.
-- =============================================================================================
-- with filhas as (
--   select f.uuid, f.nome, f."empresaPai_uuid" as pai
--     from public.empresas f
--    where f."empresaPai_uuid" is not null and f.destinataria is not true
-- ),
-- unica as (
--   select pai from filhas group by pai having count(*) = 1
-- ),
-- vinculos as (
--   select l.id as localidade_id, f.uuid as filha, f.nome as filha_nome,
--          (select count(*) from public.tasks t
--            where t.empresa_destino_uuid = l.empresa and t.localidade = l.nome
--              and t.empresa_origem_uuid = f.uuid) as tarefas,
--          (select max(t.created_at) from public.tasks t
--            where t.empresa_destino_uuid = l.empresa and t.localidade = l.nome
--              and t.empresa_origem_uuid = f.uuid) as ultima_tarefa
--     from public.localidades l
--     join public.localidades_filhas lf on lf.localidade_id = l.id
--     join filhas f on f.uuid = lf.filha_uuid and f.pai = l.empresa
-- ),
-- decisao as (
--   select l.id, p.nome as pai, l.nome as localidade,
--          string_agg(v.filha_nome || ' (' || v.tarefas || ' tarefas'
--                     || coalesce(', última ' || to_char(v.ultima_tarefa, 'DD/MM/YYYY'), '') || ')', '; '
--                     order by v.filha_nome) as filhas_hoje,
--          case
--            when count(v.filha) = 1 then 'uma_filha'
--            when count(v.filha) > 1 then 'varias_filhas'
--            when exists (select 1 from unica u where u.pai = l.empresa) then 'unica_filha_da_pai'
--            else 'sem_vinculo'
--          end as decisao
--     from public.localidades l
--     left join public.empresas p on p.uuid::text = l.empresa
--     left join vinculos v on v.localidade_id = l.id
--    group by l.id, p.nome, l.nome, l.empresa
-- )
-- select pai, localidade, coalesce(filhas_hoje, '(nenhuma)') as filhas_hoje, decisao,
--        case decisao when 'uma_filha' then 'recebe a Filha' when 'unica_filha_da_pai' then 'recebe a Filha'
--                     else 'fica SEM Filha' end as resultado
--   from decisao
--  order by pai, localidade;
--
-- Total por decisão (rode junto, com o mesmo "with" acima):
-- select decisao, count(*) from decisao group by decisao order by decisao;

-- =============================================================================================
-- Estrutura
-- =============================================================================================
alter table public.localidades
  add column if not exists filha_uuid uuid null
  references public.empresas(uuid) on delete set null;

create index if not exists localidades_empresa_filha_idx on public.localidades (empresa, filha_uuid);

-- =============================================================================================
-- Conversão (só onde filha_uuid is null: pode rodar de novo)
-- =============================================================================================

-- 1) Um vínculo só na localidades_filhas → essa Filha (se ainda for Filha da mesma Pai).
update public.localidades l
   set filha_uuid = v.filha
  from (
    select lf.localidade_id, min(lf.filha_uuid::text)::uuid as filha
      from public.localidades_filhas lf
     group by lf.localidade_id
    having count(*) = 1
  ) v
  join public.empresas f on f.uuid = v.filha and f.destinataria is not true
 where l.id = v.localidade_id
   and l.filha_uuid is null
   and f."empresaPai_uuid" = l.empresa;

-- 2) Pai com uma Filha só: as localidades dela ainda sem Filha → essa Filha.
update public.localidades l
   set filha_uuid = u.filha
  from (
    select f."empresaPai_uuid" as pai, min(f.uuid::text)::uuid as filha
      from public.empresas f
     where f."empresaPai_uuid" is not null and f.destinataria is not true and f.uuid is not null
     group by f."empresaPai_uuid"
    having count(*) = 1
  ) u
 where l.empresa = u.pai
   and l.filha_uuid is null;

-- 3) Vários vínculos, ou nenhum numa Pai com várias Filhas: FICAM SEM FILHA (de propósito). Escolher uma das Filhas
--    tiraria o acesso das outras sem aviso, ou entregaria a localidade à Filha errada. A Pai decide no painel.

-- 4) OPCIONAL (comentado): nas de vários vínculos, a Filha vinculada com MAIS tarefas nessa localidade (empate: a da
--    tarefa mais recente; sem tarefas: fica sem Filha). Risco: as outras Filhas vinculadas perdem o acesso sem aviso,
--    e "mais tarefas" pode não ser a dona real (ex.: um datacenter compartilhado).
-- update public.localidades l
--    set filha_uuid = escolha.filha
--   from (
--     select distinct on (l2.id) l2.id as localidade_id, lf.filha_uuid as filha
--       from public.localidades l2
--       join public.localidades_filhas lf on lf.localidade_id = l2.id
--       join public.empresas f on f.uuid = lf.filha_uuid
--                             and f."empresaPai_uuid" = l2.empresa and f.destinataria is not true
--       join lateral (
--         select count(*) as n, max(t.created_at) as ultima
--           from public.tasks t
--          where t.empresa_destino_uuid = l2.empresa and t.localidade = l2.nome
--            and t.empresa_origem_uuid = lf.filha_uuid
--       ) t on t.n > 0
--      where l2.filha_uuid is null
--        and (select count(*) from public.localidades_filhas x where x.localidade_id = l2.id) > 1
--      order by l2.id, t.n desc, t.ultima desc
--   ) escolha
--  where l.id = escolha.localidade_id and l.filha_uuid is null;

-- =============================================================================================
-- Funções: saem as da 007 (só a branch nova as usava), entram as 2 novas.
-- =============================================================================================
drop function if exists public.listar_localidades(uuid, uuid);
drop function if exists public.filha_acessa_localidade(uuid, uuid, text);
drop function if exists public.definir_filhas_localidade(uuid, text, uuid[]);
drop function if exists public.criar_localidade(uuid, text, uuid[]);
drop function if exists public._conferir_filhas(uuid, uuid[]);

-- Confere que p_filha é Filha da Pai (null também é inválido: a Filha é obrigatória) e cria a localidade com ela.
create or replace function public.criar_localidade(p_pai uuid, p_nome text, p_filha uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id bigint;
begin
  if p_filha is null or not exists (
    select 1 from empresas e
     where e.uuid = p_filha and e."empresaPai_uuid" = p_pai::text and e.destinataria is not true
  ) then
    raise exception 'Filha inválida' using errcode = 'IS422';
  end if;

  if exists (select 1 from localidades where empresa = p_pai::text and nome = p_nome) then
    raise exception 'Já existe uma localidade com esse nome' using errcode = 'IS409';
  end if;

  insert into localidades (nome, empresa, filha_uuid) values (p_nome, p_pai::text, p_filha) returning id into v_id;
  return jsonb_build_object('id', v_id, 'nome', p_nome, 'filha_uuid', p_filha);
end;
$$;

-- Nome e Filha num salvar só, numa transação. O renomear reaproveita renomear_localidade (004): interfaces, objetos e
-- tarefas da Pai acompanham o nome. Qualquer erro desfaz tudo (nem o nome nem a Filha mudam).
create or replace function public.atualizar_localidade(p_pai uuid, p_nome text, p_novo_nome text, p_filha uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id bigint;
  v_anterior uuid;
  v_total jsonb := jsonb_build_object('interfaces', 0, 'objetos', 0, 'tarefas', 0);
begin
  select l.id, l.filha_uuid into v_id, v_anterior
    from localidades l
   where l.empresa = p_pai::text and l.nome = p_nome
   for update;
  if v_id is null then
    raise exception 'Localidade não encontrada' using errcode = 'IS404';
  end if;

  if p_filha is null or not exists (
    select 1 from empresas e
     where e.uuid = p_filha and e."empresaPai_uuid" = p_pai::text and e.destinataria is not true
  ) then
    raise exception 'Filha inválida' using errcode = 'IS422';
  end if;

  if p_novo_nome is not null and p_novo_nome <> p_nome then
    v_total := renomear_localidade(p_pai, p_nome, p_novo_nome);
  end if;

  update localidades set filha_uuid = p_filha where id = v_id;

  return jsonb_build_object(
    'nome', coalesce(p_novo_nome, p_nome),
    'filha_uuid', p_filha,
    'filha_anterior', v_anterior
  ) || v_total;
end;
$$;

revoke execute on function public.criar_localidade(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.atualizar_localidade(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.criar_localidade(uuid, text, uuid) to service_role;
grant execute on function public.atualizar_localidade(uuid, text, text, uuid) to service_role;

notify pgrst, 'reload schema';

-- =============================================================================================
-- Conferência
-- =============================================================================================

-- Coluna (uuid, nullable, sem default).
select column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public' and table_name = 'localidades' and column_name = 'filha_uuid';

-- FK com on delete set null (confdeltype = 'n') e o índice.
select conname, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conrelid = 'public.localidades'::regclass and contype = 'f';
select indexname, indexdef from pg_indexes where schemaname = 'public' and indexname = 'localidades_empresa_filha_idx';

-- Funções: as 2 novas com security_definer = false, anon_executa = false, service_role_executa = true;
-- as 5 da 007 não podem aparecer (e criar_localidade só com a assinatura nova: args = 'p_pai uuid, p_nome text, p_filha uuid').
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('criar_localidade', 'atualizar_localidade', 'listar_localidades', 'filha_acessa_localidade',
                     'definir_filhas_localidade', '_conferir_filhas')
 order by 1, 2;

-- Resumo por Pai: localidades, com Filha, sem Filha (e os nomes das sem Filha).
select p.nome as pai,
       count(*) as localidades,
       count(l.filha_uuid) as com_filha,
       count(*) - count(l.filha_uuid) as sem_filha,
       string_agg(l.nome, ', ' order by l.nome) filter (where l.filha_uuid is null) as nomes_sem_filha
  from public.localidades l
  left join public.empresas p on p.uuid::text = l.empresa
 group by p.nome
 order by p.nome;

-- =============================================================================================
-- Reversão (só com o código novo fora do ar). A localidades_filhas continua lá: nada se perde.
-- drop function if exists public.atualizar_localidade(uuid, text, text, uuid);
-- drop function if exists public.criar_localidade(uuid, text, uuid);
-- drop index if exists public.localidades_empresa_filha_idx;
-- alter table public.localidades drop column if exists filha_uuid;
-- notify pgrst, 'reload schema';
-- (As funções da 007 podem ser recriadas rodando de novo só o bloco "1d" da 007.)
-- =============================================================================================
