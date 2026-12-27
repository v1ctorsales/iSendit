-- 022: seção Segurança (limite de tentativas, atividade recente) e verificação em duas etapas (MFA por app autenticador).
-- Roteiro em docs/deploy-seguranca.md.
--
-- O que muda (só aditivo; compatível com o código no ar, que não cita nada disto):
--   - usuarios.mfa_segredo (cifrado, CHECK 'enc:v%'), mfa_ativado_em (null = desligada; segredo com mfa_ativado_em null =
--     ativação começada e não concluída) e mfa_ultimo_passo (último intervalo de 30 s aceito: um código não vale duas vezes).
--   - usuario_mfa_codigos: códigos de recuperação (só o SHA-256; uso único).
--   - tentativas_acesso: contadores de tentativas por chave (HMAC de e-mail/IP ou id do usuário; nunca o valor em claro).
--   - eventos_seguranca: a atividade recente de cada pessoa (tipo, navegador resumido, país; nunca o IP). 90 dias.
--   - funções: registrar_tentativas, liberar_tentativas, mfa_ativar, mfa_desativar, mfa_trocar_codigos,
--     registrar_evento_seguranca.
--
-- QUANDO RODAR: depois da 021 e antes do deploy. Pode ser rodada dias antes.

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente). Esperado: 1 linha, com usuarios = true e mfa = 0.
-- =============================================================================================
-- select to_regclass('public.usuarios') is not null as usuarios,
--        (select count(*) from information_schema.columns
--          where table_schema = 'public' and table_name = 'usuarios' and column_name like 'mfa_%') as mfa;

begin;

alter table public.usuarios
  add column if not exists mfa_segredo text null,
  add column if not exists mfa_ativado_em timestamptz null,
  add column if not exists mfa_ultimo_passo bigint null;
alter table public.usuarios drop constraint if exists usuarios_mfa_segredo_check;
alter table public.usuarios add constraint usuarios_mfa_segredo_check
  check (mfa_segredo is null or mfa_segredo like 'enc:v%');
alter table public.usuarios drop constraint if exists usuarios_mfa_ativa_check;
alter table public.usuarios add constraint usuarios_mfa_ativa_check
  check (mfa_ativado_em is null or mfa_segredo is not null);

create table if not exists public.usuario_mfa_codigos (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references public.usuarios (id) on delete cascade,
  codigo_hash text not null check (codigo_hash ~ '^[0-9a-f]{64}$'),
  usado_em timestamptz null,
  created_at timestamptz not null default now(),
  constraint usuario_mfa_codigos_unq unique (usuario_id, codigo_hash)
);
alter table public.usuario_mfa_codigos enable row level security;   -- sem policies: só a service role

create table if not exists public.tentativas_acesso (
  chave text primary key,
  total integer not null,
  expira_em timestamptz not null
);
create index if not exists tentativas_acesso_expira_idx on public.tentativas_acesso (expira_em);
alter table public.tentativas_acesso enable row level security;

create table if not exists public.eventos_seguranca (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references public.usuarios (id) on delete cascade,
  tipo text not null check (tipo in (
    'login', 'senha_alterada', 'senha_redefinida', 'sessoes_encerradas', 'mfa_ativada', 'mfa_desativada',
    'mfa_desativada_admin', 'mfa_codigo_recuperacao', 'mfa_codigos_novos', 'mfa_bloqueio')),
  navegador text null check (navegador is null or char_length(navegador) <= 60),
  pais text null check (pais is null or pais ~ '^[A-Z]{2}$'),
  created_at timestamptz not null default now()
);
create index if not exists eventos_seguranca_usuario_idx on public.eventos_seguranca (usuario_id, id desc);
alter table public.eventos_seguranca enable row level security;

