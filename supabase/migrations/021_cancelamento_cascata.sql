-- 021: auditoria, fase 2. Cancelamento em cascata. Roteiro em docs/deploy-auditoria.md.
--
-- Até aqui (018), cancelar o chamado de um objeto mandava cada chamado que dependia dele para aguardando_cliente (evento
-- 'cancelada') e o cliente escolhia outro objeto ou pedia de novo (religação). Agora cancelar um chamado cancela junto, na
-- mesma transação, todo chamado que depende dele, direta ou indiretamente (objeto → grupo → regra), e que ainda está
-- aberto, em andamento ou aguardando o cliente. Concluídos e já cancelados não mudam e não propagam (a cadeia para neles).
--
-- O que muda:
--   - função NOVA dependentes_em_cascata(p_tarefa bigint) → table (id, numero, nome, type, status, via): a cadeia de
--     dependentes não concluídos nem cancelados, sem repetição (um chamado que depende de dois da cadeia aparece uma vez).
--     `via` = o chamado da cadeia (ou o próprio p_tarefa) do qual ele depende diretamente; o de menor número se forem
--     vários. `nome` sai como está no banco (tasks.nome não é cifrado; o servidor passa a linha pelo decifrarLinha de
--     qualquer forma). É a mesma lista para o diálogo (tasks.get, `cascata`) e para o cancelamento.
--   - mudar_status_chamado RECRIADA a partir da 018 (mesma assinatura; o retorno ganha `cancelados_em_cascata`, as outras
--     chaves continuam): o bloco "cancelado → aguardando_cliente" sai. No lugar, com p_status = 'cancelado' e o status
--     mudando: trava os chamados da cascata em ordem de id (for update; evita deadlock com outro cancelamento) e, para
--     cada um: status 'cancelado', remove do inventário os objetos criados por ele (origem 'tarefa', da Administradora),
--     UM evento 'dependencia' / 'cancelada_cascata' (automatico, dependencia_tarefa_id = via, autor = quem cancelou, sem
--     texto) e a conversa fica "nova" para o outro lado. Sem responsável nem comentário no chamado cascateado (a regra da
--     015 vale só para o chamado que a pessoa cancelou, e o servidor confere antes de chamar esta função).
--     `afetados` continua no retorno, sempre [] (o código no ar ainda lê a chave).
--   - tarefa_mensagens_evento_check recriada com 'cancelada_cascata' (cancelada, religada e desbloqueada continuam
--     válidos: eventos já gravados e a religação).
--   - criar_chamado e a religação NÃO mudam. Os chamados que JÁ estão em aguardando_cliente por causa de um objeto
--     cancelado antes desta migration não são cancelados aqui (nenhum chamado existente muda); a prévia 2 lista quantos
--     são, para decidir com o cliente. A religação continua valendo para eles.
--
-- ⚠ QUANDO RODAR: depois da 020, LOGO ANTES do deploy da auditoria fase 2. Entre esta migration e o deploy, o código no ar
--   já cancela em cascata (é o banco), mas não manda o e-mail novo de "Chamado #N cancelado" (nem o aviso antigo de
--   aguardando_cliente: `afetados` vem vazio). Quanto menor o intervalo, melhor.
--
-- Erros de negócio (traduzidos no servidor), iguais aos da 018:
--   IS404 = chamado não é desta empresa (pelo papel) ou não existe
--   IS409 = concluir com dependência pendente
--   IS422 = status/papel inválido, comentário faltando, cliente pedindo aguardando_cliente

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) A 020 está aplicada e a função nova ainda não existe. Esperado: uma linha (reservar_numero_chamado).
-- select proname from pg_proc
--  where pronamespace = 'public'::regnamespace and proname in ('reservar_numero_chamado', 'dependentes_em_cascata');
--
-- 2) Chamados em aguardando_cliente por causa de um objeto cancelado (a regra antiga). Esta migration NÃO os cancela:
--    decida com o cliente (cancelar à mão, ou ele pede o objeto de novo e a religação os volta para em andamento).
--    Só contagem e números, por Administradora (uuid). Esperado: nenhuma linha, ou a lista para decidir.
-- select t.empresa_destino_uuid as administradora,
--        count(distinct t.id) as chamados,
--        array_agg(distinct t.numero order by t.numero) as numeros
--   from public.tasks t
--   join public.tarefa_dependencias d on d.tarefa_id = t.id
--   join public.tasks c on c.id = d.depende_de
--  where t.status = 'aguardando_cliente' and c.status = 'cancelado'
--  group by t.empresa_destino_uuid;
--
-- 3) Nenhum evento fora da lista nova (o validate do CHECK passaria). Esperado: nenhuma linha.
-- select distinct evento from public.tarefa_mensagens
--  where evento is not null and evento not in ('cancelada', 'cancelada_cascata', 'religada', 'desbloqueada');

