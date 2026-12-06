-- =====================================================================================
-- Pós-backfill da criptografia de campos (migration 010, docs/cripto.md, passo 8 de docs/deploy-cripto.md).
--
-- SÓ DEPOIS de: código da criptografia no ar, `npm run cripto -- backfill --aplicar` e `npm run cripto -- verificar`
-- com 0 valores em texto puro, 0 hashes faltando e 0 falhas, e o teste de restauração com as chaves do backup.
--
-- O que faz:
--   1. CHECK em cada coluna cifrada: só null, '' ou 'enc:v...'. Criados NOT VALID e depois VALIDATE (se algum valor em
--      texto puro sobrou, o VALIDATE falha e nada daquele passo muda: rode o backfill de novo). A partir daqui nenhum
--      código antigo, SQL manual ou script consegue gravar texto puro nessas colunas (nem tasks.mascara).
--   2. empresas.email_hash único (parcial) + check (email null ou com hash); objetos.nome_hash obrigatório.
--   3. Remove o que ficou sem uso com os valores cifrados: a constraint objetos_unq_nome_empresa_localidade (nome cifrado
--      com IV aleatório não colide nunca), as funções importar_config e criar_cliente (o código novo usa as _cifrado)
--      e os índices de e-mail em texto (empresas_email_lower_idx da 009 e empresas_email_idx da 001).
--
-- Depois disso, Administradora nova só pelo `npm run cripto -- criar-administradora` (um INSERT manual com e-mail em
-- texto puro é recusado pelo CHECK).
--
-- Como aplicar: SQL Editor, a PRÉVIA sozinha; tudo zerado, o resto do arquivo.
-- =====================================================================================

-- =============================================================================================
-- PRÉVIA (só leitura). Tudo tem que dar 0.
-- =============================================================================================
-- select 'tasks.ip' as coluna, count(*) as texto_puro from public.tasks where ip is not null and ip <> '' and ip not like 'enc:v%'
-- union all
-- select 'tasks.mascara_cifrada' as coluna, count(*) as texto_puro from public.tasks where mascara_cifrada is not null and mascara_cifrada <> '' and mascara_cifrada not like 'enc:v%'
-- union all
-- select 'tasks.membros' as coluna, count(*) as texto_puro from public.tasks where membros is not null and membros <> '' and membros not like 'enc:v%'
-- union all
-- select 'tasks.fqdn' as coluna, count(*) as texto_puro from public.tasks where fqdn is not null and fqdn <> '' and fqdn not like 'enc:v%'
-- union all
-- select 'tasks.porta' as coluna, count(*) as texto_puro from public.tasks where porta is not null and porta <> '' and porta not like 'enc:v%'
-- union all
-- select 'tasks.interface_origem' as coluna, count(*) as texto_puro from public.tasks where interface_origem is not null and interface_origem <> '' and interface_origem not like 'enc:v%'
-- union all
-- select 'tasks.interface_destino' as coluna, count(*) as texto_puro from public.tasks where interface_destino is not null and interface_destino <> '' and interface_destino not like 'enc:v%'
-- union all
-- select 'tasks.objeto_origem' as coluna, count(*) as texto_puro from public.tasks where objeto_origem is not null and objeto_origem <> '' and objeto_origem not like 'enc:v%'
-- union all
-- select 'tasks.objeto_destino' as coluna, count(*) as texto_puro from public.tasks where objeto_destino is not null and objeto_destino <> '' and objeto_destino not like 'enc:v%'
-- union all
-- select 'tasks.descricao' as coluna, count(*) as texto_puro from public.tasks where descricao is not null and descricao <> '' and descricao not like 'enc:v%'
-- union all
-- select 'tasks.observacao' as coluna, count(*) as texto_puro from public.tasks where observacao is not null and observacao <> '' and observacao not like 'enc:v%'
-- union all
-- select 'tasks.user' as coluna, count(*) as texto_puro from public.tasks where "user" is not null and "user" <> '' and "user" not like 'enc:v%'
-- union all
-- select 'tasks.grupo' as coluna, count(*) as texto_puro from public.tasks where grupo is not null and grupo <> '' and grupo not like 'enc:v%'
-- union all
-- select 'tasks.script' as coluna, count(*) as texto_puro from public.tasks where script is not null and script <> '' and script not like 'enc:v%'
-- union all
-- select 'tasks.autor' as coluna, count(*) as texto_puro from public.tasks where autor is not null and autor <> '' and autor not like 'enc:v%'
-- union all
-- select 'objetos.nome' as coluna, count(*) as texto_puro from public.objetos where nome is not null and nome <> '' and nome not like 'enc:v%'
-- union all
-- select 'objetos.info' as coluna, count(*) as texto_puro from public.objetos where info is not null and info <> '' and info not like 'enc:v%'
-- union all
-- select 'empresas.email' as coluna, count(*) as texto_puro from public.empresas where email is not null and email <> '' and email not like 'enc:v%';
--
-- Hashes faltando (0 e 0):
-- select (select count(*) from public.empresas where email is not null and email <> '' and email_hash is null) as emails_sem_hash,
--        (select count(*) from public.objetos where nome_hash is null) as objetos_sem_hash;
--
-- E-mails repetidos pelo hash (0 linhas; senão o índice único falha):
-- select email_hash, count(*) from public.empresas where email_hash is not null group by 1 having count(*) > 1;
--
-- Objetos de tarefa ainda em tasks.mascara (0):
-- select count(*) from public.tasks where mascara is not null;

