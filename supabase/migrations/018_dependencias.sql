-- 018: T1 fase 2, bloqueio por dependência de objeto pendente. Usa a estrutura da 017 (tarefa_dependencias e os eventos
-- 'dependencia' de tarefa_mensagens). Roteiro em docs/deploy-t1.md.
--
-- O que muda (só aditivo, compatível com o código no ar, o da T0):
--   - função NOVA criar_chamado(p_empresa uuid, p_tarefa jsonb, p_depende_de bigint[], p_objeto jsonb) → jsonb: numa
--     transação, insere o chamado (a linha já cifrada pelo servidor, em jsonb), as dependências (só as que o banco confirma:
--     chamado da mesma Administradora e localidade, ainda aberto, em andamento ou aguardando o cliente), o objeto no
--     inventário (chamado de objeto: `origem = 'tarefa'`, `tarefa_id` = o novo) e a RELIGAÇÃO: num chamado de objeto, as
--     dependências que apontam para um chamado CANCELADO com o mesmo nome (sem diferenciar maiúsculas), do mesmo espaço de
--     nomes e na mesma localidade, de chamados ainda não concluídos nem cancelados, passam a apontar para o chamado novo
--     (evento 'religada'; o dependente em aguardando_cliente volta para em_andamento, com o evento automático).
--     Devolve { id, numero, dependencias: [{ id, numero, nome, type, status }], religadas: [{ id, numero, status_mudou }] }.
--   - mudar_status_chamado RECRIADA (mesma assinatura; o retorno ganha chaves, as antigas não mudam):
--       concluido com dependência não concluída                 → IS409 (409 dependencia_pendente no servidor);
--       concluido                                                → os chamados que dependiam dele e ficaram sem nenhuma
--                                                                   dependência pendente ganham o evento 'desbloqueada'
--                                                                   (retorno: desbloqueados);
--       cancelado (além de apagar o objeto do inventário, como antes) → cada dependente aberto ou em andamento vai para
--                                                                   aguardando_cliente (evento de status automático) e
--                                                                   todo dependente aberto, em andamento ou aguardando
--                                                                   ganha o evento 'cancelada' (retorno: afetados).
--     O código no ar não grava dependências: para ele nada muda (nenhum IS409, listas vazias no retorno).
--
-- Apagar um chamado do qual alguém depende continua barrado pela FK da 017 (on delete restrict, 23503): o servidor
-- traduz para 409 tem_dependentes.
--
-- QUANDO RODAR: ANTES do deploy da T1 fase 2 (o código novo chama criar_chamado). Depois da 017.
--
-- Erros de negócio (traduzidos no servidor):
--   IS404 = chamado não é desta empresa (pelo papel) ou não existe
--   IS409 = concluir com dependência pendente (mudar_status_chamado)
--   IS422 = status/papel inválido, comentário faltando, cliente pedindo aguardando_cliente, ou chamado de outra
--           Administradora em criar_chamado

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) A 017 está aplicada. Esperado: a tabela e as duas colunas.
-- select to_regclass('public.tarefa_dependencias') as tabela;
-- select column_name from information_schema.columns
--  where table_schema = 'public' and table_name = 'tarefa_mensagens' and column_name in ('dependencia_tarefa_id', 'evento');
--
-- 2) criar_chamado ainda não existe; mudar_status_chamado existe (014). Esperado: só mudar_status_chamado.
-- select proname, pg_get_function_identity_arguments(oid) from pg_proc
--  where pronamespace = 'public'::regnamespace and proname in ('criar_chamado', 'mudar_status_chamado');

begin;