begin;

-- =============================================================================================
-- tarefa_mensagens: evento 'cancelada_cascata'
-- =============================================================================================
alter table public.tarefa_mensagens drop constraint if exists tarefa_mensagens_evento_check;
alter table public.tarefa_mensagens
  add constraint tarefa_mensagens_evento_check
  check (evento is null or (tipo = 'dependencia'
                            and evento in ('cancelada', 'cancelada_cascata', 'religada', 'desbloqueada'))) not valid;
alter table public.tarefa_mensagens validate constraint tarefa_mensagens_evento_check;

-- =============================================================================================
-- dependentes_em_cascata
-- =============================================================================================
-- CTE recursiva: começa nos dependentes diretos de p_tarefa e segue pelos dependentes deles, só por chamados abertos,
-- em andamento ou aguardando o cliente (concluído e cancelado param a cadeia). `union` (não `union all`): sem repetição
-- e sem laço. O status de p_tarefa não importa (no cancelamento ele já é 'cancelado' quando esta função roda).
create or replace function public.dependentes_em_cascata(p_tarefa bigint)
returns table (id bigint, numero integer, nome text, type text, status text, via bigint)
language sql
stable
security invoker
set search_path = public
as $$
  with recursive cadeia (tarefa) as (
    select d.tarefa_id
      from tarefa_dependencias d
      join tasks t on t.id = d.tarefa_id
     where d.depende_de = p_tarefa
       and t.status in ('aberto', 'em_andamento', 'aguardando_cliente')
    union
    select d.tarefa_id
      from cadeia c
      join tarefa_dependencias d on d.depende_de = c.tarefa
      join tasks t on t.id = d.tarefa_id
     where t.status in ('aberto', 'em_andamento', 'aguardando_cliente')
  )
  select t.id,
         t.numero,
         t.nome,
         t.type,
         t.status,
         (select v.id
            from tarefa_dependencias d2
            join tasks v on v.id = d2.depende_de
           where d2.tarefa_id = t.id
             and (v.id = p_tarefa or v.id in (select c2.tarefa from cadeia c2))
           order by v.numero nulls last, v.id
           limit 1) as via
    from tasks t
   where t.id in (select c.tarefa from cadeia c)
     and t.id <> p_tarefa
   order by t.numero nulls last, t.id;
$$;

revoke execute on function public.dependentes_em_cascata(bigint) from public, anon, authenticated;
grant execute on function public.dependentes_em_cascata(bigint) to service_role;

