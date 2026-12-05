-- 012: vários usuários por empresa (fase 1). Roteiro completo em docs/deploy-usuarios.md.
--
-- O que muda (só aditivo):
--   - tabela usuarios: quem ENTRA no sistema. A empresa continua sendo o tenant (empresas, destinataria, "empresaPai_uuid",
--     localidades, tarefas: tudo igual); cada usuário é de uma empresa (FK on delete cascade: excluir o cliente apaga os
--     usuários dele). E-mail único no sistema todo pelo índice cego (unique email_hash; o e-mail nasce cifrado, CHECK
--     'enc:v%'). Perfis admin | analista; um proprietário (dono) por empresa (índice único parcial), sempre admin (CHECK).
--     sessao_versao derruba as sessões abertas quando a senha muda. RLS ligado, sem policies (só a service role).
--   - tarefa_mensagens.autor_usuario / autor_nome e tasks.autor_usuario / autor_nome (nullable, FK on delete set null):
--     quem escreveu / abriu, com o nome GRAVADO na hora (o histórico não muda se a pessoa mudar o nome ou sair).
--   - funções novas: sessao_usuario, criar_usuario, criar_cliente_com_usuario, contar_convites_hora,
--     mudar_status_tarefa_usuario, enviar_mensagem_tarefa_usuario. As da 010/011 (criar_cliente_cifrado,
--     mudar_status_tarefa, enviar_mensagem_tarefa) CONTINUAM: o código no ar as chama. Saem no pós-deploy
--     (supabase/sql/pos-deploy-usuarios.sql). As novas têm OUTRO NOME (e não uma sobrecarga) porque o PostgREST não
--     escolhe entre duas sobrecargas com os mesmos parâmetros nomeados.
--
-- Os DADOS não são copiados aqui: o e-mail de empresas.email está cifrado com o AAD 'isendit:empresas.email' e precisa ser
-- decifrado e cifrado de novo para usuarios.email ('isendit:usuarios.email'). Quem copia é o script
-- (npm run cripto -- migrar-usuarios), que cria um usuário proprietário por empresa com usuarios.id = empresas.uuid.
--
-- Compatível com o código da main no ar: tabela e funções novas e colunas novas nullable. O código antigo não cita nada
-- disto e continua entrando por empresas.email/empresas.senha. empresas.email e empresas.senha FICAM (o código novo grava
-- o e-mail do proprietário em empresas.email e uma senha aleatória inutilizável em empresas.senha nos clientes novos).
--
-- QUANDO RODAR: DEPOIS da 011 e ANTES do script migrar-usuarios e do deploy. Deploy sem a 012 + script = ninguém entra
-- (o login novo procura em usuarios).
--
-- Ordem do deploy (resumo de docs/deploy-usuarios.md):
--   1. Prévia abaixo (sozinha). email_hash faltando: npm run cripto -- backfill --aplicar antes. Repetido: PARE.
--   2. Esta migration inteira e a conferência do fim.
--   3. npm run cripto -- migrar-usuarios (plano) e depois --aplicar.
--   4. Logo em seguida, o deploy.
--   5. npm run cripto -- migrar-usuarios --aplicar de novo (só acrescenta o que faltar: clientes criados na janela).
--   6. Teste manual (todos entram de novo: o token novo tem o usuário).
--   7. supabase/sql/pos-deploy-usuarios.sql.
--
-- Erros de negócio (traduzidos no servidor):
--   IS404 = empresa / Administradora não encontrada; chamado não é desta empresa → 404 nao_encontrada
--   IS409 = e-mail já usado (usuarios.email_hash, ou empresas.email_hash de empresa ainda sem usuário) → 409 email_em_uso
--   IS422 = limite de 50 usuários por empresa (criar_usuario) → 422 limite_usuarios; regra do chamado violada → 400

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) Empresas com e-mail e SEM email_hash: o script de migração recusa e lista. Rode antes
--    npm run cripto -- backfill --aplicar (esperado: 0 linhas).
-- select uuid, nome, case when destinataria is true then 'administradora' else 'cliente' end as papel
--   from public.empresas
--  where coalesce(email, '') <> '' and coalesce(email_hash, '') = ''
--  order by nome;
--
-- 2) email_hash repetido entre empresas: quebraria o unique de usuarios.email_hash. Se aparecer alguma linha, PARE e
--    avise o Victor (resolver à mão antes de seguir).
-- select email_hash, count(*) as contas,
--        string_agg(coalesce(nome, '(sem nome)') || ' ' || uuid, '; ' order by nome) as empresas
--   from public.empresas
--  where coalesce(email_hash, '') <> ''
--  group by email_hash
-- having count(*) > 1;
--
-- 3) Contagens (para conferir o resumo do script depois).
-- select count(*) as empresas,
--        count(*) filter (where destinataria is true) as administradoras,
--        count(*) filter (where destinataria is not true) as clientes,
--        count(*) filter (where convite_pendente) as convites_pendentes
--   from public.empresas;
--
-- 4) Toda FK que aponta para empresas (excluir um cliente apaga a linha; a nova usuarios.empresa_uuid é cascade).
--    Esperado: localidades.filha_uuid (n) e, se a limpeza da 008 ainda não rodou, localidades_filhas.filha_uuid (c).
-- select c.conrelid::regclass as tabela, c.conname, pg_get_constraintdef(c.oid) as definicao, c.confdeltype
--   from pg_constraint c
--  where c.contype = 'f' and c.confrelid = 'public.empresas'::regclass
--  order by 1, 2;

