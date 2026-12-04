-- 011: chamados com número por Administradora, status "aguardando_cliente", conversa (linha do tempo cifrada),
-- comentário ao mudar o status e preferência de aviso por e-mail. Roteiro em docs/deploy-chamados.md.
--
-- O que muda (só aditivo):
--   - tasks.numero integer NULL + tabela tarefas_numeracao (contador por Administradora, RLS sem policies) + backfill
--     (row_number por empresa_destino_uuid, na ordem de criação) + trigger before insert que dá o próximo número e
--     trigger before update que impede o número de mudar. Índice único parcial (empresa_destino_uuid, numero).
--   - tasks_status_check passa a aceitar 'aguardando_cliente' (recriado NOT VALID e validado em seguida).
--   - importar_config_cifrado (da 010) recriado igual, mantendo também os objetos de tarefas 'aguardando_cliente'.
--   - tabela tarefa_mensagens (linha do tempo: mensagens e mudanças de status; `texto` cifrado pelo servidor,
--     on delete cascade com o chamado), RLS sem policies.
--   - tasks: ultima_msg_em, ultima_msg_papel, lida_pai_em, lida_filha_em, aviso_pai_em, aviso_filha_em (todas null).
--   - empresas.email_mensagens boolean not null default true.
--   - funções mudar_status_tarefa, enviar_mensagem_tarefa, marcar_conversa_lida, reservar_aviso_tarefa e
--     atribuir_numero_tarefa / manter_numero_tarefa (triggers).
--
-- Compatível com o código no ar (main com a criptografia): ele não cita nenhuma coluna nova; o trigger preenche o número
-- sozinho nos inserts antigos; o CHECK novo é mais largo que o antigo; importar_config_cifrado mantém a assinatura e o
-- retorno; o código no ar ainda muda status com um update direto, que continua valendo (sem evento na linha do tempo).
--
-- QUANDO RODAR: DEPOIS da 010 (esta substitui importar_config_cifrado) e ANTES do deploy deste código. Deploy sem a 011 =
-- a lista de tarefas falha (coluna numero), e a conversa e o status com comentário também.
--
-- Erros de negócio (traduzidos no servidor):
--   IS404 = chamado não é desta empresa ou não existe → 404 nao_encontrada
--   IS422 = regra violada (status, papel ou destino inválido; comentário obrigatório) → 400 validacao
--
-- O SQL Editor roda o arquivo numa transação; o begin/commit explícitos deixam isso claro. O lock da tabela tasks impede
-- que um chamado seja criado entre o backfill dos números e a criação do trigger (só bloqueia escritas, por segundos).

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) Chamados por Administradora (o número de cada uma vai de 1 até o total, na ordem de criação).
-- select empresa_destino_uuid, count(*) as chamados, min(created_at) as primeiro, max(created_at) as ultimo
--   from public.tasks
--  where empresa_destino_uuid is not null
--  group by 1 order by 2 desc;
--
-- 2) Chamados legados sem Administradora (ficam sem número; a tela mostra "—").
-- select count(*) as sem_destino from public.tasks where empresa_destino_uuid is null;
--
-- 3) Status em uso (todos têm que estar na lista nova).
-- select status, count(*) from public.tasks group by 1 order by 1;

begin;

lock table public.tasks in share row exclusive mode;

-- =============================================================================================
-- 0.1 Número do chamado
-- =============================================================================================
alter table public.tasks add column if not exists numero integer;

create table if not exists public.tarefas_numeracao (
  empresa text primary key,                       -- mesmo tipo de tasks.empresa_destino_uuid (text)
  ultimo integer not null check (ultimo >= 0)
);
alter table public.tarefas_numeracao enable row level security;  -- sem policies: só a service role

-- Backfill: 1, 2, 3… por Administradora, na ordem de criação (desempate pelo id).
with numerados as (
  select id, row_number() over (partition by empresa_destino_uuid order by created_at, id) as n
    from public.tasks
   where empresa_destino_uuid is not null
)
update public.tasks t
   set numero = numerados.n
  from numerados
 where t.id = numerados.id
   and t.numero is null;