-- =============================================================================================
-- mudar_status_chamado (recriada: a da 018 com a cascata no lugar do aguardando_cliente)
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
  v_afetados jsonb := '[]'::jsonb;  -- 021: sempre vazio (o código da 018 ainda lê a chave)
  v_cascata jsonb := '[]'::jsonb;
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
                                'desbloqueados', v_desbloqueados, 'afetados', v_afetados,
                                'cancelados_em_cascata', v_cascata);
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

    -- 021: cancelado → cancela em cascata quem dependia dele (direta ou indiretamente) e ainda não foi concluído.
    -- Travados em ordem de id (dois cancelamentos simultâneos não se travam um ao outro).
    if p_status = 'cancelado' then
      for v_dep in
        select t.id, t.numero, t.nome, t.type, t.status, t.responsavel_usuario, t.empresa_origem_uuid,
               t.empresa_destino_uuid, c.via, v.numero as via_numero, v.nome as via_nome
          from dependentes_em_cascata(p_tarefa) c
          join tasks t on t.id = c.id
          left join tasks v on v.id = c.via
         order by t.id
         for update of t
      loop
        -- Mudou entre a leitura da cadeia e a trava (outra transação concluiu ou cancelou): fica como está.
        if v_dep.status not in ('aberto', 'em_andamento', 'aguardando_cliente') then
          continue;
        end if;

        update tasks set status = 'cancelado' where id = v_dep.id;

        if v_dep.empresa_destino_uuid is not null then
          delete from objetos
           where origem = 'tarefa' and tarefa_id = v_dep.id and empresa = v_dep.empresa_destino_uuid;
        end if;

        insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, evento, dependencia_tarefa_id, automatico,
                                      autor_usuario, autor_nome)
        values (v_dep.id, p_papel, v_empresa, 'dependencia', 'cancelada_cascata', v_dep.via, true, p_usuario,
                p_autor_nome);

        -- A conversa fica "nova" para o outro lado (o de quem cancelou já viu).
        if p_papel = 'pai' then
          update tasks set ultima_msg_em = now(), ultima_msg_papel = 'pai', lida_pai_em = now() where id = v_dep.id;
        else
          update tasks set ultima_msg_em = now(), ultima_msg_papel = 'filha', lida_filha_em = now() where id = v_dep.id;
        end if;

        v_cascata := v_cascata || jsonb_build_object(
          'id', v_dep.id, 'numero', v_dep.numero, 'nome', v_dep.nome, 'type', v_dep.type,
          'status_anterior', v_dep.status, 'via', v_dep.via, 'via_numero', v_dep.via_numero,
          'via_nome', v_dep.via_nome,
          'responsavel_usuario', v_dep.responsavel_usuario,
          'empresa_origem_uuid', v_dep.empresa_origem_uuid, 'empresa_destino_uuid', v_dep.empresa_destino_uuid);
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
    'afetados', v_afetados,
    'cancelados_em_cascata', v_cascata
  );
end;
$$;

revoke execute on function public.mudar_status_chamado(uuid, text, bigint, text, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.mudar_status_chamado(uuid, text, bigint, text, text, uuid, text) to service_role;

notify pgrst, 'reload schema';

commit;

-- =============================================================================================
-- CONFERÊNCIA (depois do commit; só leitura)
-- =============================================================================================
-- 1) Funções: security invoker, search_path = public, anon/authenticated sem execute, service_role executa.
--    Esperado: 2 linhas, security_definer false, anon/authenticated false, service_role true.
-- select p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosecdef as security_definer, p.proconfig,
--        has_function_privilege('anon', p.oid, 'execute') as anon_executa,
--        has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa,
--        has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
--   from pg_proc p
--  where p.pronamespace = 'public'::regnamespace and p.proname in ('dependentes_em_cascata', 'mudar_status_chamado');
--
-- 2) O CHECK novo, validado. Esperado: uma linha com cancelada_cascata, convalidated = true.
-- select conname, convalidated, pg_get_constraintdef(oid) from pg_constraint
--  where conrelid = 'public.tarefa_mensagens'::regclass and conname = 'tarefa_mensagens_evento_check';
--
-- 3) A cadeia de um chamado de objeto qualquer com dependentes (só números; troque o id). Não muda nada.
-- select id, numero, type, status, via from public.dependentes_em_cascata(<id do chamado>);
--
-- =============================================================================================
-- REVERTER (com o código da auditoria fase 2 fora do ar). Eventos 'cancelada_cascata' já gravados precisam sair antes
-- de voltar o CHECK (ou mantenha o CHECK desta migration, que aceita os antigos). Chamados já cancelados em cascata
-- continuam cancelados.
-- =============================================================================================
-- begin;
-- -- + o create or replace function public.mudar_status_chamado(...) de supabase/migrations/018_dependencias.sql
-- drop function if exists public.dependentes_em_cascata(bigint);
-- -- (opcional) delete from public.tarefa_mensagens where evento = 'cancelada_cascata';
-- -- alter table public.tarefa_mensagens drop constraint if exists tarefa_mensagens_evento_check;
-- -- alter table public.tarefa_mensagens add constraint tarefa_mensagens_evento_check
-- --   check (evento is null or (tipo = 'dependencia' and evento in ('cancelada', 'religada', 'desbloqueada'))) not valid;
-- -- alter table public.tarefa_mensagens validate constraint tarefa_mensagens_evento_check;
-- notify pgrst, 'reload schema';
-- commit;
