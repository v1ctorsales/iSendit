-- 009: clientes cadastrados pela Administradora, com convite por e-mail.
--
-- O que muda:
--   - empresas.convite_pendente boolean NOT NULL DEFAULT false: conta criada por convite que ainda não definiu a senha.
--     As contas de hoje ficam false (o default preenche). Conta pendente não entra pelo login.
--   - empresas.convite_enviado_em timestamptz NULL: quando o último convite saiu (intervalo de 60 s entre reenvios,
--     limite de 30 por hora por Administradora e o status "expirado" depois de 7 dias).
--   - índice empresas_email_lower_idx (lower(email)): o cadastro confere o e-mail sem diferenciar maiúsculas.
--     NÃO há índice único: a produção pode ter e-mails duplicados antigos (ver a prévia). A função trava por e-mail.
--     O índice de "empresaPai_uuid" já existe (empresas_pai_idx, migration 001).
--   - funções criar_cliente(uuid, text, text, text, text) e excluir_cliente(uuid, uuid, boolean).
--
-- Compatível com o código da main no ar: colunas novas com default (os inserts antigos não as citam e as contas
-- existentes ficam convite_pendente = false, então o login antigo continua igual), um índice e funções novas.
--
-- QUANDO RODAR: DEPOIS da 008 e ANTES do deploy. Deploy sem a 009 = login quebrado para todos (o código novo lê
-- convite_pendente).
--
-- Erros de negócio (traduzidos em server/actions/clientes.js):
--   IS404 = Administradora não encontrada / cliente não é desta Administradora → 404
--   IS409 = e-mail já usado por alguma empresa → 409 email_em_uso

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) E-mails repetidos (sem diferenciar maiúsculas nem espaços). Não corrige nada: o login desses e-mails já falha hoje.
-- select lower(trim(e.email)) as email, count(*) as contas,
--        string_agg(coalesce(e.nome, '(sem nome)') || ' [' ||
--                   case when e.destinataria is true then 'administradora' else 'cliente' end || '] ' || e.uuid,
--                   '; ' order by e.nome) as empresas
--   from public.empresas e
--  where e.email is not null
--  group by lower(trim(e.email))
-- having count(*) > 1
--  order by 1;
--
-- 2) Toda FK que aponta para empresas, com a regra de ON DELETE (confdeltype: a = no action, r = restrict,
--    c = cascade, n = set null, d = set default). Excluir um cliente apaga a linha em empresas: uma FK com
--    'a' ou 'r' barraria a exclusão. Esperado: só localidades.filha_uuid (n, 008) e localidades_filhas.filha_uuid
--    (c, 007; some na limpeza pós-deploy da 008). Se aparecer outra, PARE e avise antes de rodar a 009.
-- select c.conrelid::regclass as tabela, c.conname, pg_get_constraintdef(c.oid) as definicao, c.confdeltype
--   from pg_constraint c
--  where c.contype = 'f' and c.confrelid = 'public.empresas'::regclass
--  order by 1, 2;

-- =============================================================================================
-- Estrutura
-- =============================================================================================
alter table public.empresas
  add column if not exists convite_pendente boolean not null default false,
  add column if not exists convite_enviado_em timestamptz null;

create index if not exists empresas_email_lower_idx on public.empresas (lower(email));
-- empresas_pai_idx ("empresaPai_uuid") já existe desde a 001.

-- =============================================================================================
-- Funções
-- =============================================================================================