-- Contador = maior número de cada Administradora.
insert into public.tarefas_numeracao (empresa, ultimo)
select empresa_destino_uuid, max(numero)
  from public.tasks
 where empresa_destino_uuid is not null and numero is not null
 group by empresa_destino_uuid
on conflict (empresa) do update set ultimo = greatest(public.tarefas_numeracao.ultimo, excluded.ultimo);

-- Próximo número no insert. O upsert trava a linha do contador da empresa até o fim da transação: dois chamados criados ao
-- mesmo tempo nunca recebem o mesmo número. Números de chamados apagados não voltam (o contador só sobe).
create or replace function public.atribuir_numero_tarefa()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.numero is null and new.empresa_destino_uuid is not null then
    insert into tarefas_numeracao (empresa, ultimo)
    values (new.empresa_destino_uuid, 1)
    on conflict (empresa) do update set ultimo = tarefas_numeracao.ultimo + 1
    returning ultimo into new.numero;
  end if;
  return new;
end;
$$;

-- O número nunca muda depois de dado. Se empresa_destino_uuid mudar (o código nunca faz isso), o número fica o mesmo.
create or replace function public.manter_numero_tarefa()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.numero := old.numero;
  return new;
end;
$$;

drop trigger if exists tasks_atribuir_numero on public.tasks;
create trigger tasks_atribuir_numero
  before insert on public.tasks
  for each row execute function public.atribuir_numero_tarefa();

drop trigger if exists tasks_manter_numero on public.tasks;
create trigger tasks_manter_numero
  before update of numero, empresa_destino_uuid on public.tasks
  for each row execute function public.manter_numero_tarefa();

create unique index if not exists tasks_destino_numero_key
  on public.tasks (empresa_destino_uuid, numero) where numero is not null;

-- =============================================================================================
-- 0.2 Status "aguardando_cliente"
-- =============================================================================================
alter table public.tasks drop constraint if exists tasks_status_check;
alter table public.tasks
  add constraint tasks_status_check
  check (status in ('aberto', 'em_andamento', 'aguardando_cliente', 'concluido', 'cancelado')) not valid;
alter table public.tasks validate constraint tasks_status_check;

-- Igual à da 010, mudando só a regra que mantém objetos de tarefa: também os de chamados aguardando o cliente.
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
          where t.id = o.tarefa_id and t.status in ('aberto', 'em_andamento', 'aguardando_cliente')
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

-- =============================================================================================
-- 0.3 Linha do tempo do chamado
-- =============================================================================================
create table if not exists public.tarefa_mensagens (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  tarefa_id bigint not null references public.tasks (id) on delete cascade,
  autor_papel text not null check (autor_papel in ('pai', 'filha')),
  autor_uuid text not null,
  tipo text not null check (tipo in ('mensagem', 'status')),
  texto text,                                                -- cifrado pelo servidor (enc:v…)
  status_anterior text check (status_anterior in ('aberto', 'em_andamento', 'aguardando_cliente', 'concluido', 'cancelado')),
  status_novo text check (status_novo in ('aberto', 'em_andamento', 'aguardando_cliente', 'concluido', 'cancelado')),
  automatico boolean not null default false,
  constraint tarefa_mensagens_mensagem_check check (tipo <> 'mensagem' or (texto is not null and status_novo is null)),
  constraint tarefa_mensagens_status_check check (tipo <> 'status' or status_novo is not null),
  -- Nasce cifrada (sem legado): texto puro nunca entra, nem por SQL manual.
  constraint tarefa_mensagens_texto_cifrado_check check (texto is null or texto like 'enc:v%')
);

create index if not exists tarefa_mensagens_tarefa_idx on public.tarefa_mensagens (tarefa_id, id);
create index if not exists tarefa_mensagens_autor_created_idx on public.tarefa_mensagens (autor_uuid, created_at desc);

alter table public.tarefa_mensagens enable row level security;  -- sem policies: só a service role

