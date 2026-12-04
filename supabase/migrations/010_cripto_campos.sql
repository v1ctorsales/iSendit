-- 010: criptografia de campos (AES-256-GCM no servidor) e índices cegos. Detalhes em docs/cripto.md; roteiro em
-- docs/deploy-cripto.md.
--
-- O que muda (só aditivo):
--   - empresas.email_hash text NULL: HMAC do e-mail normalizado (o login e a unicidade do e-mail passam a usá-lo).
--   - objetos.nome_hash text NULL: HMAC de empresa + nome exato (duplicidade e upsert do import).
--   - tasks.mascara_cifrada text NULL: tasks.mascara é smallint e não cabe texto cifrado; o servidor grava aqui e deixa
--     mascara null.
--   - índice empresas_email_hash_idx (NÃO único ainda: fica único no pós-backfill, supabase/sql/pos-backfill-cripto.sql).
--   - índice único PARCIAL objetos_empresa_localidade_nome_hash_key (empresa, localidade, nome_hash) where nome_hash is
--     not null.
--   - tabela cripto_chaves (kid, impressao, criada_em): impressão digital (HMAC) de cada chave, nunca a chave. O servidor
--     se recusa a gravar dados cifrados se a impressão da chave dele não bater com a daqui. RLS ligado, sem policies.
--   - funções novas criar_cliente_cifrado e importar_config_cifrado. As antigas (criar_cliente da 009 e importar_config
--     da 004) CONTINUAM: o código no ar as chama. Saem no pós-backfill.
--
-- Os VALORES não mudam aqui: o código novo cifra o que grava e o backfill (npm run cripto -- backfill) cifra o legado.
-- Nenhuma coluna cifrada é alterada por esta migration.
--
-- Compatível com o código da main no ar: colunas novas nullable (os inserts antigos não as citam), índice parcial que só
-- vale para linhas com hash (o código antigo não grava hash), tabela e funções novas.
--
-- QUANDO RODAR: ANTES do deploy do código da criptografia. Deploy sem a 010 = toda escrita cifrada e o login falham.
--
-- Erros de negócio (traduzidos no servidor):
--   IS404 = Administradora / localidade não encontrada → 404
--   IS409 = e-mail já usado (pelo hash) → 409 email_em_uso

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) Por coluna: quantos valores em texto puro e quantos já cifrados (antes do deploy, tudo em texto puro).
-- select 'tasks' as tabela, c.coluna,
--        count(*) filter (where c.valor is not null and c.valor <> '' and c.valor not like 'enc:v%') as texto_puro,
--        count(*) filter (where c.valor like 'enc:v%') as cifrados
--   from public.tasks t
--   cross join lateral (values
--     ('ip', t.ip), ('mascara', t.mascara::text), ('membros', t.membros), ('fqdn', t.fqdn), ('porta', t.porta),
--     ('interface_origem', t.interface_origem), ('interface_destino', t.interface_destino),
--     ('objeto_origem', t.objeto_origem), ('objeto_destino', t.objeto_destino), ('descricao', t.descricao),
--     ('observacao', t.observacao), ('user', t."user"), ('grupo', t.grupo), ('script', t.script), ('autor', t.autor)
--   ) as c(coluna, valor)
--  group by c.coluna
-- union all
-- select 'objetos', c.coluna,
--        count(*) filter (where c.valor is not null and c.valor <> '' and c.valor not like 'enc:v%'),
--        count(*) filter (where c.valor like 'enc:v%')
--   from public.objetos o cross join lateral (values ('nome', o.nome), ('info', o.info)) as c(coluna, valor)
--  group by c.coluna
-- union all
-- select 'empresas', 'email',
--        count(*) filter (where email is not null and email <> '' and email not like 'enc:v%'),
--        count(*) filter (where email like 'enc:v%')
--   from public.empresas
--  order by 1, 2;
--
-- 2) E-mails repetidos (sem diferenciar maiúsculas nem espaços). Eles vão IMPEDIR o índice único de email_hash do
--    pós-backfill: resolva à mão (apague ou troque um deles) antes do passo 8 do deploy.
-- select lower(trim(e.email)) as email, count(*) as contas,
--        string_agg(coalesce(e.nome, '(sem nome)') || ' ' || e.uuid, '; ' order by e.nome) as empresas
--   from public.empresas e
--  where e.email is not null and e.email not like 'enc:v%'
--  group by lower(trim(e.email))
-- having count(*) > 1
--  order by 1;

-- =============================================================================================
-- Estrutura
-- =============================================================================================
alter table public.empresas add column if not exists email_hash text null;
alter table public.objetos  add column if not exists nome_hash  text null;
alter table public.tasks    add column if not exists mascara_cifrada text null;  -- mascara é smallint: não cabe texto cifrado

