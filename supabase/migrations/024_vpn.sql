-- 024: VPN IPsec site-to-site (T2). Roteiro em docs/deploy-t2.md.
--
-- O que muda (compatível com o código no ar):
--   - interfaces: tipo ganha 'vpn' (túneis: `set type tunnel` no config, ou pedidos num chamado de VPN).
--       origem text not null default 'import' ('import' | 'tarefa') e tarefa_id bigint null (FK tasks, on delete set null),
--       iguais aos de objetos: 'tarefa' = túnel de um chamado de VPN, "pendente" enquanto ele não for concluído.
--       detalhes text null, CIFRADO (AAD isendit:interfaces.detalhes): só nas zonas SD-WAN, JSON
--         { "<membro>": { "alias": "..." | null, "ip": "200.1.1.2" | null, "tunel": true | false } }
--   - localidades.vpn_nomes text null, CIFRADO (AAD isendit:localidades.vpn_nomes): JSON de array com os nomes de phase1 e
--       phase2. '[]' cifrado = importada pelo código da T2, sem VPN; null = ainda não reimportada desde a T2.
--   - tasks.vpn_info text null, CIFRADO (AAD isendit:tasks.vpn_info): JSON com todos os parâmetros do pedido. A chave
--       pré-compartilhada (PSK) NÃO existe em nenhuma coluna: ela nunca chega ao servidor.
--   - tasks_type_check mais largo: + vpn (NOT VALID, como antes).
--   - função NOVA importar_config_vpn (a importar_config_nat da 023 + detalhes, vpn_nomes e os túneis de chamados abertos
--       mantidos). A importar_config_nat continua: o código no ar a chama.
--   - criar_chamado RECRIADA a partir da 023 (mesma assinatura e retorno): grava vpn_info e, em type = 'vpn', põe o túnel em
--       interfaces. Para os outros tipos, nada muda.
--   - mudar_status_chamado RECRIADA a partir da 021 (mesma assinatura e retorno): cancelar também tira do inventário a
--       interface do túnel (do chamado e dos cancelados em cascata).
--
-- QUANDO RODAR: depois da 023 e ANTES de testar no `vercel dev` e do deploy.
--
-- Erros de negócio: os mesmos das funções originais (IS404, IS409, IS422).

-- =============================================================================================
-- PRÉVIA (só leitura). Rode antes, sozinha (descomente).
-- =============================================================================================
-- 1) A 021 e a 023 estão aplicadas. Esperado: true, true.
-- select pg_get_functiondef('public.criar_chamado(uuid, jsonb, bigint[], jsonb)'::regprocedure) like '%nat_info%' as tem_023,
--        exists (select 1 from pg_proc where proname = 'dependentes_em_cascata') as tem_021;
--
-- 2) Nada desta migration existe ainda. Esperado: 0 linhas.
-- select table_name, column_name from information_schema.columns
--  where table_schema = 'public'
--    and ((table_name = 'interfaces' and column_name in ('origem', 'tarefa_id', 'detalhes'))
--      or (table_name = 'localidades' and column_name = 'vpn_nomes')
--      or (table_name = 'tasks' and column_name = 'vpn_info'));
--
-- 3) Guarde o resultado: a conferência 3 tem que dar o mesmo.
-- select tipo, count(*) from public.interfaces group by 1 order by 1;

begin;

-- =============================================================================================
-- interfaces: túneis de VPN, origem e detalhes das WANs
-- =============================================================================================
alter table public.interfaces drop constraint if exists interfaces_tipo_check;
alter table public.interfaces
  add constraint interfaces_tipo_check check (tipo in ('interface', 'zona', 'sdwan', 'vpn'));

alter table public.interfaces
  add column if not exists origem text not null default 'import';
alter table public.interfaces drop constraint if exists interfaces_origem_check;
alter table public.interfaces
  add constraint interfaces_origem_check check (origem in ('import', 'tarefa'));

alter table public.interfaces
  add column if not exists tarefa_id bigint null references public.tasks (id) on delete set null;
create index if not exists interfaces_tarefa_id_idx on public.interfaces (tarefa_id) where tarefa_id is not null;

alter table public.interfaces
  add column if not exists detalhes text null;
alter table public.interfaces drop constraint if exists interfaces_detalhes_cifrado_check;
alter table public.interfaces
  add constraint interfaces_detalhes_cifrado_check
  check (detalhes is null or detalhes = '' or detalhes like 'enc:v%');

-- Dois pedidos simultâneos de VPN com o mesmo nome: só um entra. Só as linhas de chamado (as importadas podem repetir).
create unique index if not exists interfaces_tunel_de_tarefa_key
  on public.interfaces (empresa, localidade, lower(nome)) where origem = 'tarefa';

-- =============================================================================================
-- localidades: nomes de phase1 e phase2 (cifrados)
-- =============================================================================================
alter table public.localidades
  add column if not exists vpn_nomes text null;