-- Cria o cliente (conta pendente) da Administradora. A senha é um hash de bytes aleatórios gerado no servidor
-- (ninguém a conhece; a coluna é NOT NULL). Trava por e-mail: duas criações simultâneas do mesmo e-mail não passam.
create or replace function public.criar_cliente(
  p_pai uuid, p_nome text, p_email text, p_idioma text, p_senha_hash text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_email text := lower(trim(p_email));
  v_uuid uuid;
begin
  if not exists (select 1 from empresas where uuid = p_pai and destinataria is true) then
    raise exception 'Administradora não encontrada' using errcode = 'IS404';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_email));

  if exists (select 1 from empresas where lower(trim(email)) = v_email) then
    raise exception 'E-mail em uso' using errcode = 'IS409';
  end if;

  insert into empresas (nome, email, destinataria, "empresaPai_uuid", senha, idioma, convite_pendente)
  values (p_nome, v_email, false, p_pai::text, p_senha_hash, p_idioma, true)
  returning uuid into v_uuid;

  return jsonb_build_object('uuid', v_uuid, 'nome', p_nome, 'email', v_email);
end;
$$;

-- Exclui o cliente da Administradora numa transação. Com p_excluir_localidades, apaga antes cada localidade dele
-- (interfaces e objetos junto, via excluir_localidade da 004). Sem, as localidades ficam com a Administradora e sem
-- cliente (on delete set null da 008). As tarefas ficam (histórico com o nome gravado nelas).
create or replace function public.excluir_cliente(p_pai uuid, p_cliente uuid, p_excluir_localidades boolean)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_loc record;
  v_r jsonb;
  v_excluidas integer := 0;
  v_sem_cliente integer := 0;
  v_interfaces integer := 0;
  v_objetos integer := 0;
begin
  perform 1 from empresas
   where uuid = p_cliente and "empresaPai_uuid" = p_pai::text and destinataria is not true
   for update;
  if not found then
    raise exception 'Cliente não encontrado' using errcode = 'IS404';
  end if;

  if p_excluir_localidades then
    for v_loc in
      select nome from localidades where empresa = p_pai::text and filha_uuid = p_cliente
    loop
      v_r := excluir_localidade(p_pai, v_loc.nome);
      v_excluidas := v_excluidas + coalesce((v_r->>'localidades')::int, 0);
      v_interfaces := v_interfaces + coalesce((v_r->>'interfaces')::int, 0);
      v_objetos := v_objetos + coalesce((v_r->>'objetos')::int, 0);
    end loop;
  else
    select count(*) into v_sem_cliente from localidades where empresa = p_pai::text and filha_uuid = p_cliente;
  end if;

  delete from empresas where uuid = p_cliente;

  return jsonb_build_object(
    'localidades_excluidas', v_excluidas,
    'localidades_sem_cliente', v_sem_cliente,
    'interfaces', v_interfaces,
    'objetos', v_objetos
  );
end;
$$;

revoke execute on function public.criar_cliente(uuid, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.excluir_cliente(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.criar_cliente(uuid, text, text, text, text) to service_role;
grant execute on function public.excluir_cliente(uuid, uuid, boolean) to service_role;

notify pgrst, 'reload schema';

-- =============================================================================================
-- Conferência
-- =============================================================================================

-- Colunas: convite_pendente boolean NOT NULL default false; convite_enviado_em timestamptz nullable.
select column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public' and table_name = 'empresas'
   and column_name in ('convite_pendente', 'convite_enviado_em');

-- Índices.
select indexname, indexdef from pg_indexes
 where schemaname = 'public' and indexname in ('empresas_email_lower_idx', 'empresas_pai_idx');

-- Funções: security_definer = false, anon_executa = false, service_role_executa = true.
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('criar_cliente', 'excluir_cliente')
 order by 1;

-- Contas pendentes logo depois da migration: tem que ser 0.
select count(*) as pendentes from public.empresas where convite_pendente;

-- =============================================================================================
-- Reversão (só com o código novo fora do ar):
-- drop function if exists public.excluir_cliente(uuid, uuid, boolean);
-- drop function if exists public.criar_cliente(uuid, text, text, text, text);
-- drop index if exists public.empresas_email_lower_idx;
-- alter table public.empresas drop column if exists convite_enviado_em, drop column if exists convite_pendente;
-- notify pgrst, 'reload schema';
-- =============================================================================================