-- =============================================================================================
-- 1. CHECKs das colunas cifradas
-- =============================================================================================
alter table public.tasks add constraint tasks_ip_cifrado_check
  check (ip is null or ip = '' or ip like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_mascara_cifrada_cifrado_check
  check (mascara_cifrada is null or mascara_cifrada = '' or mascara_cifrada like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_membros_cifrado_check
  check (membros is null or membros = '' or membros like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_fqdn_cifrado_check
  check (fqdn is null or fqdn = '' or fqdn like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_porta_cifrado_check
  check (porta is null or porta = '' or porta like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_interface_origem_cifrado_check
  check (interface_origem is null or interface_origem = '' or interface_origem like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_interface_destino_cifrado_check
  check (interface_destino is null or interface_destino = '' or interface_destino like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_objeto_origem_cifrado_check
  check (objeto_origem is null or objeto_origem = '' or objeto_origem like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_objeto_destino_cifrado_check
  check (objeto_destino is null or objeto_destino = '' or objeto_destino like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_descricao_cifrado_check
  check (descricao is null or descricao = '' or descricao like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_observacao_cifrado_check
  check (observacao is null or observacao = '' or observacao like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_user_cifrado_check
  check ("user" is null or "user" = '' or "user" like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_grupo_cifrado_check
  check (grupo is null or grupo = '' or grupo like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_script_cifrado_check
  check (script is null or script = '' or script like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_autor_cifrado_check
  check (autor is null or autor = '' or autor like 'enc:v%') not valid;
alter table public.objetos add constraint objetos_nome_cifrado_check
  check (nome is null or nome = '' or nome like 'enc:v%') not valid;
alter table public.objetos add constraint objetos_info_cifrado_check
  check (info is null or info = '' or info like 'enc:v%') not valid;
alter table public.empresas add constraint empresas_email_cifrado_check
  check (email is null or email = '' or email like 'enc:v%') not valid;
alter table public.tasks add constraint tasks_mascara_vazia_check check (mascara is null) not valid;

alter table public.tasks validate constraint tasks_ip_cifrado_check;
alter table public.tasks validate constraint tasks_mascara_cifrada_cifrado_check;
alter table public.tasks validate constraint tasks_membros_cifrado_check;
alter table public.tasks validate constraint tasks_fqdn_cifrado_check;
alter table public.tasks validate constraint tasks_porta_cifrado_check;
alter table public.tasks validate constraint tasks_interface_origem_cifrado_check;
alter table public.tasks validate constraint tasks_interface_destino_cifrado_check;
alter table public.tasks validate constraint tasks_objeto_origem_cifrado_check;
alter table public.tasks validate constraint tasks_objeto_destino_cifrado_check;
alter table public.tasks validate constraint tasks_descricao_cifrado_check;
alter table public.tasks validate constraint tasks_observacao_cifrado_check;
alter table public.tasks validate constraint tasks_user_cifrado_check;
alter table public.tasks validate constraint tasks_grupo_cifrado_check;
alter table public.tasks validate constraint tasks_script_cifrado_check;
alter table public.tasks validate constraint tasks_autor_cifrado_check;
alter table public.objetos validate constraint objetos_nome_cifrado_check;
alter table public.objetos validate constraint objetos_info_cifrado_check;
alter table public.empresas validate constraint empresas_email_cifrado_check;
alter table public.tasks validate constraint tasks_mascara_vazia_check;

-- =============================================================================================
-- 2. Índices cegos obrigatórios
-- =============================================================================================
create unique index if not exists empresas_email_hash_key on public.empresas (email_hash) where email_hash is not null;
drop index if exists public.empresas_email_hash_idx;  -- o único acima cobre as buscas

alter table public.empresas add constraint empresas_email_hash_presente_check
  check (email is null or email = '' or email_hash is not null) not valid;
alter table public.empresas validate constraint empresas_email_hash_presente_check;

alter table public.objetos add constraint objetos_nome_hash_presente_check check (nome_hash is not null) not valid;
alter table public.objetos validate constraint objetos_nome_hash_presente_check;

-- =============================================================================================
-- 3. Limpeza do que ficou sem uso
-- =============================================================================================
alter table public.objetos drop constraint if exists objetos_unq_nome_empresa_localidade;
drop index if exists public.objetos_unq_nome_empresa_localidade;  -- se existir só como índice
drop function if exists public.importar_config(uuid, text, jsonb, jsonb);
drop function if exists public.criar_cliente(uuid, text, text, text, text);
drop index if exists public.empresas_email_lower_idx;
drop index if exists public.empresas_email_idx;

notify pgrst, 'reload schema';

-- =============================================================================================
-- Conferência
-- =============================================================================================
-- Constraints novas, todas validadas (convalidated = true): 21 linhas (24 com a 016 aplicada, que já cria
-- interfaces_membros_cifrado_check, localidades_regras_nomes_cifrado_check e tasks_protocolo_cifrado_check).
select conrelid::regclass as tabela, conname, convalidated
  from pg_constraint
 where conname like '%\_cifrado\_check' escape '\'
    or conname in ('tasks_mascara_vazia_check', 'empresas_email_hash_presente_check', 'objetos_nome_hash_presente_check')
 order by 1, 2;

-- Índices: empresas_email_hash_key e o único de objetos presentes; os antigos ausentes. O único de objetos é o
-- objetos_empresa_localidade_nome_hash_key (010) ou, com a 016 aplicada, objetos_empresa_localidade_espaco_nome_hash_key.
select indexname, indexdef from pg_indexes
 where schemaname = 'public'
   and indexname in ('empresas_email_hash_key', 'empresas_email_hash_idx', 'objetos_empresa_localidade_nome_hash_key',
                     'objetos_empresa_localidade_espaco_nome_hash_key',
                     'objetos_unq_nome_empresa_localidade', 'empresas_email_lower_idx', 'empresas_email_idx');

-- Funções antigas ausentes; as _cifrado presentes.
select p.proname, pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('importar_config', 'criar_cliente', 'importar_config_cifrado', 'criar_cliente_cifrado')
 order by 1;

-- =============================================================================================
-- Reversão (ex.: para rodar o decifrar-tudo; docs/cripto.md). As funções antigas voltam rodando de novo os blocos delas
-- em 004_funcoes.sql (importar_config) e 009_clientes_convite.sql (criar_cliente); o unique antigo:
--   alter table public.objetos add constraint objetos_unq_nome_empresa_localidade unique (nome, empresa, localidade);
--   (só depois do decifrar-tudo: com nomes cifrados ele não garante nada).
--
-- alter table public.tasks drop constraint if exists tasks_ip_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_mascara_cifrada_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_membros_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_fqdn_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_porta_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_interface_origem_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_interface_destino_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_objeto_origem_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_objeto_destino_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_descricao_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_observacao_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_user_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_grupo_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_script_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_autor_cifrado_check;
-- alter table public.objetos drop constraint if exists objetos_nome_cifrado_check;
-- alter table public.objetos drop constraint if exists objetos_info_cifrado_check;
-- alter table public.empresas drop constraint if exists empresas_email_cifrado_check;
-- alter table public.tasks drop constraint if exists tasks_mascara_vazia_check;
-- alter table public.empresas drop constraint if exists empresas_email_hash_presente_check;
-- alter table public.objetos drop constraint if exists objetos_nome_hash_presente_check;
-- create index if not exists empresas_email_hash_idx on public.empresas (email_hash);
-- drop index if exists public.empresas_email_hash_key;
-- create index if not exists empresas_email_idx on public.empresas (email);
-- create index if not exists empresas_email_lower_idx on public.empresas (lower(email));
-- notify pgrst, 'reload schema';
-- =============================================================================================
