-- 015: responsável pelo chamado. Roteiro em docs/deploy-responsavel.md.
--
-- O que muda (só aditivo):
--   - tasks.responsavel_usuario uuid null → usuarios(id) on delete set null (null = "Sem responsável"; todo chamado nasce
--     assim, inclusive os antigos) e o índice tasks_responsavel_idx (filtro "Meus chamados").
--   - tarefa_mensagens.responsavel_nome text null: o nome do responsável GRAVADO NA HORA do evento (o histórico não muda
--     se a pessoa mudar o nome ou sair). Null num evento 'responsavel' = "removeu o responsável"; '' = definiu um
--     usuário ainda sem nome.
--   - CHECK de tarefa_mensagens.tipo mais largo: 'mensagem' | 'status' | 'responsavel' (o código no ar nunca grava
--     'responsavel'). Os outros CHECKs da tabela (mensagem_check, status_check) só olham 'mensagem' e 'status' e valem
--     como estão; o evento 'responsavel' tem texto null e status null.
--   - função nova definir_responsavel_chamado.
--
-- Quem pode SER responsável: usuário ATIVO (convite aceito) da Administradora do chamado (empresa_destino_uuid), de
-- qualquer perfil; ou usuário ATIVO com perfil 'admin' do cliente que abriu (empresa_origem_uuid). Cada lado escolhe só
-- entre os seus (o servidor passa p_papel da sessão); qualquer lado pode trocar ou tirar o responsável atual.
--
-- Compatível com o código no ar: coluna nullable, CHECK mais largo, função nova. Nada lê as colunas novas antes do
-- deploy.
--
-- QUANDO RODAR: ANTES do deploy desta mudança.
--
-- Erros de negócio (traduzidos no servidor):
--   IS404 = chamado não é da empresa pelo papel, ou não existe
--   IS422 = papel inválido, ou a pessoa não pode ser responsável por este chamado (400 responsavel_invalido)

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente). Esperado: uma constraint de CHECK em tarefa_mensagens.tipo,
-- com o nome tarefa_mensagens_tipo_check (o nome padrão do Postgres para o check inline da 011). Se o nome for outro,
-- troque-o no "drop constraint" abaixo.
-- =============================================================================================
-- select conname, pg_get_constraintdef(oid) as definicao
--   from pg_constraint
--  where conrelid = 'public.tarefa_mensagens'::regclass and contype = 'c'
--  order by conname;
-- select count(*) as tarefas, count(*) filter (where status is not null) as com_status from public.tasks;

begin;

-- =============================================================================================
-- Estrutura
-- =============================================================================================

alter table public.tasks
  add column if not exists responsavel_usuario uuid null;

alter table public.tasks drop constraint if exists tasks_responsavel_usuario_fkey;
alter table public.tasks
  add constraint tasks_responsavel_usuario_fkey
  foreign key (responsavel_usuario) references public.usuarios (id) on delete set null;

create index if not exists tasks_responsavel_idx on public.tasks (responsavel_usuario)
  where responsavel_usuario is not null;

alter table public.tarefa_mensagens
  add column if not exists responsavel_nome text null;

alter table public.tarefa_mensagens drop constraint if exists tarefa_mensagens_tipo_check;
alter table public.tarefa_mensagens
  add constraint tarefa_mensagens_tipo_check check (tipo in ('mensagem', 'status', 'responsavel')) not valid;
alter table public.tarefa_mensagens validate constraint tarefa_mensagens_tipo_check;

-- Nenhum outro CHECK pode continuar restringindo tipo a ('mensagem', 'status') (o nome do inline era outro?): pare aqui.
do $$
begin
  if exists (
    select 1 from pg_constraint
     where conrelid = 'public.tarefa_mensagens'::regclass and contype = 'c'
       and conname <> 'tarefa_mensagens_tipo_check'
       and pg_get_constraintdef(oid) ~ 'tipo = ANY'
       and pg_get_constraintdef(oid) !~ 'responsavel'
  ) then
    raise exception 'Há outro CHECK em tarefa_mensagens.tipo: confira a prévia e remova-o antes';
  end if;
end;
$$;

-- =============================================================================================
-- Função
-- =============================================================================================