alter table public.localidades drop constraint if exists localidades_vpn_nomes_cifrado_check;
alter table public.localidades
  add constraint localidades_vpn_nomes_cifrado_check
  check (vpn_nomes is null or vpn_nomes = '' or vpn_nomes like 'enc:v%');

-- =============================================================================================
-- tasks: parâmetros da VPN (cifrados) e tipo novo
-- =============================================================================================
alter table public.tasks
  add column if not exists vpn_info text null;
alter table public.tasks drop constraint if exists tasks_vpn_info_cifrado_check;
alter table public.tasks
  add constraint tasks_vpn_info_cifrado_check
  check (vpn_info is null or vpn_info = '' or vpn_info like 'enc:v%') not valid;
alter table public.tasks validate constraint tasks_vpn_info_cifrado_check;

alter table public.tasks drop constraint if exists tasks_type_check;
alter table public.tasks
  add constraint tasks_type_check
  check (type in ('regrafw', 'ip', 'fqdn', 'addressGroup', 'mac', 'servico', 'grupoServico', 'vip', 'ippool', 'vpn')) not valid;

-- =============================================================================================
-- importar_config_vpn (a importar_config_nat da 023 + túneis de chamado, detalhes das WANs e nomes de VPN)
-- =============================================================================================
create or replace function public.importar_config_vpn(
  p_empresa uuid,
  p_localidade text,
  p_interfaces jsonb,
  p_objetos jsonb,
  p_regras_nomes text,
  p_ngfw_modo text,
  p_central_nat boolean,
  p_vpn_nomes text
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
  v_importado_em timestamptz;
begin
  -- Trava a localidade: duas importações da mesma localidade ao mesmo tempo rodam uma depois da outra.
  perform 1 from localidades where empresa = v_empresa and nome = p_localidade for update;
  if not found then
    raise exception 'Localidade não encontrada' using errcode = 'IS404';
  end if;

  -- 024: o túnel pedido num chamado ainda não concluído fica (como os objetos), a não ser que o arquivo já o traga: aí
  -- vale o do firewall.
  delete from interfaces i
   where i.empresa = v_empresa
     and i.localidade = p_localidade
     and not (
       i.origem = 'tarefa'
       and exists (
         select 1 from tasks t
          where t.id = i.tarefa_id and t.status in ('aberto', 'em_andamento', 'aguardando_cliente')
       )
       and not exists (
         select 1 from jsonb_array_elements(coalesce(p_interfaces, '[]'::jsonb)) as x
          where lower(btrim(regexp_replace(x.value ->> 'nome', '\s*\(alias:.*\)$', ''))) = lower(btrim(i.nome))
       )
     );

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

  insert into interfaces (nome, localidade, empresa, tipo, membros, detalhes, origem, tarefa_id)
  select e.nome, p_localidade, v_empresa, e.tipo, e.membros, e.detalhes, 'import', null
    from (
      select distinct on (x.value ->> 'nome')
             x.value ->> 'nome' as nome,
             coalesce(nullif(x.value ->> 'tipo', ''), 'interface') as tipo,
             nullif(x.value ->> 'membros', '') as membros,
             nullif(x.value ->> 'detalhes', '') as detalhes,
             x.ordinality as ordem
        from jsonb_array_elements(coalesce(p_interfaces, '[]'::jsonb)) with ordinality as x
       where coalesce(x.value ->> 'nome', '') <> ''
       order by x.value ->> 'nome', x.ordinality
    ) e
   order by e.ordem;
  get diagnostics v_interfaces = row_count;

  with entrada as (
    select x.value ->> 'nome' as nome,
           x.value ->> 'nome_hash' as nome_hash,
           x.value ->> 'tipo' as tipo,
           x.value ->> 'info' as info,
           coalesce(nullif(x.value ->> 'categoria', ''), 'endereco') as categoria,
           x.ordinality as ordem
      from jsonb_array_elements(coalesce(p_objetos, '[]'::jsonb)) with ordinality as x
     where coalesce(x.value ->> 'nome', '') <> ''
       and coalesce(x.value ->> 'nome_hash', '') <> ''
  ),
  com_espaco as (
    select e.*,
           case
             when e.categoria in ('endereco', 'grupo_endereco', 'vip', 'grupo_vip') then 'endereco'
             when e.categoria in ('servico', 'grupo_servico') then 'servico'
             else e.categoria
           end as espaco
      from entrada e
  ),
  unicos as (
    select distinct on (c.espaco, c.nome_hash) c.*
      from com_espaco c
     order by c.espaco, c.nome_hash, c.ordem
  )
  insert into objetos (nome, nome_hash, tipo, info, categoria, localidade, empresa, origem, tarefa_id)
  select u.nome, u.nome_hash, u.tipo, u.info, u.categoria, p_localidade, v_empresa, 'import', null
    from unicos u
   order by u.ordem
  on conflict (empresa, localidade, espaco, nome_hash) where nome_hash is not null do update
     set nome = excluded.nome, tipo = excluded.tipo, info = excluded.info, categoria = excluded.categoria,
         origem = 'import', tarefa_id = null;
  get diagnostics v_objetos = row_count;

  select count(*) into v_mantidos
    from objetos
   where empresa = v_empresa and localidade = p_localidade and origem = 'tarefa';

  update localidades
     set regras_nomes = nullif(p_regras_nomes, ''),
         importado_em = now(),
         ngfw_modo = coalesce(nullif(p_ngfw_modo, ''), 'profile-based'),
         central_nat = p_central_nat,
         vpn_nomes = nullif(p_vpn_nomes, '')
   where empresa = v_empresa and nome = p_localidade
  returning importado_em into v_importado_em;

  return jsonb_build_object(
    'interfaces', v_interfaces,
    'objetos', v_objetos,
    'objetos_de_tarefa_mantidos', v_mantidos,
    'importado_em', v_importado_em
  );
end;
$$;

revoke execute on function public.importar_config_vpn(uuid, text, jsonb, jsonb, text, text, boolean, text)
  from public, anon, authenticated;
grant execute on function public.importar_config_vpn(uuid, text, jsonb, jsonb, text, text, boolean, text) to service_role;

-- =============================================================================================
-- criar_chamado (a da 023 + vpn_info e a interface do túnel)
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
    nat_info, vpn_info,
    localidade, empresa_origem, empresa_destino, empresa_origem_uuid, empresa_destino_uuid, script, script_formato
  ) values (
    v_linha.numero, 'aberto', v_linha.autor, v_linha.autor_usuario, v_linha.autor_nome, v_linha.nome, v_linha.descricao,
    v_linha.observacao, v_linha.type, v_linha.porta, v_linha.nat, v_linha.acao,
    v_linha.interface_origem, v_linha.interface_destino, v_linha.objeto_origem, v_linha.objeto_destino, v_linha."user",
    v_linha.grupo, v_linha.perfis,
    v_linha.ip, v_linha.mascara, v_linha.mascara_cifrada, v_linha.fqdn, v_linha.membros, v_linha.protocolo,
    v_linha.log_trafego, v_linha.habilitada, v_linha.nat_info, v_linha.vpn_info,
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

-- =============================================================================================
-- mudar_status_chamado (a da 021 + a remoção da interface do túnel no cancelamento)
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
      -- 024: e a interface do túnel, num chamado de VPN.
      delete from interfaces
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
          delete from interfaces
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
-- CONFERÊNCIA (rode depois do commit)
-- =============================================================================================
-- 1) Colunas novas. Esperado: 5 linhas.
select table_name, column_name, data_type, is_nullable from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'interfaces' and column_name in ('origem', 'tarefa_id', 'detalhes'))
     or (table_name = 'localidades' and column_name = 'vpn_nomes')
     or (table_name = 'tasks' and column_name = 'vpn_info'))
 order by 1, 2;

