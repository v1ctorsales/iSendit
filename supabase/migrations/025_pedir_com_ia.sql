-- 025: Pedir com IA. Roteiro em docs/deploy-ia.md.
--
-- O que muda (compatível com o código no ar):
--   - empresas.ia_ativa boolean not null default false: a Administradora liga por CLIENTE (vale só nas linhas de cliente).
--       ia_ativada_em / ia_ativada_por: quando e quem ligou pela última vez (null = nunca ligado).
--   - tasks.criada_com_ia boolean not null default false: o selo "Criada com IA".
--     tasks.ia_pedido text null, CIFRADO (AAD isendit:tasks.ia_pedido): o que o cliente escreveu, como escreveu.
--   - tabela ia_conversas: a conversa em andamento. conteudo é CIFRADO (AAD isendit:ia_conversas.conteudo) e apagado quando o
--       chamado nasce ou 7 dias depois da última mensagem. Ficam o provedor, o modelo e os números de uso, sem texto.
--   - tabela ia_apelidos: "ERP" = SRV-TOTVS-01, por localidade. termo e alvo CIFRADOS; termo_hash é índice cego. Aponta para o
--       NOME do objeto, não para o id: a importação apaga e recria os objetos.
--   - criar_chamado RECRIADA a partir da 024 (mesma assinatura e retorno): grava criada_com_ia e ia_pedido.
--   - função NOVA limpar_conversas_ia: apaga o texto das conversas paradas há mais de 7 dias.
--
-- QUANDO RODAR: depois da 024 e ANTES de testar no `vercel dev` e do deploy.

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) A 022 e a 024 estão aplicadas. Esperado: true, true.
-- select to_regprocedure('public.registrar_tentativas(jsonb)') is not null as tem_022,
--        pg_get_functiondef('public.criar_chamado(uuid, jsonb, bigint[], jsonb)'::regprocedure) like '%vpn_info%' as tem_024;
--
-- 2) Nada desta migration existe ainda. Esperado: 0 linhas.
-- select table_name, column_name from information_schema.columns
--  where table_schema = 'public'
--    and (table_name in ('ia_conversas', 'ia_apelidos')
--      or (table_name = 'empresas' and column_name like 'ia\_%')
--      or (table_name = 'tasks' and column_name in ('criada_com_ia', 'ia_pedido')));

begin;

-- =============================================================================================
-- empresas: liga e desliga por cliente
-- =============================================================================================
alter table public.empresas add column if not exists ia_ativa boolean not null default false;
alter table public.empresas add column if not exists ia_ativada_em timestamptz null;
alter table public.empresas
  add column if not exists ia_ativada_por uuid null references public.usuarios (id) on delete set null;

-- =============================================================================================
-- tasks: selo e pedido original
-- =============================================================================================
alter table public.tasks add column if not exists criada_com_ia boolean not null default false;
alter table public.tasks add column if not exists ia_pedido text null;
alter table public.tasks drop constraint if exists tasks_ia_pedido_cifrado_check;
alter table public.tasks
  add constraint tasks_ia_pedido_cifrado_check
  check (ia_pedido is null or ia_pedido like 'enc:v%') not valid;
alter table public.tasks validate constraint tasks_ia_pedido_cifrado_check;

-- =============================================================================================
-- ia_conversas
-- =============================================================================================
create table if not exists public.ia_conversas (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  atualizada_em timestamptz not null default now(),
  empresa_uuid uuid not null references public.empresas (uuid) on delete cascade,      -- o cliente
  usuario_id uuid null references public.usuarios (id) on delete set null,
  localidade_id bigint not null references public.localidades (id) on delete cascade,
  conteudo text null check (conteudo is null or conteudo like 'enc:v%'),
  provedor text null,                                                                  -- quem respondeu por último: 'groq', 'gemini', 'anthropic'
  modelo text null,
  mensagens integer not null default 0 check (mensagens >= 0),
  tokens_entrada integer not null default 0 check (tokens_entrada >= 0),
  tokens_saida integer not null default 0 check (tokens_saida >= 0),
  tarefa_id bigint null references public.tasks (id) on delete set null,
  encerrada_em timestamptz null                                                        -- virou chamado
);
create index if not exists ia_conversas_empresa_idx on public.ia_conversas (empresa_uuid, created_at desc);
create index if not exists ia_conversas_usuario_idx on public.ia_conversas (usuario_id);
create index if not exists ia_conversas_localidade_idx on public.ia_conversas (localidade_id);
create index if not exists ia_conversas_tarefa_idx on public.ia_conversas (tarefa_id) where tarefa_id is not null;
create index if not exists ia_conversas_com_texto_idx on public.ia_conversas (atualizada_em) where conteudo is not null;
alter table public.ia_conversas enable row level security;   -- sem policies: só a service role

