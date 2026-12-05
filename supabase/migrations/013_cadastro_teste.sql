-- 013: cadastro de Administradora pelo site e período de teste (usuários, fase 2). Roteiro em docs/deploy-usuarios.md.
--
-- O que muda (só aditivo):
--   - empresas.plano ('teste' | 'gratis' | 'starter' | 'pro' | 'enterprise'; null = conta antiga, sem plano),
--     empresas.acesso_ate (null = SEM LIMITE), empresas.origem ('manual' | 'cadastro' | 'convite', default 'manual') e
--     empresas.cadastro_ip_hash (HMAC do IP do cadastro com a chave de índice, prefixo 'ip:'; o IP nunca é gravado).
--     Todas as contas que já existem ficam com acesso_ate null (sem limite) e origem 'manual' (os clientes: 'convite').
--   - usuarios.aviso_conta_em: o último e-mail "você já tem uma conta" (no máximo 1 por hora por e-mail).
--   - trigger empresas_origem_cliente: todo cliente novo (destinataria não true, com "empresaPai_uuid") nasce com
--     origem 'convite', venha do código novo (criar_cliente_com_usuario) ou do antigo (criar_cliente_cifrado).
--   - funções novas: cadastrar_administradora, contar_cadastros, iniciar_teste, aceitar_convite, liberar_conta.
--   - sessao_usuario (012) é RECRIADA de forma compatível: devolve as mesmas chaves e mais `conta` (estado da conta da
--     Administradora: a própria ou a do cliente). O código da fase 1 ignora a chave nova.
--
-- Compatível com o código no ar (a main e a fase 1): colunas novas nullable ou com default, funções novas, uma função
-- recriada só com chaves a mais. Nada lê as colunas novas antes do deploy desta fase.
--
-- QUANDO RODAR: DEPOIS da 012 e do `npm run cripto -- migrar-usuarios --aplicar`, ANTES do deploy desta fase. Como as
-- duas fases sobem num deploy só, a ordem completa está em docs/deploy-usuarios.md.
--
-- Estado da conta (calculado aqui, em sessao_usuario, sempre pela ADMINISTRADORA):
--   ativa    = acesso_ate null, ou no futuro com plano <> 'teste'
--   teste    = plano 'teste' e acesso_ate no futuro (dias_restantes arredondado para cima)
--   expirada = acesso_ate no passado (teste ou plano vencido). A conta fica DESATIVADA, não apagada.
--
-- Erros de negócio (traduzidos no servidor):
--   IS404 = empresa não encontrada ou não é Administradora (liberar_conta)
--   IS409 = e-mail já usado (cadastrar_administradora; o servidor responde o mesmo 200 de sempre)
--   IS422 = plano inválido (liberar_conta)

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) empresas.created_at existe (timestamptz, default now()): esperado 1 linha.
-- select column_name, data_type, column_default
--   from information_schema.columns
--  where table_schema = 'public' and table_name = 'empresas' and column_name = 'created_at';
--
-- 2) Contagens (para conferir depois): todas continuam sem limite.
-- select count(*) filter (where destinataria is true) as administradoras,
--        count(*) filter (where destinataria is not true and "empresaPai_uuid" is not null) as clientes,
--        count(*) filter (where destinataria is not true and "empresaPai_uuid" is null) as clientes_sem_administradora
--   from public.empresas;
--
-- 3) A 012 está aplicada e o migrar-usuarios rodou: esperado 0 empresas sem proprietário.
-- select count(*) as empresas_sem_proprietario
--   from public.empresas e
--  where not exists (select 1 from public.usuarios u where u.empresa_uuid = e.uuid and u.dono);

begin;

-- =============================================================================================
-- Estrutura
-- =============================================================================================
alter table public.empresas
  add column if not exists plano text null,
  add column if not exists acesso_ate timestamptz null,
  add column if not exists origem text not null default 'manual',
  add column if not exists cadastro_ip_hash text null;

alter table public.empresas drop constraint if exists empresas_plano_check;
alter table public.empresas add constraint empresas_plano_check
  check (plano is null or plano in ('teste', 'gratis', 'starter', 'pro', 'enterprise'));