begin;

-- =============================================================================================
-- Estrutura
-- =============================================================================================
-- empresas.uuid tem o UNIQUE empresas_uuid_key (docs/schema-atual.md): serve de alvo da FK.
create table if not exists public.usuarios (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  empresa_uuid uuid not null references public.empresas (uuid) on delete cascade,
  nome text null check (nome is null or char_length(btrim(nome)) between 1 and 100),
  email text not null check (email like 'enc:v%'),        -- nasce cifrado (sem legado)
  email_hash text not null,
  senha text not null,
  perfil text not null default 'analista' check (perfil in ('admin', 'analista')),
  dono boolean not null default false,
  convite_pendente boolean not null default false,
  convite_enviado_em timestamptz null,
  convidado_por uuid null references public.usuarios (id) on delete set null,
  idioma text null check (idioma is null or idioma in ('pt-BR', 'en')),
  email_mensagens boolean not null default true,
  email_tarefas boolean not null default true,
  sessao_versao integer not null default 1,
  ultimo_acesso_em timestamptz null,
  constraint usuarios_dono_admin_check check (not dono or perfil = 'admin')
);
create unique index if not exists usuarios_email_hash_key on public.usuarios (email_hash);
create unique index if not exists usuarios_um_dono_key on public.usuarios (empresa_uuid) where dono;
create index if not exists usuarios_empresa_idx on public.usuarios (empresa_uuid);
create index if not exists usuarios_convite_enviado_idx on public.usuarios (convite_enviado_em)
  where convite_enviado_em is not null;
alter table public.usuarios enable row level security;   -- sem policies: só a service role

alter table public.tarefa_mensagens
  add column if not exists autor_usuario uuid null references public.usuarios (id) on delete set null,
  add column if not exists autor_nome text null;
alter table public.tasks
  add column if not exists autor_usuario uuid null references public.usuarios (id) on delete set null,
  add column if not exists autor_nome text null;

-- =============================================================================================
-- Funções
-- =============================================================================================

-- Sessão: o usuário e a empresa dele numa consulta (o servidor chama a cada requisição autenticada). Null se não existe.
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
    'empresa_pai', e."empresaPai_uuid"
  )
    from usuarios u
    join empresas e on e.uuid = u.empresa_uuid
   where u.id = p_usuario;
$$;

