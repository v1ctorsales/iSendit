-- =====================================================================================
-- Limpeza da tabela N:N da migration 007 (localidades_filhas).
--
-- RODAR SÓ DEPOIS que o código da 008 (uma Filha por localidade) estiver no ar e conferido:
-- a Pai já viu Configurações > Localidades e associou as localidades que ficaram sem Filha.
-- Antes, a prévia da 008 deve ter sido revisada (as localidades "varias_filhas" ficam sem Filha).
--
-- IRREVERSÍVEL: os vínculos antigos (quais Filhas viam cada localidade na 007) se perdem. Se quiser guardar,
-- exporte antes:  select * from public.localidades_filhas;  (CSV no SQL Editor).
--
-- Nada no código usa esta tabela depois da 008. As funções da 007 já foram removidas pela 008.
-- A tabela já não aparece em supabase/sql/pos-deploy-rls.sql.
-- =====================================================================================

drop table if exists public.localidades_filhas;

-- Conferência: não deve voltar nenhuma linha.
select c.relname
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname = 'localidades_filhas';