-- =============================================================================================
-- criar_chamado
-- =============================================================================================
create or replace function public.criar_chamado(
  p_empresa uuid,
  p_tarefa jsonb,
  p_depende_de bigint[],
  p_objeto jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_empresa text := p_empresa::text;
  v_linha tasks%rowtype;
  v_id bigint;
  v_numero integer;
  v_tipos text[];
  v_dep record;
  v_dependencias jsonb := '[]'::jsonb;
  v_religadas jsonb := '[]'::jsonb;
  v_mudou boolean;
begin
  v_linha := jsonb_populate_record(null::tasks, p_tarefa);
  if v_linha.empresa_destino_uuid is distinct from v_empresa or v_linha.empresa_origem_uuid is null
     or coalesce(v_linha.localidade, '') = '' or coalesce(v_linha.type, '') = '' then
    raise exception 'Chamado inválido' using errcode = 'IS422';
  end if;

  insert into tasks (
    status, autor, autor_usuario, autor_nome, nome, descricao, observacao, type, porta, nat, acao,
    interface_origem, interface_destino, objeto_origem, objeto_destino, "user", grupo, perfis,
    ip, mascara, mascara_cifrada, fqdn, membros, protocolo,
    localidade, empresa_origem, empresa_destino, empresa_origem_uuid, empresa_destino_uuid, script, script_formato
  ) values (
    'aberto', v_linha.autor, v_linha.autor_usuario, v_linha.autor_nome, v_linha.nome, v_linha.descricao,
    v_linha.observacao, v_linha.type, v_linha.porta, v_linha.nat, v_linha.acao,
    v_linha.interface_origem, v_linha.interface_destino, v_linha.objeto_origem, v_linha.objeto_destino, v_linha."user",
    v_linha.grupo, v_linha.perfis,
    v_linha.ip, v_linha.mascara, v_linha.mascara_cifrada, v_linha.fqdn, v_linha.membros, v_linha.protocolo,
    v_linha.localidade, v_linha.empresa_origem, v_linha.empresa_destino, v_linha.empresa_origem_uuid, v_empresa,
    v_linha.script, coalesce(v_linha.script_formato, 'texto')
  )
  returning id, numero into v_id, v_numero;

  -- Dependências: só chamados desta Administradora e localidade ainda não concluídos (o servidor manda os candidatos
  -- do inventário; o banco confere). FOR SHARE: um cancelamento ou conclusão simultâneo espera esta transação.
  if coalesce(array_length(p_depende_de, 1), 0) > 0 then
    perform 1 from tasks
     where id = any(p_depende_de) and empresa_destino_uuid = v_empresa and localidade = v_linha.localidade
     for share;

    insert into tarefa_dependencias (tarefa_id, depende_de)
    select v_id, t.id
      from tasks t
     where t.id = any(p_depende_de)
       and t.id <> v_id
       and t.empresa_destino_uuid = v_empresa
       and t.localidade = v_linha.localidade
       and t.status in ('aberto', 'em_andamento', 'aguardando_cliente')
    on conflict (tarefa_id, depende_de) do nothing;

    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'numero', t.numero, 'nome', t.nome, 'type', t.type,
                                                 'status', t.status) order by t.numero, t.id), '[]'::jsonb)
      into v_dependencias
      from tarefa_dependencias d
      join tasks t on t.id = d.depende_de
     where d.tarefa_id = v_id;
  end if;

  -- Chamado de objeto: entra no inventário da Administradora já na abertura (como antes, agora na mesma transação).
  if p_objeto is not null then
    insert into objetos (nome, nome_hash, tipo, info, categoria, localidade, empresa, origem, tarefa_id)
    values (p_objeto ->> 'nome', p_objeto ->> 'nome_hash', nullif(p_objeto ->> 'tipo', ''), p_objeto ->> 'info',
            coalesce(nullif(p_objeto ->> 'categoria', ''), 'endereco'), v_linha.localidade, v_empresa, 'tarefa', v_id);
  end if;

  -- Religação (só chamados de objeto): o mesmo nome, no mesmo espaço de nomes, pedido de novo depois de cancelado.
  v_tipos := case
    when v_linha.type in ('ip', 'fqdn', 'mac', 'addressGroup') then array['ip', 'fqdn', 'mac', 'addressGroup']
    when v_linha.type in ('servico', 'grupoServico') then array['servico', 'grupoServico']
    else null
  end;
  if v_tipos is not null then
    for v_dep in
      select d.id as dep_id, t.id as tarefa_id, t.numero, t.status
        from tarefa_dependencias d
        join tasks c on c.id = d.depende_de
        join tasks t on t.id = d.tarefa_id
       where c.status = 'cancelado'
         and c.empresa_destino_uuid = v_empresa
         and c.localidade = v_linha.localidade
         and c.type = any(v_tipos)
         and lower(btrim(c.nome)) = lower(btrim(v_linha.nome))
         and t.id <> v_id
         and t.status in ('aberto', 'em_andamento', 'aguardando_cliente')
       order by t.id, d.id
       for update of d, t
    loop
      -- Duas dependências canceladas com o mesmo nome no mesmo chamado: a segunda vira repetida (unique) e sai.
      if exists (select 1 from tarefa_dependencias where tarefa_id = v_dep.tarefa_id and depende_de = v_id) then
        delete from tarefa_dependencias where id = v_dep.dep_id;
        continue;
      end if;
      update tarefa_dependencias set depende_de = v_id where id = v_dep.dep_id;

      insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, evento, dependencia_tarefa_id, automatico,
                                    autor_usuario, autor_nome)
      values (v_dep.tarefa_id, 'filha', v_linha.empresa_origem_uuid::text, 'dependencia', 'religada', v_id, true,
              v_linha.autor_usuario, v_linha.autor_nome);

      v_mudou := v_dep.status = 'aguardando_cliente';
      if v_mudou then
        update tasks set status = 'em_andamento' where id = v_dep.tarefa_id;
        insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, status_anterior, status_novo, automatico,
                                      autor_usuario, autor_nome)
        values (v_dep.tarefa_id, 'filha', v_linha.empresa_origem_uuid::text, 'status', 'aguardando_cliente',
                'em_andamento', true, v_linha.autor_usuario, v_linha.autor_nome);
      end if;
      v_religadas := v_religadas || jsonb_build_object('id', v_dep.tarefa_id, 'numero', v_dep.numero,
                                                       'status_mudou', v_mudou);
    end loop;
  end if;

  return jsonb_build_object('id', v_id, 'numero', v_numero, 'dependencias', v_dependencias,
                            'religadas', v_religadas);