create index if not exists empresas_email_hash_idx on public.empresas (email_hash);  -- NÃO único ainda (pós-backfill)

create unique index if not exists objetos_empresa_localidade_nome_hash_key
  on public.objetos (empresa, localidade, nome_hash) where nome_hash is not null;

create table if not exists public.cripto_chaves (
  kid text primary key,
  impressao text not null,
  criada_em timestamptz not null default now()
);
alter table public.cripto_chaves enable row level security;  -- sem policies: só a service role lê e escreve

-- =============================================================================================
-- Funções
-- =============================================================================================

-- Como criar_cliente (009), mas o e-mail chega já cifrado (p_email_cifrado) e com o índice cego (p_email_hash). A trava
-- e a duplicidade são pelo hash. As linhas legadas (texto puro, sem hash) são conferidas pelo servidor antes.
create or replace function public.criar_cliente_cifrado(
  p_pai uuid, p_nome text, p_email_cifrado text, p_email_hash text, p_idioma text, p_senha_hash text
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

  if coalesce(p_email_hash, '') = '' or p_email_cifrado not like 'enc:v%' then
    raise exception 'E-mail sem cifra ou sem índice' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_email_hash));

  if exists (select 1 from empresas where email_hash = p_email_hash) then
    raise exception 'E-mail em uso' using errcode = 'IS409';
  end if;

  insert into empresas (nome, email, email_hash, destinataria, "empresaPai_uuid", senha, idioma, convite_pendente)
  values (p_nome, p_email_cifrado, p_email_hash, false, p_pai::text, p_senha_hash, p_idioma, true)
  returning uuid into v_uuid;

  return jsonb_build_object('uuid', v_uuid, 'nome', p_nome);
end;
$$;

-- Como importar_config (004), com os objetos vindos como { nome, nome_hash, tipo, info } (nome e info já cifrados pelo
-- servidor). Deduplica a entrada por nome_hash (vale o primeiro) e faz o upsert pelo índice parcial: um objeto de tarefa
-- aberta mantido com o mesmo nome_hash de um do config é substituído pelo do config (mesma regra da 004). O servidor dá
-- hash aos objetos legados da localidade antes de chamar (garantirObjetosCifrados).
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
          where t.id = o.tarefa_id and t.status in ('aberto', 'em_andamento')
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
  on conflict (empresa, localidade, nome_hash) where nome_hash is not null do update
     set nome = excluded.nome, tipo = excluded.tipo, info = excluded.info, origem = 'import', tarefa_id = null;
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

revoke execute on function public.criar_cliente_cifrado(uuid, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.importar_config_cifrado(uuid, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.criar_cliente_cifrado(uuid, text, text, text, text, text) to service_role;
grant execute on function public.importar_config_cifrado(uuid, text, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';

-- =============================================================================================
-- Conferência
-- =============================================================================================

-- Colunas novas: as três text, nullable.
select table_name, column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and table_name in ('empresas', 'objetos', 'tasks')
   and column_name in ('email_hash', 'nome_hash', 'mascara_cifrada');

-- Índices: empresas_email_hash_idx (não único) e objetos_empresa_localidade_nome_hash_key (unique ... where nome_hash is not null).
select indexname, indexdef from pg_indexes
 where schemaname = 'public'
   and indexname in ('empresas_email_hash_idx', 'objetos_empresa_localidade_nome_hash_key', 'cripto_chaves_pkey');

-- cripto_chaves: rls_ligado = true e nenhuma linha ainda (o registrar-chaves grava depois).
select c.relrowsecurity as rls_ligado, (select count(*) from public.cripto_chaves) as linhas
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'cripto_chaves';

-- Funções: security_definer = false, anon_executa = false, service_role_executa = true.
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('criar_cliente_cifrado', 'importar_config_cifrado')
 order by 1;

-- =============================================================================================
-- Reversão (só com o código novo fora do ar E sem nenhum dado cifrado; senão, primeiro decifrar-tudo, docs/cripto.md):
-- drop function if exists public.importar_config_cifrado(uuid, text, jsonb, jsonb);
-- drop function if exists public.criar_cliente_cifrado(uuid, text, text, text, text, text);
-- drop table if exists public.cripto_chaves;
-- drop index if exists public.objetos_empresa_localidade_nome_hash_key;
-- drop index if exists public.empresas_email_hash_idx;
-- alter table public.tasks    drop column if exists mascara_cifrada;
-- alter table public.objetos  drop column if exists nome_hash;
-- alter table public.empresas drop column if exists email_hash;
-- notify pgrst, 'reload schema';
-- =============================================================================================