alter table public.empresas drop constraint if exists empresas_origem_check;
alter table public.empresas add constraint empresas_origem_check
  check (origem in ('manual', 'cadastro', 'convite'));

alter table public.usuarios add column if not exists aviso_conta_em timestamptz null;

-- Limites do cadastro (contar_cadastros): por hora no total e por IP.
create index if not exists empresas_cadastro_created_idx on public.empresas (created_at) where origem = 'cadastro';
create index if not exists empresas_cadastro_ip_idx on public.empresas (cadastro_ip_hash, created_at)
  where cadastro_ip_hash is not null;

-- Clientes que já existem: foram cadastrados por uma Administradora.
update public.empresas
   set origem = 'convite'
 where destinataria is not true and "empresaPai_uuid" is not null and origem = 'manual';

-- Clientes novos (código novo ou antigo) nascem com origem 'convite'.
create or replace function public.empresas_origem_cliente()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.destinataria is not true and new."empresaPai_uuid" is not null and new.origem = 'manual' then
    new.origem := 'convite';
  end if;
  return new;
end;
$$;
drop trigger if exists empresas_origem_cliente on public.empresas;
create trigger empresas_origem_cliente
  before insert on public.empresas
  for each row execute function public.empresas_origem_cliente();

-- =============================================================================================
-- Funções
-- =============================================================================================

-- Sessão (012) + o estado da conta da Administradora (a própria ou a do cliente). Null se o usuário não existe.
create or replace function public.sessao_usuario(p_usuario uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'usuario', u.id,
    'empresa', u.empresa_uuid,
    'nome', u.nome,
    'perfil', u.perfil,
    'dono', u.dono,
    'convite_pendente', u.convite_pendente,
    'sessao_versao', u.sessao_versao,
    'destinataria', e.destinataria is true,
    'empresa_pai', e."empresaPai_uuid",
    'conta', jsonb_build_object(
      'estado', case
                  when a.acesso_ate is not null and a.acesso_ate <= now() then 'expirada'
                  when a.plano = 'teste' and a.acesso_ate is not null then 'teste'
                  else 'ativa'
                end,
      'plano', a.plano,
      'acesso_ate', a.acesso_ate,
      'dias_restantes', case
                          when a.plano = 'teste' and a.acesso_ate > now()
                            then ceil(extract(epoch from (a.acesso_ate - now())) / 86400)::integer
                        end,
      'administradora_nome', a.nome
    )
  )
    from usuarios u
    join empresas e on e.uuid = u.empresa_uuid
    left join empresas a
      on a.uuid::text = case when e.destinataria is true then e.uuid::text else e."empresaPai_uuid" end
     and a.destinataria is true
   where u.id = p_usuario;
$$;

-- Cadastro pelo site: a Administradora (plano 'teste', origem 'cadastro', acesso_ate null até a confirmação) e o
-- usuário proprietário pendente (admin, dono, id = uuid da empresa), numa transação, com lock pelo e-mail.
create or replace function public.cadastrar_administradora(
  p_nome_empresa text, p_email_cifrado_empresa text, p_email_cifrado_usuario text, p_email_hash text, p_nome text,
  p_idioma text, p_senha_hash text, p_ip_hash text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uuid uuid;
begin
  if coalesce(p_email_hash, '') = ''
     or p_email_cifrado_empresa not like 'enc:v%'
     or p_email_cifrado_usuario not like 'enc:v%' then
    raise exception 'E-mail sem cifra ou sem índice' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_email_hash));

  if exists (select 1 from empresas where email_hash = p_email_hash)
     or exists (select 1 from usuarios where email_hash = p_email_hash) then
    raise exception 'E-mail em uso' using errcode = 'IS409';
  end if;

  insert into empresas (nome, email, email_hash, destinataria, "empresaPai_uuid", senha, idioma, convite_pendente,
                        plano, acesso_ate, origem, cadastro_ip_hash)
  values (btrim(p_nome_empresa), p_email_cifrado_empresa, p_email_hash, true, null, p_senha_hash, p_idioma, true,
          'teste', null, 'cadastro', nullif(p_ip_hash, ''))
  returning uuid into v_uuid;

  insert into usuarios (id, empresa_uuid, nome, email, email_hash, senha, perfil, dono, convite_pendente, idioma)
  values (v_uuid, v_uuid, nullif(btrim(p_nome), ''), p_email_cifrado_usuario, p_email_hash, p_senha_hash,
          'admin', true, true, p_idioma);

  return jsonb_build_object('uuid', v_uuid);