-- Usuário novo (pendente, nunca proprietário) numa empresa. E-mail já cifrado + índice cego. Trava por e-mail e por
-- empresa: duas criações simultâneas do mesmo e-mail, ou que passariam do limite, não passam.
create or replace function public.criar_usuario(
  p_empresa uuid, p_nome text, p_email_cifrado text, p_email_hash text, p_perfil text, p_idioma text,
  p_senha_hash text, p_convidado_por uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from empresas where uuid = p_empresa) then
    raise exception 'Empresa não encontrada' using errcode = 'IS404';
  end if;
  if coalesce(p_email_hash, '') = '' or p_email_cifrado not like 'enc:v%' then
    raise exception 'E-mail sem cifra ou sem índice' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_email_hash));
  perform pg_advisory_xact_lock(hashtext('usuarios:' || p_empresa::text));

  if exists (select 1 from usuarios where email_hash = p_email_hash)
     or exists (
       select 1 from empresas e
        where e.email_hash = p_email_hash
          and not exists (select 1 from usuarios u where u.empresa_uuid = e.uuid)
     ) then
    raise exception 'E-mail em uso' using errcode = 'IS409';
  end if;

  if (select count(*) from usuarios where empresa_uuid = p_empresa) >= 50 then
    raise exception 'Limite de usuários' using errcode = 'IS422';
  end if;

  insert into usuarios (empresa_uuid, nome, email, email_hash, senha, perfil, dono, convite_pendente, idioma, convidado_por)
  values (p_empresa, nullif(btrim(p_nome), ''), p_email_cifrado, p_email_hash, p_senha_hash, p_perfil, false, true,
          p_idioma, p_convidado_por)
  returning id into v_id;

  return jsonb_build_object('id', v_id);
end;
$$;

-- Como criar_cliente_cifrado (010) MAIS o usuário proprietário do cliente (admin, dono, pendente, com o nome do
-- responsável), na mesma transação e com o mesmo lock. O id do proprietário = o uuid da empresa nova (a mesma convenção
-- do script migrar-usuarios). empresas.email recebe o e-mail do proprietário cifrado com o AAD de empresas e
-- empresas.senha uma senha aleatória inutilizável (a coluna é NOT NULL; o código novo não a usa).
create or replace function public.criar_cliente_com_usuario(
  p_pai uuid, p_nome_empresa text, p_email_cifrado_empresa text, p_email_cifrado_usuario text, p_email_hash text,
  p_nome_responsavel text, p_idioma text, p_senha_hash text, p_convidado_por uuid
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uuid uuid;
begin
  if not exists (select 1 from empresas where uuid = p_pai and destinataria is true) then
    raise exception 'Administradora não encontrada' using errcode = 'IS404';
  end if;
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

  insert into empresas (nome, email, email_hash, destinataria, "empresaPai_uuid", senha, idioma, convite_pendente)
  values (p_nome_empresa, p_email_cifrado_empresa, p_email_hash, false, p_pai::text, p_senha_hash, p_idioma, true)
  returning uuid into v_uuid;

  insert into usuarios (id, empresa_uuid, nome, email, email_hash, senha, perfil, dono, convite_pendente, idioma,
                        convidado_por)
  values (v_uuid, v_uuid, nullif(btrim(p_nome_responsavel), ''), p_email_cifrado_usuario, p_email_hash, p_senha_hash,
          'admin', true, true, p_idioma, p_convidado_por);

  return jsonb_build_object('uuid', v_uuid, 'nome', p_nome_empresa, 'usuario', v_uuid);
end;
$$;

-- Convites enviados na última hora por usuários da Administradora e dos clientes dela (o limite de 30/hora).
create or replace function public.contar_convites_hora(p_pai uuid)
returns integer
language sql
stable
security invoker
set search_path = public
as $$
  select count(*)::integer
    from usuarios u
    join empresas e on e.uuid = u.empresa_uuid
   where u.convite_enviado_em >= now() - interval '1 hour'
     and (e.uuid = p_pai or e."empresaPai_uuid" = p_pai::text);
$$;

-- Cópia de mudar_status_tarefa (011) gravando também quem fez (autor_usuario, autor_nome). Nada mais muda.
create or replace function public.mudar_status_tarefa_usuario(
  p_empresa uuid, p_tarefa bigint, p_status text, p_texto text, p_usuario uuid, p_autor_nome text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_empresa text := p_empresa::text;
  v_texto text := nullif(p_texto, '');
  v_tarefa record;
  v_evento tarefa_mensagens%rowtype;
  v_mudou boolean := false;
begin
  if p_status is null or p_status not in ('aberto', 'em_andamento', 'aguardando_cliente', 'concluido', 'cancelado') then
    raise exception 'Status inválido' using errcode = 'IS422';
  end if;

  select id, status, numero into v_tarefa
    from tasks
   where id = p_tarefa and empresa_destino_uuid = v_empresa
   for update;
  if not found then
    raise exception 'Chamado não encontrado' using errcode = 'IS404';
  end if;

  if v_tarefa.status is not distinct from p_status then
    if v_texto is null then
      return jsonb_build_object('mudou', false, 'anterior', v_tarefa.status, 'status', p_status,
                                'numero', v_tarefa.numero, 'evento', null);
    end if;
    insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, texto, autor_usuario, autor_nome)
    values (p_tarefa, 'pai', v_empresa, 'mensagem', v_texto, p_usuario, p_autor_nome)
    returning * into v_evento;
  else
    if p_status = 'aguardando_cliente' and v_texto is null then
      raise exception 'Comentário obrigatório' using errcode = 'IS422';
    end if;
    update tasks set status = p_status where id = p_tarefa;
    v_mudou := true;
    insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, texto, status_anterior, status_novo,
                                  autor_usuario, autor_nome)
    values (p_tarefa, 'pai', v_empresa, 'status', v_texto, v_tarefa.status, p_status, p_usuario, p_autor_nome)
    returning * into v_evento;

    if p_status = 'cancelado' then
      delete from objetos where origem = 'tarefa' and tarefa_id = p_tarefa and empresa = v_empresa;
    end if;
  end if;

  if v_texto is not null then
    update tasks
       set ultima_msg_em = now(), ultima_msg_papel = 'pai', lida_pai_em = now()
     where id = p_tarefa;
  end if;

  return jsonb_build_object(
    'mudou', v_mudou,
    'anterior', v_tarefa.status,
    'status', p_status,
    'numero', v_tarefa.numero,
    'evento', to_jsonb(v_evento) - 'autor_uuid'
  );