alter table public.tasks add column if not exists ultima_msg_em timestamptz;
alter table public.tasks add column if not exists ultima_msg_papel text;
alter table public.tasks drop constraint if exists tasks_ultima_msg_papel_check;
alter table public.tasks
  add constraint tasks_ultima_msg_papel_check check (ultima_msg_papel is null or ultima_msg_papel in ('pai', 'filha'));
alter table public.tasks add column if not exists lida_pai_em timestamptz;
alter table public.tasks add column if not exists lida_filha_em timestamptz;
alter table public.tasks add column if not exists aviso_pai_em timestamptz;
alter table public.tasks add column if not exists aviso_filha_em timestamptz;

-- =============================================================================================
-- 0.5 Preferência de e-mail (todo mundo começa recebendo)
-- =============================================================================================
alter table public.empresas add column if not exists email_mensagens boolean not null default true;

-- =============================================================================================
-- 0.4 Funções (cada chamada é uma transação)
-- =============================================================================================

-- Administradora muda o status (com comentário opcional, já cifrado pelo servidor). Mesmo status com texto = comentário
-- (evento 'mensagem'). Cancelar remove os objetos do inventário criados pela tarefa, na mesma transação.
create or replace function public.mudar_status_tarefa(p_empresa uuid, p_tarefa bigint, p_status text, p_texto text)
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
  if p_status is null or p_status not in ('aberto', 'em_andamento', 'aguardando_cliente', 'concluido', 'cancelado') then
    raise exception 'Status inválido' using errcode = 'IS422';
  end if;

  select id, status, numero into v_tarefa
    from tasks
   where id = p_tarefa and empresa_destino_uuid = v_empresa
   for update;
  if not found then
    raise exception 'Chamado não encontrado' using errcode = 'IS404';
  end if;

  if v_tarefa.status is not distinct from p_status then
    if v_texto is null then
      return jsonb_build_object('mudou', false, 'anterior', v_tarefa.status, 'status', p_status,
                                'numero', v_tarefa.numero, 'evento', null);
    end if;
    insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, texto)
    values (p_tarefa, 'pai', v_empresa, 'mensagem', v_texto)
    returning * into v_evento;
  else
    if p_status = 'aguardando_cliente' and v_texto is null then
      raise exception 'Comentário obrigatório' using errcode = 'IS422';
    end if;
    update tasks set status = p_status where id = p_tarefa;
    v_mudou := true;
    insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, texto, status_anterior, status_novo)
    values (p_tarefa, 'pai', v_empresa, 'status', v_texto, v_tarefa.status, p_status)
    returning * into v_evento;

    if p_status = 'cancelado' then
      delete from objetos where origem = 'tarefa' and tarefa_id = p_tarefa and empresa = v_empresa;
    end if;
  end if;

  if v_texto is not null then
    update tasks
       set ultima_msg_em = now(), ultima_msg_papel = 'pai', lida_pai_em = now()
     where id = p_tarefa;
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

-- Mensagem de um lado (texto já cifrado). Cliente respondendo um chamado 'aguardando_cliente' = volta para
-- 'em_andamento' sozinho (evento automático, sem texto).
create or replace function public.enviar_mensagem_tarefa(p_empresa uuid, p_papel text, p_tarefa bigint, p_texto text)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tarefa record;
  v_mensagem tarefa_mensagens%rowtype;
  v_status_mudou boolean := false;
  v_status text;