-- 2) CHECKs. Esperado: 6 linhas; convalidated = true, menos tasks_type_check (NOT VALID como antes).
select conname, convalidated, pg_get_constraintdef(oid) as definicao from pg_constraint
 where conname in ('interfaces_tipo_check', 'interfaces_origem_check', 'interfaces_detalhes_cifrado_check',
                   'localidades_vpn_nomes_cifrado_check', 'tasks_vpn_info_cifrado_check', 'tasks_type_check')
 order by 1;

-- 3) Interfaces: o mesmo resultado da prévia 3 (nenhuma 'vpn' ainda) e todas com origem 'import'.
select tipo, origem, count(*) from public.interfaces group by 1, 2 order by 1, 2;

-- 4) Funções. Esperado: 4 linhas; security_definer = false, anon e authenticated = false, service_role = true.
select p.proname, p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_executa,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_executa
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('importar_config_vpn', 'importar_config_nat', 'criar_chamado', 'mudar_status_chamado')
 order by 1;

-- =============================================================================================
-- REVERSÃO (só com o código da T2 fora do ar):
--
-- 1) Se já houver chamado de VPN, fique com a 024: o código antigo funciona com ela.
-- select count(*) from public.tasks where type = 'vpn';
--
-- 2) Sem nenhum, rode de novo o bloco criar_chamado da 023_nat.sql e o mudar_status_chamado da
--    021_cancelamento_cascata.sql e depois:
-- begin;
-- drop function if exists public.importar_config_vpn(uuid, text, jsonb, jsonb, text, text, boolean, text);
-- drop index if exists public.interfaces_tunel_de_tarefa_key;
-- update public.interfaces set tipo = 'interface' where tipo = 'vpn';
-- alter table public.interfaces drop column if exists detalhes, drop column if exists tarefa_id, drop column if exists origem;
-- alter table public.localidades drop column if exists vpn_nomes;
-- alter table public.tasks drop column if exists vpn_info;
-- notify pgrst, 'reload schema';
-- commit;
-- (os CHECKs de tipo mais largos podem ficar.)
