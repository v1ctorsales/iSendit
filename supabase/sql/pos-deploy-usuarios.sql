-- =====================================================================================
-- Limpeza depois da 012 (vários usuários por empresa). Passo 7 de docs/deploy-usuarios.md.
--
-- RODAR SÓ DEPOIS que o código novo estiver no ar e testado, e o "migrar-usuarios --aplicar" tiver rodado de novo depois
-- do deploy (passo 5). Remove as funções que só o código antigo chamava:
--   - criar_cliente_cifrado (010): o código novo usa criar_cliente_com_usuario;
--   - mudar_status_tarefa e enviar_mensagem_tarefa (011): o código novo usa as versões _usuario.
--
-- NÃO apaga empresas.senha nem empresas.email_mensagens (ficam para uma limpeza futura; a reversão da 012 precisa delas).
-- Depois disto, voltar ao código antigo exige recriar as três funções (copie-as da 010 e da 011).
-- =====================================================================================

-- 1) Prévia: nada no banco pode depender das funções (views, triggers, outras funções que as citam pelo nome).
--    Esperado: 0 linhas.
select p.proname as quem_cita
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname not in ('criar_cliente_cifrado', 'mudar_status_tarefa', 'enviar_mensagem_tarefa')
   and (p.prosrc ~ '\mcriar_cliente_cifrado\M'
        or p.prosrc ~ '\mmudar_status_tarefa\M'
        or p.prosrc ~ '\menviar_mensagem_tarefa\M');

-- 2) Toda empresa tem exatamente um usuário proprietário. Esperado: sem_dono = 0 e mais_de_um = 0.
--    Se sem_dono > 0: rode npm run cripto -- migrar-usuarios --aplicar de novo antes de continuar.
select
  (select count(*) from public.empresas e
    where not exists (select 1 from public.usuarios u where u.empresa_uuid = e.uuid and u.dono)) as sem_dono,
  (select count(*) from (select empresa_uuid from public.usuarios where dono group by 1 having count(*) > 1) x)
    as mais_de_um;

begin;
drop function if exists public.criar_cliente_cifrado(uuid, text, text, text, text, text);
drop function if exists public.mudar_status_tarefa(uuid, bigint, text, text);
drop function if exists public.enviar_mensagem_tarefa(uuid, text, bigint, text);
notify pgrst, 'reload schema';
commit;

-- Conferência: não deve voltar nenhuma linha.
select p.proname, pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('criar_cliente_cifrado', 'mudar_status_tarefa', 'enviar_mensagem_tarefa');