begin
  if p_papel is null or p_papel not in ('pai', 'filha') then
    raise exception 'Papel inválido' using errcode = 'IS422';
  end if;
  if coalesce(p_texto, '') = '' then
    raise exception 'Mensagem vazia' using errcode = 'IS422';
  end if;

  if p_papel = 'pai' then
    select id, status, numero into v_tarefa
      from tasks where id = p_tarefa and empresa_destino_uuid = p_empresa::text for update;
  else
    select id, status, numero into v_tarefa
      from tasks where id = p_tarefa and empresa_origem_uuid = p_empresa for update;
  end if;
  if not found then
    raise exception 'Chamado não encontrado' using errcode = 'IS404';
  end if;
  v_status := v_tarefa.status;

  insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, texto)
  values (p_tarefa, p_papel, p_empresa::text, 'mensagem', p_texto)
  returning * into v_mensagem;

  if p_papel = 'filha' and v_tarefa.status = 'aguardando_cliente' then
    update tasks set status = 'em_andamento' where id = p_tarefa;
    insert into tarefa_mensagens (tarefa_id, autor_papel, autor_uuid, tipo, status_anterior, status_novo, automatico)
    values (p_tarefa, 'filha', p_empresa::text, 'status', 'aguardando_cliente', 'em_andamento', true);
    v_status_mudou := true;
    v_status := 'em_andamento';
  end if;

  if p_papel = 'pai' then
    update tasks set ultima_msg_em = now(), ultima_msg_papel = 'pai', lida_pai_em = now() where id = p_tarefa;
  else
    update tasks set ultima_msg_em = now(), ultima_msg_papel = 'filha', lida_filha_em = now() where id = p_tarefa;
  end if;

  return jsonb_build_object(
    'mensagem', to_jsonb(v_mensagem) - 'autor_uuid',
    'status_mudou', v_status_mudou,
    'status', v_status,
    'numero', v_tarefa.numero
  );
end;
$$;

-- Quem abriu a conversa por último (para o "mensagem nova" da lista).
create or replace function public.marcar_conversa_lida(p_empresa uuid, p_papel text, p_tarefa bigint)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if p_papel = 'pai' then
    update tasks set lida_pai_em = now() where id = p_tarefa and empresa_destino_uuid = p_empresa::text;
  elsif p_papel = 'filha' then
    update tasks set lida_filha_em = now() where id = p_tarefa and empresa_origem_uuid = p_empresa;
  else
    raise exception 'Papel inválido' using errcode = 'IS422';
  end if;
  if not found then
    raise exception 'Chamado não encontrado' using errcode = 'IS404';
  end if;
end;
$$;

-- Reserva o direito de mandar o aviso por e-mail de conversa a um lado: true = este pedido manda (e grava a hora); false =
-- já houve aviso há menos de p_intervalo. Duas mensagens simultâneas não mandam dois e-mails (o update é atômico).
create or replace function public.reservar_aviso_tarefa(
  p_tarefa bigint, p_destino text, p_intervalo interval, p_forcar boolean
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_ok boolean;
begin
  if p_destino = 'pai' then
    update tasks set aviso_pai_em = now()
     where id = p_tarefa
       and (coalesce(p_forcar, false) or aviso_pai_em is null or aviso_pai_em < now() - p_intervalo)
    returning true into v_ok;
  elsif p_destino = 'filha' then
    update tasks set aviso_filha_em = now()
     where id = p_tarefa
       and (coalesce(p_forcar, false) or aviso_filha_em is null or aviso_filha_em < now() - p_intervalo)
    returning true into v_ok;
  else
    raise exception 'Destino inválido' using errcode = 'IS422';
  end if;
  return coalesce(v_ok, false);
end;
$$;

revoke execute on function public.atribuir_numero_tarefa() from public, anon, authenticated;
revoke execute on function public.manter_numero_tarefa() from public, anon, authenticated;
revoke execute on function public.importar_config_cifrado(uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.mudar_status_tarefa(uuid, bigint, text, text) from public, anon, authenticated;
revoke execute on function public.enviar_mensagem_tarefa(uuid, text, bigint, text) from public, anon, authenticated;
revoke execute on function public.marcar_conversa_lida(uuid, text, bigint) from public, anon, authenticated;
revoke execute on function public.reservar_aviso_tarefa(bigint, text, interval, boolean) from public, anon, authenticated;
grant execute on function public.importar_config_cifrado(uuid, text, jsonb, jsonb) to service_role;
grant execute on function public.mudar_status_tarefa(uuid, bigint, text, text) to service_role;
grant execute on function public.enviar_mensagem_tarefa(uuid, text, bigint, text) to service_role;
grant execute on function public.marcar_conversa_lida(uuid, text, bigint) to service_role;
grant execute on function public.reservar_aviso_tarefa(bigint, text, interval, boolean) to service_role;

notify pgrst, 'reload schema';

commit;

-- =============================================================================================
-- Conferência (rode depois do commit)
-- =============================================================================================

-- 1) Números sem buraco e sem repetição: em cada Administradora, total = distintos = maior número; contador = maior.
select t.empresa_destino_uuid,
       count(*) as chamados,
       count(distinct t.numero) as numeros_distintos,
       max(t.numero) as maior,
       n.ultimo as contador,
       (count(*) = count(distinct t.numero) and count(*) = max(t.numero) and n.ultimo = max(t.numero)) as ok
  from public.tasks t
  left join public.tarefas_numeracao n on n.empresa = t.empresa_destino_uuid
 where t.empresa_destino_uuid is not null
 group by t.empresa_destino_uuid, n.ultimo
 order by ok, 1;

-- 2) CHECK novo validado (convalidated = true) e a definição com aguardando_cliente.
select conname, convalidated, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conname in ('tasks_status_check', 'tasks_ultima_msg_papel_check', 'tarefa_mensagens_texto_cifrado_check');