end;
$$;

-- Cópia de enviar_mensagem_tarefa (011) gravando quem escreveu, inclusive no evento automático "voltou para Em andamento"
-- (autor = quem respondeu). Nada mais muda.
create or replace function public.enviar_mensagem_tarefa_usuario(
  p_empresa uuid, p_papel text, p_tarefa bigint, p_texto text, p_usuario uuid, p_autor_nome text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tarefa record;
  v_mensagem tarefa_mensagens%rowtype;
  v_status_mudou boolean := false;
  v_status text;
begin
  if p_papel is null or p_papel not in ('pai', 'filha') then
    raise exception 'Papel inválido' using errcode = 'IS422';
  end if;
  if coalesce(p_texto, '') = '' then
    raise exception 'Mensagem vazia' using errcode = 'IS422';
  end if;

  if p_papel = 'pai' then
    select id, status, numero into v_tarefa
      from tasks where id = p_tarefa and empresa_destino_uuid = p_empresa::text for update;
  else
    select id, status, numero into v_tarefa
      from tasks where id = p_tarefa and empresa_origem_uuid = p_empresa for update;
  end if;
  if not found then
    raise exception 'Chamado não encontrado' using errcode = 'IS404';
  end if;
  v_status := v_tarefa.status;

  insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, texto, autor_usuario, autor_nome)
  values (p_tarefa, p_papel, p_empresa::text, 'mensagem', p_texto, p_usuario, p_autor_nome)
  returning * into v_mensagem;

  if p_papel = 'filha' and v_tarefa.status = 'aguardando_cliente' then
    update tasks set status = 'em_andamento' where id = p_tarefa;
    insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, status_anterior, status_novo, automatico,
                                  autor_usuario, autor_nome)
    values (p_tarefa, 'filha', p_empresa::text, 'status', 'aguardando_cliente', 'em_andamento', true,
            p_usuario, p_autor_nome);
    v_status_mudou := true;
    v_status := 'em_andamento';
  end if;

  if p_papel = 'pai' then
    update tasks set ultima_msg_em = now(), ultima_msg_papel = 'pai', lida_pai_em = now() where id = p_tarefa;
  else
    update tasks set ultima_msg_em = now(), ultima_msg_papel = 'filha', lida_filha_em = now() where id = p_tarefa;
  end if;

  return jsonb_build_object(
    'mensagem', to_jsonb(v_mensagem) - 'autor_uuid',
    'status_mudou', v_status_mudou,
    'status', v_status,
    'numero', v_tarefa.numero
  );