-- Conta uma tentativa em cada chave ANTES de conferir a senha ou o código (pedidos simultâneos não passam do limite).
-- p_limites = [{ "chave": text, "max": int, "janela_s": int }]. Janela fixa: começa na 1ª tentativa e não se estende.
-- Devolve { bloqueado, segundos (até a maior janela estourada acabar), estourou_agora: chaves que passaram do limite NESTA
-- chamada (para avisar uma vez só) }.
create or replace function public.registrar_tentativas(p_limites jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_item record;
  v_linha tentativas_acesso%rowtype;
  v_segundos integer := 0;
  v_agora_estourou text[] := '{}';
begin
  -- Faxina barata das janelas vencidas (sem esperar por linhas em uso).
  delete from tentativas_acesso
   where chave in (select chave from tentativas_acesso where expira_em < now() - interval '1 hour'
                    order by expira_em limit 50 for update skip locked);

  -- Sempre na mesma ordem: duas chamadas com as mesmas chaves não se travam.
  for v_item in
    select x.chave, x.max, x.janela_s
      from jsonb_to_recordset(p_limites) as x(chave text, max integer, janela_s integer)
     order by x.chave
  loop
    insert into tentativas_acesso as t (chave, total, expira_em)
    values (v_item.chave, 1, now() + make_interval(secs => v_item.janela_s))
    on conflict (chave) do update
      set total = case when t.expira_em <= now() then 1 else t.total + 1 end,
          expira_em = case when t.expira_em <= now() then excluded.expira_em else t.expira_em end
    returning * into v_linha;

    if v_linha.total > v_item.max then
      v_segundos := greatest(v_segundos, ceil(extract(epoch from (v_linha.expira_em - now())))::integer, 1);
      if v_linha.total = v_item.max + 1 then
        v_agora_estourou := v_agora_estourou || v_item.chave;
      end if;
    end if;
  end loop;

  return jsonb_build_object('bloqueado', v_segundos > 0, 'segundos', v_segundos,
                            'estourou_agora', to_jsonb(v_agora_estourou));
end;
$$;

-- Acertou: zera as chaves da pessoa (p_zerar) e devolve a tentativa contada nas chaves compartilhadas, como a do IP
-- (p_devolver): numa rede com muita gente, só os erros contam.
create or replace function public.liberar_tentativas(p_zerar text[], p_devolver text[])
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from tentativas_acesso where chave = any (coalesce(p_zerar, '{}'));
  update tentativas_acesso set total = greatest(total - 1, 0) where chave = any (coalesce(p_devolver, '{}'));
end;
$$;

-- Conclui a ativação: só se o segredo gravado ainda é o que foi conferido e ela não está ativa. Grava os códigos de
-- recuperação e derruba as outras sessões. Devolve a sessao_versao nova, ou null se não valeu.
create or replace function public.mfa_ativar(p_usuario uuid, p_segredo text, p_passo bigint, p_hashes text[])
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_versao integer;
begin
  update usuarios
     set mfa_ativado_em = now(), mfa_ultimo_passo = p_passo, sessao_versao = sessao_versao + 1
   where id = p_usuario and mfa_segredo = p_segredo and mfa_ativado_em is null
  returning sessao_versao into v_versao;
  if not found then
    return null;
  end if;
  delete from usuario_mfa_codigos where usuario_id = p_usuario;
  insert into usuario_mfa_codigos (usuario_id, codigo_hash) select p_usuario, h from unnest(p_hashes) as h;
  return v_versao;
end;
$$;

-- Desliga (a própria pessoa, um Admin ou o suporte): apaga segredo e códigos e derruba as sessões. Null = não estava ativa.
create or replace function public.mfa_desativar(p_usuario uuid)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_versao integer;
begin
  update usuarios
     set mfa_segredo = null, mfa_ativado_em = null, mfa_ultimo_passo = null, sessao_versao = sessao_versao + 1
   where id = p_usuario and mfa_ativado_em is not null
  returning sessao_versao into v_versao;
  if not found then
    return null;
  end if;
  delete from usuario_mfa_codigos where usuario_id = p_usuario;
  return v_versao;
end;
$$;

-- Códigos de recuperação novos: os antigos deixam de valer. False = a verificação não está ativa.
create or replace function public.mfa_trocar_codigos(p_usuario uuid, p_hashes text[])
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
begin
  perform 1 from usuarios where id = p_usuario and mfa_ativado_em is not null for update;
  if not found then
    return false;
  end if;
  delete from usuario_mfa_codigos where usuario_id = p_usuario;
  insert into usuario_mfa_codigos (usuario_id, codigo_hash) select p_usuario, h from unnest(p_hashes) as h;
  return true;
end;
$$;

-- Grava um evento e apaga os da mesma pessoa com mais de 90 dias.
create or replace function public.registrar_evento_seguranca(p_usuario uuid, p_tipo text, p_navegador text, p_pais text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  insert into eventos_seguranca (usuario_id, tipo, navegador, pais) values (p_usuario, p_tipo, p_navegador, p_pais);
  delete from eventos_seguranca where usuario_id = p_usuario and created_at < now() - interval '90 days';
end;
$$;

revoke execute on function public.registrar_tentativas(jsonb) from public, anon, authenticated;
revoke execute on function public.liberar_tentativas(text[], text[]) from public, anon, authenticated;
revoke execute on function public.mfa_ativar(uuid, text, bigint, text[]) from public, anon, authenticated;
revoke execute on function public.mfa_desativar(uuid) from public, anon, authenticated;
revoke execute on function public.mfa_trocar_codigos(uuid, text[]) from public, anon, authenticated;
revoke execute on function public.registrar_evento_seguranca(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.registrar_tentativas(jsonb) to service_role;
grant execute on function public.liberar_tentativas(text[], text[]) to service_role;
grant execute on function public.mfa_ativar(uuid, text, bigint, text[]) to service_role;
grant execute on function public.mfa_desativar(uuid) to service_role;
grant execute on function public.mfa_trocar_codigos(uuid, text[]) to service_role;
grant execute on function public.registrar_evento_seguranca(uuid, text, text, text) to service_role;

notify pgrst, 'reload schema';

commit;

-- =============================================================================================
-- Conferência (rode depois do commit)
-- =============================================================================================
-- 1) Esperado: 3 linhas com rls_ligado = true e policies = 0.
select c.relname as tabela, c.relrowsecurity as rls_ligado,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('usuario_mfa_codigos', 'tentativas_acesso', 'eventos_seguranca')
 order by 1;

-- 2) Esperado: 6 linhas com security_definer = false, anon_executa = false, service_role_executa = true.
select p.proname, p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('registrar_tentativas', 'liberar_tentativas', 'mfa_ativar', 'mfa_desativar', 'mfa_trocar_codigos',
                     'registrar_evento_seguranca')
 order by 1;

-- 3) Esperado: total = usuários da base, com_mfa = 0.
select count(*) as total, count(mfa_ativado_em) as com_mfa from public.usuarios;

-- =============================================================================================
-- Reversão (só com o código novo fora do ar). Quem tinha ativado perde a verificação em duas etapas.
-- begin;
-- drop function if exists public.registrar_evento_seguranca(uuid, text, text, text);
-- drop function if exists public.mfa_trocar_codigos(uuid, text[]);
-- drop function if exists public.mfa_desativar(uuid);
-- drop function if exists public.mfa_ativar(uuid, text, bigint, text[]);
-- drop function if exists public.liberar_tentativas(text[], text[]);
-- drop function if exists public.registrar_tentativas(jsonb);
-- drop table if exists public.eventos_seguranca, public.tentativas_acesso, public.usuario_mfa_codigos;
-- alter table public.usuarios drop column if exists mfa_segredo, drop column if exists mfa_ativado_em,
--   drop column if exists mfa_ultimo_passo;
-- notify pgrst, 'reload schema';
-- commit;
-- =============================================================================================