create or replace function public.definir_responsavel_chamado(
  p_empresa uuid, p_papel text, p_tarefa bigint, p_responsavel uuid, p_usuario uuid, p_autor_nome text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_empresa text := p_empresa::text;
  v_tarefa record;
  v_alvo record;
  v_resp jsonb := null;
  v_nome text := null;
  v_evento tarefa_mensagens%rowtype;
begin
  if p_papel is null or p_papel not in ('pai', 'filha') then
    raise exception 'Papel inválido' using errcode = 'IS422';
  end if;

  if p_papel = 'pai' then
    select id, responsavel_usuario, empresa_origem_uuid, empresa_destino_uuid into v_tarefa
      from tasks
     where id = p_tarefa and empresa_destino_uuid = v_empresa
     for update;
  else
    select id, responsavel_usuario, empresa_origem_uuid, empresa_destino_uuid into v_tarefa
      from tasks
     where id = p_tarefa and empresa_origem_uuid = p_empresa
     for update;
  end if;
  if not found then
    raise exception 'Chamado não encontrado' using errcode = 'IS404';
  end if;

  if p_responsavel is not null then
    -- Só entre os do lado de quem chama: Administradora = qualquer usuário ativo dela; cliente = Admin ativo dele.
    select id, nome into v_alvo
      from usuarios
     where id = p_responsavel
       and empresa_uuid = p_empresa
       and convite_pendente = false
       and (p_papel = 'pai' or perfil = 'admin');
    if not found then
      raise exception 'Responsável inválido' using errcode = 'IS422';
    end if;
    -- '' = usuário sem nome (null no evento quer dizer "removeu o responsável").
    v_nome := coalesce(v_alvo.nome, '');
    v_resp := jsonb_build_object('id', v_alvo.id, 'nome', v_alvo.nome);
  end if;

  if v_tarefa.responsavel_usuario is not distinct from p_responsavel then
    return jsonb_build_object('mudou', false, 'responsavel', v_resp, 'evento', null);
  end if;

  update tasks set responsavel_usuario = p_responsavel where id = p_tarefa;

  -- Evento sem texto: não mexe em ultima_msg_* (não marca a conversa como nova para ninguém).
  insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, autor_usuario, autor_nome, responsavel_nome)
  values (p_tarefa, p_papel, v_empresa, 'responsavel', p_usuario, p_autor_nome, v_nome)
  returning * into v_evento;

  return jsonb_build_object(
    'mudou', true,
    'responsavel', v_resp,
    'evento', to_jsonb(v_evento) - 'autor_uuid'
  );
end;
$$;

revoke execute on function public.definir_responsavel_chamado(uuid, text, bigint, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.definir_responsavel_chamado(uuid, text, bigint, uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';

commit;

-- =============================================================================================
-- Conferência (rode depois do commit)
-- =============================================================================================

-- 1) As colunas novas. Esperado: tasks.responsavel_usuario (uuid, YES) e tarefa_mensagens.responsavel_nome (text, YES).
select table_name, column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'tasks' and column_name = 'responsavel_usuario')
        or (table_name = 'tarefa_mensagens' and column_name = 'responsavel_nome'));

-- 2) FK, CHECK (convalidated = true) e índice.
select conname, convalidated, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conname in ('tasks_responsavel_usuario_fkey', 'tarefa_mensagens_tipo_check');
select indexname, indexdef from pg_indexes where schemaname = 'public' and indexname = 'tasks_responsavel_idx';

-- 3) Nenhum chamado com responsável ainda. Esperado: 0.
select count(*) as com_responsavel from public.tasks where responsavel_usuario is not null;

-- 4) Função: security_definer = false, anon/authenticated sem execute, service_role executa.
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'definir_responsavel_chamado';

-- =============================================================================================
-- Reversão (só com o código desta mudança fora do ar; apaga os eventos de responsável):
--
-- begin;
-- drop function if exists public.definir_responsavel_chamado(uuid, text, bigint, uuid, uuid, text);
-- delete from public.tarefa_mensagens where tipo = 'responsavel';
-- alter table public.tarefa_mensagens drop constraint if exists tarefa_mensagens_tipo_check;
-- alter table public.tarefa_mensagens
--   add constraint tarefa_mensagens_tipo_check check (tipo in ('mensagem', 'status')) not valid;
-- alter table public.tarefa_mensagens validate constraint tarefa_mensagens_tipo_check;
-- alter table public.tarefa_mensagens drop column if exists responsavel_nome;
-- drop index if exists public.tasks_responsavel_idx;
-- alter table public.tasks drop column if exists responsavel_usuario;
-- notify pgrst, 'reload schema';
-- commit;