end;
$$;

revoke execute on function public.sessao_usuario(uuid) from public, anon, authenticated;
revoke execute on function public.criar_usuario(uuid, text, text, text, text, text, text, uuid)
  from public, anon, authenticated;
revoke execute on function public.criar_cliente_com_usuario(uuid, text, text, text, text, text, text, text, uuid)
  from public, anon, authenticated;
revoke execute on function public.contar_convites_hora(uuid) from public, anon, authenticated;
revoke execute on function public.mudar_status_tarefa_usuario(uuid, bigint, text, text, uuid, text)
  from public, anon, authenticated;
revoke execute on function public.enviar_mensagem_tarefa_usuario(uuid, text, bigint, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.sessao_usuario(uuid) to service_role;
grant execute on function public.criar_usuario(uuid, text, text, text, text, text, text, uuid) to service_role;
grant execute on function public.criar_cliente_com_usuario(uuid, text, text, text, text, text, text, text, uuid)
  to service_role;
grant execute on function public.contar_convites_hora(uuid) to service_role;
grant execute on function public.mudar_status_tarefa_usuario(uuid, bigint, text, text, uuid, text) to service_role;
grant execute on function public.enviar_mensagem_tarefa_usuario(uuid, text, bigint, text, uuid, text) to service_role;

notify pgrst, 'reload schema';

commit;

-- =============================================================================================
-- Conferência (rode depois do commit)
-- =============================================================================================

-- 1) Colunas de usuarios e as 4 colunas novas de tasks / tarefa_mensagens.
select table_name, column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public'
   and (table_name = 'usuarios'
        or (table_name in ('tasks', 'tarefa_mensagens') and column_name in ('autor_usuario', 'autor_nome')))
 order by table_name, ordinal_position;

-- 2) CHECKs e FKs de usuarios (e das colunas novas).
select conrelid::regclass as tabela, conname, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conrelid in ('public.usuarios'::regclass, 'public.tasks'::regclass, 'public.tarefa_mensagens'::regclass)
   and (conrelid = 'public.usuarios'::regclass or conname like '%autor_usuario%')
 order by 1, 2;

-- 3) Os 4 índices (+ a PK).
select indexname, indexdef from pg_indexes
 where schemaname = 'public' and tablename = 'usuarios'
 order by 1;

-- 4) RLS ligado, sem policies.
select c.relrowsecurity as rls_ligado,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = 'usuarios') as policies
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'usuarios';

-- 5) Funções: security_definer = false, anon_executa = false, service_role_executa = true.
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('sessao_usuario', 'criar_usuario', 'criar_cliente_com_usuario', 'contar_convites_hora',
                     'mudar_status_tarefa_usuario', 'enviar_mensagem_tarefa_usuario')
 order by 1;

-- 6) Nenhum usuário ainda (0 até o script migrar-usuarios rodar).
select count(*) as usuarios from public.usuarios;

-- =============================================================================================
-- Reversão (só com o código novo fora do ar). ATENÇÃO: senhas trocadas depois do deploy (reset, troca pela própria
-- pessoa, convites aceitos) ficam só em usuarios e SE PERDEM; essas pessoas usam "Esqueci a senha" no código antigo.
-- Usuários além do proprietário também somem (o código antigo só conhece o login da empresa).
--
-- begin;
-- drop function if exists public.enviar_mensagem_tarefa_usuario(uuid, text, bigint, text, uuid, text);
-- drop function if exists public.mudar_status_tarefa_usuario(uuid, bigint, text, text, uuid, text);
-- drop function if exists public.contar_convites_hora(uuid);
-- drop function if exists public.criar_cliente_com_usuario(uuid, text, text, text, text, text, text, text, uuid);
-- drop function if exists public.criar_usuario(uuid, text, text, text, text, text, text, uuid);
-- drop function if exists public.sessao_usuario(uuid);
-- alter table public.tasks drop column if exists autor_usuario, drop column if exists autor_nome;
-- alter table public.tarefa_mensagens drop column if exists autor_usuario, drop column if exists autor_nome;
-- drop table if exists public.usuarios;
-- notify pgrst, 'reload schema';
-- commit;
-- =============================================================================================