-- 3) RLS ligado nas tabelas novas.
select c.relname as tabela, c.relrowsecurity as rls_ligado
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname in ('tarefa_mensagens', 'tarefas_numeracao');

-- 4) Funções: security_definer = false, anon_executa = false, service_role_executa = true (menos as de trigger).
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('atribuir_numero_tarefa', 'manter_numero_tarefa', 'importar_config_cifrado', 'mudar_status_tarefa',
                     'enviar_mensagem_tarefa', 'marcar_conversa_lida', 'reservar_aviso_tarefa')
 order by 1;

-- 5) Triggers e índice único.
select tgname from pg_trigger where tgrelid = 'public.tasks'::regclass and tgname like 'tasks_%numero%';
select indexname, indexdef from pg_indexes where schemaname = 'public' and indexname = 'tasks_destino_numero_key';

-- =============================================================================================
-- Reversão (só com o código novo fora do ar). Na ordem: funções, triggers, tabelas, colunas, CHECK antigo e a
-- importar_config_cifrado da 010.
-- ATENÇÃO: se já existir chamado 'aguardando_cliente', mude esses chamados de status ANTES de recriar o CHECK antigo
-- (senão o validate falha):  update public.tasks set status = 'em_andamento' where status = 'aguardando_cliente';
-- As mensagens da conversa são apagadas junto com a tabela (backup antes, se precisar).
--
-- begin;
-- drop function if exists public.reservar_aviso_tarefa(bigint, text, interval, boolean);
-- drop function if exists public.marcar_conversa_lida(uuid, text, bigint);
-- drop function if exists public.enviar_mensagem_tarefa(uuid, text, bigint, text);
-- drop function if exists public.mudar_status_tarefa(uuid, bigint, text, text);
-- drop trigger if exists tasks_manter_numero on public.tasks;
-- drop trigger if exists tasks_atribuir_numero on public.tasks;
-- drop function if exists public.manter_numero_tarefa();
-- drop function if exists public.atribuir_numero_tarefa();
-- drop table if exists public.tarefa_mensagens;
-- drop table if exists public.tarefas_numeracao;
-- drop index if exists public.tasks_destino_numero_key;
-- alter table public.tasks drop constraint if exists tasks_ultima_msg_papel_check;
-- alter table public.tasks drop column if exists aviso_filha_em, drop column if exists aviso_pai_em,
--   drop column if exists lida_filha_em, drop column if exists lida_pai_em,
--   drop column if exists ultima_msg_papel, drop column if exists ultima_msg_em, drop column if exists numero;
-- alter table public.empresas drop column if exists email_mensagens;
-- alter table public.tasks drop constraint if exists tasks_status_check;
-- alter table public.tasks add constraint tasks_status_check
--   check (status in ('aberto', 'em_andamento', 'concluido', 'cancelado')) not valid;
-- alter table public.tasks validate constraint tasks_status_check;
-- -- e recrie public.importar_config_cifrado copiando-a de supabase/migrations/010_cripto_campos.sql (status
-- -- in ('aberto', 'em_andamento')).
-- notify pgrst, 'reload schema';
-- commit;
-- =============================================================================================
