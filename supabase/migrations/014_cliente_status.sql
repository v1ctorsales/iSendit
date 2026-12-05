-- 014: o Admin do cliente muda o status dos chamados que a empresa dele abriu. Roteiro em docs/deploy-cliente-status.md.
--
-- O que muda (só aditivo):
--   - função nova mudar_status_chamado(p_empresa, p_papel, p_tarefa, p_status, p_texto, p_usuario, p_autor_nome): o corpo
--     da mudar_status_tarefa_usuario (012) com o papel de quem muda:
--       'pai'   acha o chamado por empresa_destino_uuid (text) = p_empresa, como hoje;
--       'filha' acha por empresa_origem_uuid (uuid) = p_empresa, recusa 'aguardando_cliente' (IS422: é a Administradora
--               pedindo algo ao cliente) e, ao cancelar, apaga os objetos da tarefa na empresa da ADMINISTRADORA
--               (objetos.empresa = tasks.empresa_destino_uuid), que é onde o inventário fica.
--     autor_papel, ultima_msg_papel e lida_<papel>_em seguem p_papel (comentário = "nova" para o outro lado).
--   - Ver o script (tasks.get) e quem pode chamar (só o Admin do cliente) são regras do servidor: nada no banco.
--
-- Compatível com o código no ar: função NOVA, com outro nome (o código no ar chama a mudar_status_tarefa_usuario, e o
-- PostgREST não escolhe entre sobrecargas). Nada é alterado nem removido. A _usuario sai no
-- supabase/sql/pos-deploy-cliente-status.sql, depois do deploy.
--
-- QUANDO RODAR: ANTES do deploy desta mudança (o código novo chama só a mudar_status_chamado).
--
-- Erros de negócio (traduzidos no servidor, os mesmos da 011/012):
--   IS404 = chamado não é desta empresa (pelo papel) ou não existe
--   IS422 = status inválido, papel inválido, comentário faltando em aguardando_cliente, ou o cliente pedindo
--           aguardando_cliente (o servidor recusa antes, com 422 status_nao_permitido)

begin;

create or replace function public.mudar_status_chamado(
  p_empresa uuid, p_papel text, p_tarefa bigint, p_status text, p_texto text, p_usuario uuid, p_autor_nome text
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
  if p_papel is null or p_papel not in ('pai', 'filha') then
    raise exception 'Papel inválido' using errcode = 'IS422';
  end if;
  if p_status is null or p_status not in ('aberto', 'em_andamento', 'aguardando_cliente', 'concluido', 'cancelado') then
    raise exception 'Status inválido' using errcode = 'IS422';
  end if;

  if p_papel = 'pai' then
    select id, status, numero, empresa_destino_uuid into v_tarefa
      from tasks
     where id = p_tarefa and empresa_destino_uuid = v_empresa
     for update;
  else
    select id, status, numero, empresa_destino_uuid into v_tarefa
      from tasks
     where id = p_tarefa and empresa_origem_uuid = p_empresa
     for update;
  end if;
  if not found then
    raise exception 'Chamado não encontrado' using errcode = 'IS404';
  end if;

  if v_tarefa.status is not distinct from p_status then
    if v_texto is null then
      return jsonb_build_object('mudou', false, 'anterior', v_tarefa.status, 'status', p_status,
                                'numero', v_tarefa.numero, 'evento', null);
    end if;
    insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, texto, autor_usuario, autor_nome)
    values (p_tarefa, p_papel, v_empresa, 'mensagem', v_texto, p_usuario, p_autor_nome)
    returning * into v_evento;
  else
    if p_papel = 'filha' and p_status = 'aguardando_cliente' then
      raise exception 'Status só da Administradora' using errcode = 'IS422';
    end if;
    if p_status = 'aguardando_cliente' and v_texto is null then
      raise exception 'Comentário obrigatório' using errcode = 'IS422';
    end if;
    update tasks set status = p_status where id = p_tarefa;
    v_mudou := true;
    insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, texto, status_anterior, status_novo,
                                  autor_usuario, autor_nome)
    values (p_tarefa, p_papel, v_empresa, 'status', v_texto, v_tarefa.status, p_status, p_usuario, p_autor_nome)
    returning * into v_evento;

    -- Os objetos da tarefa estão no inventário da Administradora (o destino), mesmo quando quem cancela é o cliente.
    if p_status = 'cancelado' and v_tarefa.empresa_destino_uuid is not null then
      delete from objetos
       where origem = 'tarefa' and tarefa_id = p_tarefa and empresa = v_tarefa.empresa_destino_uuid;
    end if;
  end if;

  if v_texto is not null then
    if p_papel = 'pai' then
      update tasks set ultima_msg_em = now(), ultima_msg_papel = 'pai', lida_pai_em = now() where id = p_tarefa;
    else
      update tasks set ultima_msg_em = now(), ultima_msg_papel = 'filha', lida_filha_em = now() where id = p_tarefa;
    end if;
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

revoke execute on function public.mudar_status_chamado(uuid, text, bigint, text, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.mudar_status_chamado(uuid, text, bigint, text, text, uuid, text) to service_role;

notify pgrst, 'reload schema';

commit;

-- =============================================================================================
-- Conferência (rode depois do commit)
-- =============================================================================================

-- Esperado: uma linha, security_definer = false, anon_executa = false, service_role_executa = true.
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'mudar_status_chamado';

-- =============================================================================================
-- Reversão (só com o código desta mudança fora do ar):
--
-- begin;
-- drop function if exists public.mudar_status_chamado(uuid, text, bigint, text, text, uuid, text);
-- notify pgrst, 'reload schema';
-- commit;
