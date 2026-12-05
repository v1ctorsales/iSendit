-- =====================================================================================
-- Limpeza depois da 014 (o Admin do cliente muda o status). Último passo de docs/deploy-cliente-status.md.
--
-- RODAR SÓ DEPOIS que o código novo estiver no ar e testado. Remove a mudar_status_tarefa_usuario (012), que só o código
-- anterior chamava (o novo usa a mudar_status_chamado). Depois disto, voltar ao código anterior exige recriá-la (copie-a
-- da 012).
-- =====================================================================================

-- 1) Prévia: nada no banco pode citar a função pelo nome. Esperado: 0 linhas.
select p.proname as quem_cita
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname <> 'mudar_status_tarefa_usuario'
   and p.prosrc ~ '\mmudar_status_tarefa_usuario\M';

-- 2) A substituta existe. Esperado: 1.
select count(*) as mudar_status_chamado
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'mudar_status_chamado';

begin;
drop function if exists public.mudar_status_tarefa_usuario(uuid, bigint, text, text, uuid, text);
notify pgrst, 'reload schema';
commit;

-- Conferência: não deve voltar nenhuma linha.
select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'mudar_status_tarefa_usuario';
