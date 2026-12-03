-- 005: idioma salvo por empresa (i18n fase 2). Compatível com o código que está no ar:
--   - empresas.idioma é nullable e sem default: o código antigo não conhece a coluna e continua igual
--     (insert/update/select dele não a citam).
--   - null = "Automático": o front segue o navegador e a região; os e-mails saem em pt-BR (aviso de tarefa)
--     ou no idioma da tela de quem pediu (recuperação de senha).
--   - A coluna é nova, então todas as linhas são null e o CHECK já nasce válido (sem NOT VALID).
-- Rodar ANTES do deploy do código da i18n fase 2: o código novo lê e grava empresas.idioma
-- (login, me, updatePreferencias, e-mails), e sem a coluna essas chamadas dão 500.

alter table public.empresas add column if not exists idioma text;

alter table public.empresas
  add constraint empresas_idioma_check check (idioma is null or idioma in ('pt-BR', 'en'));

-- Conferência: a coluna existe, é nullable e sem default; o CHECK existe; todas as linhas estão null.
select column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public' and table_name = 'empresas' and column_name = 'idioma';

select conname, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conrelid = 'public.empresas'::regclass and conname = 'empresas_idioma_check';

select idioma, count(*) from public.empresas group by idioma;

-- Reversão (só se o código da fase 2 ainda não estiver no ar):
-- alter table public.empresas drop constraint if exists empresas_idioma_check;
-- alter table public.empresas drop column if exists idioma;