end;
$$;

revoke execute on function public.criar_chamado(uuid, jsonb, bigint[], jsonb) from public, anon, authenticated;
grant execute on function public.criar_chamado(uuid, jsonb, bigint[], jsonb) to service_role;

-- =============================================================================================
-- mudar_status_chamado (recriada: a da 014 + dependências)
-- =============================================================================================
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
  v_dep record;
  v_desbloqueados jsonb := '[]'::jsonb;
  v_afetados jsonb := '[]'::jsonb;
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
                                'numero', v_tarefa.numero, 'evento', null,
                                'desbloqueados', v_desbloqueados, 'afetados', v_afetados);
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
    -- Bloqueado: depende de um chamado (de objeto) ainda não concluído, inclusive cancelado.
    if p_status = 'concluido' and exists (
      select 1 from tarefa_dependencias d join tasks c on c.id = d.depende_de
       where d.tarefa_id = p_tarefa and c.status <> 'concluido'
    ) then
      raise exception 'Dependência pendente' using errcode = 'IS409';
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

    -- Concluído: quem dependia dele e ficou sem nenhuma dependência pendente está desbloqueado.
    if p_status = 'concluido' then
      for v_dep in
        select t.id, t.numero, t.nome, t.responsavel_usuario, t.empresa_destino_uuid
          from tarefa_dependencias d
          join tasks t on t.id = d.tarefa_id
         where d.depende_de = p_tarefa
           and t.status in ('aberto', 'em_andamento', 'aguardando_cliente')
           and not exists (
             select 1 from tarefa_dependencias d2 join tasks c2 on c2.id = d2.depende_de
              where d2.tarefa_id = t.id and c2.status <> 'concluido'
           )
         order by t.id
      loop
        insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, evento, dependencia_tarefa_id, automatico,
                                      autor_usuario, autor_nome)
        values (v_dep.id, p_papel, v_empresa, 'dependencia', 'desbloqueada', p_tarefa, true, p_usuario, p_autor_nome);
        v_desbloqueados := v_desbloqueados || jsonb_build_object(
          'id', v_dep.id, 'numero', v_dep.numero, 'nome', v_dep.nome,
          'responsavel_usuario', v_dep.responsavel_usuario, 'empresa_destino_uuid', v_dep.empresa_destino_uuid);
      end loop;
    end if;

    -- Cancelado: quem dependia dele espera o cliente (outro objeto ou o pedido de novo).
    if p_status = 'cancelado' then
      for v_dep in
        select t.id, t.numero, t.status
          from tarefa_dependencias d
          join tasks t on t.id = d.tarefa_id
         where d.depende_de = p_tarefa
           and t.status in ('aberto', 'em_andamento', 'aguardando_cliente')
         order by t.id
         for update of t
      loop
        if v_dep.status <> 'aguardando_cliente' then
          update tasks set status = 'aguardando_cliente' where id = v_dep.id;
          insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, status_anterior, status_novo,
                                        automatico, autor_usuario, autor_nome)
          values (v_dep.id, p_papel, v_empresa, 'status', v_dep.status, 'aguardando_cliente', true, p_usuario,
                  p_autor_nome);
        end if;
        insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, evento, dependencia_tarefa_id, automatico,
                                      autor_usuario, autor_nome)
        values (v_dep.id, p_papel, v_empresa, 'dependencia', 'cancelada', p_tarefa, true, p_usuario, p_autor_nome);
        -- Pedido da Administradora ao cliente: a conversa fica "nova" para ele.
        if p_papel = 'pai' then
          update tasks set ultima_msg_em = now(), ultima_msg_papel = 'pai', lida_pai_em = now() where id = v_dep.id;
        end if;
        v_afetados := v_afetados || jsonb_build_object('id', v_dep.id, 'numero', v_dep.numero,
                                                       'status_mudou', v_dep.status <> 'aguardando_cliente');
      end loop;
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
    'evento', to_jsonb(v_evento) - 'autor_uuid',
    'desbloqueados', v_desbloqueados,
    'afetados', v_afetados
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

-- 1) Funções: security_definer = false, anon/authenticated sem execute, service_role executa. Esperado: as 2.
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('criar_chamado', 'mudar_status_chamado');

-- 2) Nada mudou nos dados. Esperado: 0 e 0.
select count(*) as dependencias from public.tarefa_dependencias;
select count(*) as eventos_dependencia from public.tarefa_mensagens where tipo = 'dependencia';

-- =============================================================================================
-- Reversão (só com o código da T1 fase 2 fora do ar): drop da criar_chamado e a mudar_status_chamado da 014 de novo
-- (rode o create or replace de supabase/migrations/014_cliente_status.sql).
--
-- begin;
-- drop function if exists public.criar_chamado(uuid, jsonb, bigint[], jsonb);
-- -- + o create or replace function public.mudar_status_chamado(...) da 014
-- notify pgrst, 'reload schema';
-- commit;