-- =============================================================================================
-- ia_apelidos
-- =============================================================================================
create table if not exists public.ia_apelidos (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  localidade_id bigint not null references public.localidades (id) on delete cascade,
  tipo text not null check (tipo in ('endereco', 'servico', 'interface', 'usuario', 'grupo_usuario')),
  termo text not null check (termo like 'enc:v%'),
  termo_hash text not null,
  alvo text not null check (alvo like 'enc:v%'),
  criado_por uuid null references public.usuarios (id) on delete set null,
  constraint ia_apelidos_termo_key unique (localidade_id, tipo, termo_hash)
);
create index if not exists ia_apelidos_criado_por_idx on public.ia_apelidos (criado_por);
alter table public.ia_apelidos enable row level security;    -- sem policies: só a service role

revoke all on table public.ia_conversas, public.ia_apelidos from public, anon, authenticated;
grant select, insert, update, delete on table public.ia_conversas, public.ia_apelidos to service_role;

create or replace function public.limpar_conversas_ia()
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_total integer;
begin
  -- Em lotes e sem esperar por linhas em uso: roda no começo de cada conversa nova.
  update ia_conversas set conteudo = null
   where id in (select id from ia_conversas
                 where conteudo is not null and atualizada_em < now() - interval '7 days'
                 order by atualizada_em limit 200 for update skip locked);
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;
revoke execute on function public.limpar_conversas_ia() from public, anon, authenticated;
grant execute on function public.limpar_conversas_ia() to service_role;

-- =============================================================================================
-- criar_chamado (a da 024 + criada_com_ia e ia_pedido)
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
  v_ultimo integer;