end;
$$;

-- Cadastros da última hora: no total e deste IP (p_ip_hash null = só o total).
create or replace function public.contar_cadastros(p_ip_hash text)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'total_hora', (select count(*) from empresas
                    where origem = 'cadastro' and created_at >= now() - interval '1 hour'),
    'ip_hora', case when coalesce(p_ip_hash, '') = '' then 0
                    else (select count(*) from empresas
                           where cadastro_ip_hash = p_ip_hash and created_at >= now() - interval '1 hour')
               end
  );
$$;

-- Começa o teste: acesso_ate = agora + p_dias, SÓ se a empresa está em teste e o prazo ainda não começou (idempotente).
-- Devolve o acesso_ate gravado (ou null, se nada mudou).
create or replace function public.iniciar_teste(p_empresa uuid, p_dias integer)
returns timestamptz
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_ate timestamptz;
begin
  if p_dias is null or p_dias < 1 or p_dias > 90 then
    raise exception 'Dias de teste inválidos' using errcode = '22023';
  end if;
  update empresas
     set acesso_ate = now() + make_interval(days => p_dias)
   where uuid = p_empresa and plano = 'teste' and acesso_ate is null
  returning acesso_ate into v_ate;
  return v_ate;
end;
$$;

-- Aceite do convite (012) numa transação: grava a senha e tira o pendente só se o usuário AINDA está pendente com o
-- hash que assinou o link (o nome, se ele ainda não tem); o proprietário também tira o pendente da empresa; e, se for o
-- proprietário de um cadastro ainda sem prazo, começa o teste. ok false = link inválido (nada muda).
create or replace function public.aceitar_convite(
  p_usuario uuid, p_hash_antigo text, p_senha_nova text, p_nome text, p_dias_teste integer
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_usuario usuarios%rowtype;
  v_origem text;
  v_ate timestamptz;
begin
  update usuarios
     set senha = p_senha_nova,
         convite_pendente = false,
         nome = coalesce(nome, nullif(btrim(p_nome), ''))
   where id = p_usuario and convite_pendente = true and senha = p_hash_antigo
  returning * into v_usuario;
  if not found then
    return jsonb_build_object('ok', false, 'iniciou_teste', false, 'acesso_ate', null);
  end if;

  if v_usuario.dono then
    update empresas set convite_pendente = false where uuid = v_usuario.empresa_uuid
    returning origem into v_origem;
    if v_origem = 'cadastro' then
      v_ate := iniciar_teste(v_usuario.empresa_uuid, p_dias_teste);
    end if;
  end if;

  return jsonb_build_object('ok', true, 'iniciou_teste', v_ate is not null, 'acesso_ate', v_ate);
end;
$$;

-- Reativa / estende uma Administradora (manual, pelo script liberar-conta). p_ate null = sem limite.
create or replace function public.liberar_conta(p_empresa uuid, p_plano text, p_ate timestamptz)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_nome text;
begin
  if p_plano is null or p_plano not in ('teste', 'gratis', 'starter', 'pro', 'enterprise') then
    raise exception 'Plano inválido' using errcode = 'IS422';
  end if;
  update empresas
     set plano = p_plano, acesso_ate = p_ate
   where uuid = p_empresa and destinataria is true
  returning nome into v_nome;
  if not found then
    raise exception 'Administradora não encontrada' using errcode = 'IS404';
  end if;
  return jsonb_build_object('uuid', p_empresa, 'nome', v_nome, 'plano', p_plano, 'acesso_ate', p_ate);
end;
$$;

revoke execute on function public.empresas_origem_cliente() from public, anon, authenticated;
revoke execute on function public.sessao_usuario(uuid) from public, anon, authenticated;
revoke execute on function public.cadastrar_administradora(text, text, text, text, text, text, text, text)
  from public, anon, authenticated;
revoke execute on function public.contar_cadastros(text) from public, anon, authenticated;
revoke execute on function public.iniciar_teste(uuid, integer) from public, anon, authenticated;
revoke execute on function public.aceitar_convite(uuid, text, text, text, integer) from public, anon, authenticated;
revoke execute on function public.liberar_conta(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.sessao_usuario(uuid) to service_role;
grant execute on function public.cadastrar_administradora(text, text, text, text, text, text, text, text)
  to service_role;
grant execute on function public.contar_cadastros(text) to service_role;
grant execute on function public.iniciar_teste(uuid, integer) to service_role;
grant execute on function public.aceitar_convite(uuid, text, text, text, integer) to service_role;
grant execute on function public.liberar_conta(uuid, text, timestamptz) to service_role;

notify pgrst, 'reload schema';

commit;

-- =============================================================================================
-- Conferência (rode depois do commit)
-- =============================================================================================

-- 1) As 4 colunas de empresas e a de usuarios.
select table_name, column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'empresas' and column_name in ('plano', 'acesso_ate', 'origem', 'cadastro_ip_hash'))
        or (table_name = 'usuarios' and column_name = 'aviso_conta_em'))
 order by table_name, column_name;