begin
  v_linha := jsonb_populate_record(null::tasks, p_tarefa);
  if v_linha.empresa_destino_uuid is distinct from v_empresa or v_linha.empresa_origem_uuid is null
     or coalesce(v_linha.localidade, '') = '' or coalesce(v_linha.type, '') = '' then
    raise exception 'Chamado inválido' using errcode = 'IS422';
  end if;

  -- 020: número reservado pelo servidor (reservar_numero_chamado) antes de gerar o script com o marcador ISendIt#<nº>.
  -- Tem que ser > 0 e já reservado por esta Administradora (<= o contador); repetido cai no índice único
  -- tasks_destino_numero_key (23505). Null (código de antes da 020) = o trigger atribuir_numero_tarefa numera.
  if v_linha.numero is not null then
    select ultimo into v_ultimo from tarefas_numeracao where empresa = v_empresa;
    if v_linha.numero <= 0 or v_ultimo is null or v_linha.numero > v_ultimo then
      raise exception 'Número de chamado não reservado' using errcode = 'IS422';
    end if;
  end if;

  insert into tasks (
    numero, status, autor, autor_usuario, autor_nome, nome, descricao, observacao, type, porta, nat, acao,
    interface_origem, interface_destino, objeto_origem, objeto_destino, "user", grupo, perfis,
    ip, mascara, mascara_cifrada, fqdn, membros, protocolo, log_trafego, habilitada,
    nat_info, vpn_info, criada_com_ia, ia_pedido,
    localidade, empresa_origem, empresa_destino, empresa_origem_uuid, empresa_destino_uuid, script, script_formato
  ) values (
    v_linha.numero, 'aberto', v_linha.autor, v_linha.autor_usuario, v_linha.autor_nome, v_linha.nome, v_linha.descricao,
    v_linha.observacao, v_linha.type, v_linha.porta, v_linha.nat, v_linha.acao,
    v_linha.interface_origem, v_linha.interface_destino, v_linha.objeto_origem, v_linha.objeto_destino, v_linha."user",
    v_linha.grupo, v_linha.perfis,
    v_linha.ip, v_linha.mascara, v_linha.mascara_cifrada, v_linha.fqdn, v_linha.membros, v_linha.protocolo,
    v_linha.log_trafego, v_linha.habilitada, v_linha.nat_info, v_linha.vpn_info,
    -- 025: ausente (código de antes) = false.
    coalesce(v_linha.criada_com_ia, false), v_linha.ia_pedido,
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

  -- 024: chamado de VPN: a interface do túnel (o nome da VPN) entra no inventário já na abertura, como os objetos. Nome
  -- repetido entre dois pedidos simultâneos cai em interfaces_tunel_de_tarefa_key (23505).
  if v_linha.type = 'vpn' then
    insert into interfaces (nome, localidade, empresa, tipo, membros, detalhes, origem, tarefa_id)
    values (v_linha.nome, v_linha.localidade, v_empresa, 'vpn', null, null, 'tarefa', v_id);
  end if;

  -- Religação (só chamados de objeto): o mesmo nome, no mesmo espaço de nomes, pedido de novo depois de cancelado.
  v_tipos := case
    -- 023: o VIP divide o espaço de nomes com os endereços; o IP pool tem o dele.
    when v_linha.type in ('ip', 'fqdn', 'mac', 'addressGroup', 'vip')
      then array['ip', 'fqdn', 'mac', 'addressGroup', 'vip']
    when v_linha.type in ('servico', 'grupoServico') then array['servico', 'grupoServico']
    when v_linha.type = 'ippool' then array['ippool']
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

revoke execute on function public.criar_chamado(uuid, jsonb, bigint[], jsonb)
  from public, anon, authenticated;
grant execute on function public.criar_chamado(uuid, jsonb, bigint[], jsonb) to service_role;

notify pgrst, 'reload schema';

commit;

-- =============================================================================================
-- CONFERÊNCIA (rode depois do commit)
-- =============================================================================================
-- 1) Colunas novas. Esperado: 5 linhas.
select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'empresas' and column_name in ('ia_ativa', 'ia_ativada_em', 'ia_ativada_por'))
     or (table_name = 'tasks' and column_name in ('criada_com_ia', 'ia_pedido')))
 order by 1, 2;

-- 2) Tabelas. Esperado: 2 linhas; rls_ligado = true, policies = 0, anon_le = false.
select c.relname as tabela, c.relrowsecurity as rls_ligado,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies,
       has_table_privilege('anon', c.oid, 'select') as anon_le
  from pg_class c
 where c.relnamespace = 'public'::regnamespace and c.relname in ('ia_conversas', 'ia_apelidos')
 order by 1;

-- 3) Ninguém ligado e nenhum chamado marcado. Esperado: 0, 0.
select (select count(*) from public.empresas where ia_ativa) as clientes_ligados,
       (select count(*) from public.tasks where criada_com_ia) as chamados_com_ia;

-- 4) Funções. Esperado: 2 linhas; security_definer = false, anon e authenticated = false, service_role = true.
select p.proname, p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname in ('criar_chamado', 'limpar_conversas_ia')
 order by 1;

-- =============================================================================================
-- REVERSÃO (só com o código do Pedir com IA fora do ar). Perde o selo, os pedidos originais e os apelidos; os chamados ficam.
-- Para só desligar o recurso, não reverta: tire a IA_PROVEDOR da Vercel e faça um deploy.
--
-- 1) Rode de novo o bloco criar_chamado da 024_vpn.sql. 2) Depois:
-- begin;
-- drop function if exists public.limpar_conversas_ia();
-- drop table if exists public.ia_apelidos, public.ia_conversas;
-- alter table public.tasks drop column if exists ia_pedido, drop column if exists criada_com_ia;
-- alter table public.empresas drop column if exists ia_ativada_por, drop column if exists ia_ativada_em,
--   drop column if exists ia_ativa;
-- notify pgrst, 'reload schema';
-- commit;