-- 2) CHECKs e o trigger.
select conname, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conrelid = 'public.empresas'::regclass and conname in ('empresas_plano_check', 'empresas_origem_check');
select tgname, tgenabled from pg_trigger where tgrelid = 'public.empresas'::regclass and tgname = 'empresas_origem_cliente';

-- 3) Nenhuma conta existente ganhou prazo (esperado: com_prazo 0); clientes com origem 'convite' (esperado:
--    clientes_manual 0); Administradoras continuam 'manual'.
select count(*) filter (where acesso_ate is not null) as com_prazo,
       count(*) filter (where plano is not null) as com_plano,
       count(*) filter (where destinataria is not true and "empresaPai_uuid" is not null and origem <> 'convite')
         as clientes_manual,
       count(*) filter (where destinataria is true and origem = 'manual') as administradoras_manual
  from public.empresas;

-- 4) Os 2 índices novos.
select indexname, indexdef from pg_indexes
 where schemaname = 'public' and indexname in ('empresas_cadastro_created_idx', 'empresas_cadastro_ip_idx');

-- 5) Funções: security_definer = false, anon_executa = false, service_role_executa = true (menos o trigger).
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('sessao_usuario', 'cadastrar_administradora', 'contar_cadastros', 'iniciar_teste',
                     'aceitar_convite', 'liberar_conta', 'empresas_origem_cliente')
 order by 1;

-- 6) Estado de uma conta qualquer: esperado conta.estado = 'ativa' (troque o id por o de um proprietário).
-- select public.sessao_usuario('<uuid de um usuário>') -> 'conta';

-- =============================================================================================
-- Reversão (só com o código desta fase fora do ar; a fase 1 não lê nada disto). Cadastros feitos pelo site ficam como
-- Administradoras comuns, sem prazo.
--
-- begin;
-- drop function if exists public.liberar_conta(uuid, text, timestamptz);
-- drop function if exists public.aceitar_convite(uuid, text, text, text, integer);
-- drop function if exists public.iniciar_teste(uuid, integer);
-- drop function if exists public.contar_cadastros(text);
-- drop function if exists public.cadastrar_administradora(text, text, text, text, text, text, text, text);
-- drop trigger if exists empresas_origem_cliente on public.empresas;
-- drop function if exists public.empresas_origem_cliente();
-- -- sessao_usuario: rode de novo o create or replace da 012 (sem a chave conta).
-- drop index if exists public.empresas_cadastro_ip_idx;
-- drop index if exists public.empresas_cadastro_created_idx;
-- alter table public.usuarios drop column if exists aviso_conta_em;
-- alter table public.empresas drop constraint if exists empresas_origem_check,
--   drop constraint if exists empresas_plano_check;
-- alter table public.empresas drop column if exists cadastro_ip_hash, drop column if exists origem,
--   drop column if exists acesso_ate, drop column if exists plano;
-- notify pgrst, 'reload schema';
-- commit;
-- =============================================================================================
