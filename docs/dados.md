# Modelo de dados (Supabase / Postgres)

> **Schema real: `docs/schema-atual.md`** (lido do banco, com o que as migrations da fase 2 mudaram). Este arquivo é o
> modelo inferido do código antigo, mantido como referência; as seções "Matriz CRUD" e "Problemas de integridade" foram
> atualizadas para a API nova.

## Migrations (`supabase/migrations/`)

SQL versionado, aplicado à mão no SQL Editor do Supabase, na ordem. Toda migration precisa ser compatível com o código
que está no ar (só índices, colunas novas nullable ou com default, funções novas, constraints `NOT VALID`), e cada
constraint/índice único vem com a consulta que confere os dados antes.

| # | Arquivo | Conteúdo | Aplicada |
|---|---|---|---|
| 001 | `001_indices.sql` | índices das listas de tarefas, de `(empresa, localidade)` em interfaces/objetos, de `empresas.email` e `"empresaPai_uuid"` | 02/12/2026 |
| 002 | `002_integridade.sql` | `UNIQUE (empresa, nome)` em localidades; `CHECK NOT VALID` em `tasks.status` e `tasks.type` | 02/12/2026 |
| 003 | `003_colunas.sql` | `tasks.script_formato`, `objetos.origem`, `objetos.tarefa_id` (FK `on delete set null`) | 02/12/2026 |
| 004 | `004_funcoes.sql` | `renomear_localidade`, `excluir_localidade`, `importar_config`, `contar_tarefas` | 02/12/2026 |
| 005 | `005_idioma.sql` | `empresas.idioma` | (i18n fase 2) |
| 007 | `007_localidades_filhas.sql` | tabela `localidades_filhas` (N:N localidade ↔ Filha), backfill, funções `listar_localidades`, `filha_acessa_localidade`, `definir_filhas_localidade`, `criar_localidade` (+ `_conferir_filhas`). Substituída pela 008 | aplicada (12/2026) |
| 008 | `008_localidade_uma_filha.sql` | `localidades.filha_uuid` (FK `empresas(uuid) on delete set null`, índice `(empresa, filha_uuid)`), conversão do N:N (um vínculo → essa Filha; Pai com uma Filha só → essa Filha; o resto sem Filha), remove as 5 funções da 007, cria `criar_localidade(uuid, text, uuid)` e `atualizar_localidade(uuid, text, text, uuid)` | **pendente**: rodar pouco antes do deploy (`docs/deploy-localidades-filhas.md`) |
| 009 | `009_clientes_convite.sql` | `empresas.convite_pendente` (default false), `empresas.convite_enviado_em`, índice `lower(email)`, funções `criar_cliente` e `excluir_cliente` | **pendente**: depois da 008, antes do deploy (`docs/deploy-clientes.md`) |
| 010 | `010_cripto_campos.sql` | criptografia de campos: `empresas.email_hash`, `objetos.nome_hash`, `tasks.mascara_cifrada` (text null), índice `empresas_email_hash_idx`, unique parcial `objetos (empresa, localidade, nome_hash) where nome_hash is not null`, tabela `cripto_chaves` (RLS), funções `criar_cliente_cifrado` e `importar_config_cifrado` | **pendente**: antes do deploy da criptografia (`docs/deploy-cripto.md`) |
| 011 | `011_chamados_conversa.sql` | `tasks.numero` (+ `tarefas_numeracao`, triggers, backfill, unique por Administradora), status `aguardando_cliente`, tabela `tarefa_mensagens` (conversa, `texto` cifrado), `tasks.ultima_msg_*`/`lida_*`/`aviso_*`, `empresas.email_mensagens`, funções `mudar_status_tarefa`, `enviar_mensagem_tarefa`, `marcar_conversa_lida`, `reservar_aviso_tarefa`; recria `importar_config_cifrado` | **pendente**: depois da 010, antes do deploy (`docs/deploy-chamados.md`) |
| 012 | `012_usuarios.sql` | vários usuários por empresa: tabela `usuarios` (e-mail cifrado + `email_hash` único, perfil admin/analista, um `dono` por empresa, `sessao_versao`, avisos e idioma pessoais), `autor_usuario`/`autor_nome` em `tasks` e `tarefa_mensagens`, funções `sessao_usuario`, `criar_usuario`, `criar_cliente_com_usuario`, `contar_convites_hora`, `mudar_status_tarefa_usuario`, `enviar_mensagem_tarefa_usuario`. Dados copiados pelo script `migrar-usuarios` | **pendente**: depois da 011, antes do script e do deploy (`docs/deploy-usuarios.md`) |
| 013 | `013_cadastro_teste.sql` | cadastro pelo site e teste do Pro: `empresas.plano`, `acesso_ate` (null = sem limite), `origem` (`manual`/`cadastro`/`convite`, trigger nos clientes), `cadastro_ip_hash`; `usuarios.aviso_conta_em`; `sessao_usuario` com `conta`; funções `cadastrar_administradora`, `contar_cadastros`, `iniciar_teste`, `aceitar_convite`, `liberar_conta` | **pendente**: depois da 012 e do `migrar-usuarios`, antes do deploy (`docs/deploy-usuarios.md`) |
| 014 | `014_cliente_status.sql` | função `mudar_status_chamado` (status por papel: o Admin do cliente muda o status dos chamados da empresa dele; cancelar limpa os objetos na Administradora) | **pendente**: antes do deploy (`docs/deploy-cliente-status.md`) |
| 015 | `015_responsavel.sql` | `tasks.responsavel_usuario` (FK `usuarios` `on delete set null`, índice parcial), `tarefa_mensagens.responsavel_nome`, tipo de evento `responsavel`, função `definir_responsavel_chamado` | **pendente**: antes do deploy (`docs/deploy-responsavel.md`) |
| 016 | `016_t0_inventario.sql` | T0: `objetos.categoria` + `espaco` (gerada) e o índice único por espaço (sai o da 010; `importar_config_cifrado` recriada para ele), `interfaces.tipo` + `membros` (cifrado), `localidades.regras_nomes` (cifrado) + `importado_em`, `tasks.protocolo` (cifrado), `tasks_type_check` com `mac`/`servico`/`grupoServico`, função `importar_config_t0` | aplicada (12/2026), antes do deploy da T0 (`docs/deploy-t0.md`) |
| 017 | `017_t1.sql` | T1: categorias de perfil em `objetos.categoria`, `localidades.ngfw_modo`, `tasks.perfis` (cifrado), função `importar_config_t1`; para a fase 2: tabela `tarefa_dependencias` e os eventos `'dependencia'` em `tarefa_mensagens` (`dependencia_tarefa_id`, `evento`) | aplicada (06/12/2026) |
| 018 | `018_dependencias.sql` | T1 fase 2: função `criar_chamado` (chamado + dependências + objeto + religação numa transação) e `mudar_status_chamado` recriada (409 ao concluir bloqueado, desbloqueio, cancelamento dos dependentes) | **pendente**: antes do deploy da fase 2 (`docs/deploy-t1.md`) |
| 019 | `019_regra_log_status.sql` | log e status da regra: `tasks.log_trafego` (`all`/`utm`, CHECK) e `tasks.habilitada` (boolean), `criar_chamado` recriada com as duas no insert | **pendente**: depois da 018, antes do deploy (`docs/deploy-regra-log-status.md`) |
| 020 | `020_marcador_auditoria.sql` | auditoria, fase 1: função `reservar_numero_chamado` (o número antes do script, para o marcador `ISendIt#<nº>`) e `criar_chamado` recriada gravando o `numero` reservado (null = o trigger numera) | **pendente**: depois da 019, antes do deploy (`docs/deploy-auditoria.md`) |
| 021 | `021_cancelamento_cascata.sql` | auditoria, fase 2: função `dependentes_em_cascata` (CTE recursiva), `mudar_status_chamado` recriada (cancelar cancela em cascata os dependentes não concluídos, evento `cancelada_cascata`; retorno `cancelados_em_cascata`), CHECK de `tarefa_mensagens.evento` com `cancelada_cascata` | **pendente**: logo antes do deploy da auditoria (`docs/deploy-auditoria.md`) |
| 022 | `022_seguranca.sql` | segurança: `tentativas_acesso`, `eventos_seguranca`, `usuario_mfa_codigos`, `usuarios.mfa_*` e 6 funções (limite de tentativas, atividade recente, duas etapas) | aplicada (27/12/2026), antes do deploy (`docs/deploy-seguranca.md`) |
| 023 | `023_nat.sql` | NAT: categorias `vip`, `grupo_vip` e `ippool` em `objetos` (`espaco` recriada), `localidades.central_nat`, `tasks.nat_info` (cifrado), tipos `vip`/`ippool`, função `importar_config_nat`, `criar_chamado` recriada | **pendente**: antes do teste e do deploy (`docs/deploy-nat.md`) |
| 024 | `024_vpn.sql` | VPN (T2): `interfaces` com `vpn`, `origem`, `tarefa_id` e `detalhes` (cifrado), `localidades.vpn_nomes` e `tasks.vpn_info` (cifrados), tipo `vpn`, função `importar_config_vpn`, `criar_chamado` e `mudar_status_chamado` recriadas | **pendente**: depois da 023, antes do teste e do deploy (`docs/deploy-t2.md`) |
| 025 | `025_pedir_com_ia.sql` | Pedir com IA: `empresas.ia_ativa`/`ia_ativada_em`/`ia_ativada_por`, `tasks.criada_com_ia` e `ia_pedido` (cifrado), tabelas `ia_conversas` e `ia_apelidos` (cifradas), função `limpar_conversas_ia`, `criar_chamado` recriada. Os tipos `objeto` e `vpn` (fase 4) não têm migration: o tipo ativo e as interpretações vão em `ia_conversas.conteudo` (`{ mensagens, mapa, tipo, interpretacao, guardadas }`, `server/ia/motor.js`) | **pendente**: depois da 024, antes do teste e do deploy (`docs/deploy-ia.md`) |

Depois do deploy: `supabase/sql/pos-deploy-rls.sql` (liga o RLS sem policies) e, conferida a 008 no ar,
`supabase/sql/pos-deploy-localidades-filhas.sql` (apaga a tabela `localidades_filhas`, irreversível). Depois do backfill da
criptografia conferido: `supabase/sql/pos-backfill-cripto.sql` (CHECKs de valor cifrado, `email_hash` único, remove `importar_config`,
`criar_cliente`, o unique antigo de objetos e os índices de e-mail em texto).

**Criptografia de campos (010):** `tasks` (`ip`, `mascara` → `mascara_cifrada`, `membros`, `fqdn`, `porta`, interfaces, objetos, `user`,
`grupo`, `descricao`, `observacao`, `script`, `autor`), `objetos` (`nome`, `info`) e `empresas.email` ficam como `enc:<kid>:…`
(AES-256-GCM no servidor). Busca por igualdade pelos índices cegos `email_hash`/`nome_hash`. O que fica legível e por quê: `docs/cripto.md`.

## Tabelas

### `empresas` (tenant **e** usuário de login ao mesmo tempo)
| Coluna | Tipo provável | Uso |
|---|---|---|
| `uuid` | uuid (PK) | id da empresa; vai para o localStorage e é enviado em todas as chamadas |
| `nome` | text | exibido nas tarefas e e-mails |
| `email` | text, **cifrado** (010) | **login** e destino dos e-mails de tarefa |
| `email_hash` | text null (010) | HMAC do e-mail normalizado: login e unicidade (único depois do pós-backfill) |
| `senha` | text | hash bcrypt (custo 10) |
| `destinataria` | bool | `true` = Pai (recebe tarefas), `false` = Filha (envia). Na interface: **administradora** e **cliente** |
| `convite_pendente` | bool, default false (009) | conta criada pela Administradora que ainda não criou a senha pelo convite |
| `convite_enviado_em` | timestamptz null (009) | quando o último convite saiu |
| `empresaPai_uuid` | uuid → empresas.uuid | só nas filhas (camelCase com aspas no Postgres) |

Desde a 012 o login é por usuário (`usuarios`). Desde a 013 uma Administradora pode se cadastrar pelo site (`/cadastro`,
`origem = 'cadastro'`, teste do Pro de 14 dias em `plano`/`acesso_ate`); as antigas continuam `manual` e sem limite, e
as novas também podem ser criadas à mão (`criar-administradora`). Os clientes, pela Administradora (Configurações >
Clientes), com convite por e-mail (009, `origem = 'convite'`).

| Coluna (013) | Uso |
|---|---|
| `plano` | `teste \| gratis \| starter \| pro \| enterprise \| null` (null = conta antiga) |
| `acesso_ate` | fim do acesso da Administradora; **null = sem limite**. Vencido = conta desativada (os dados ficam) |
| `origem` | `manual \| cadastro \| convite` |
| `cadastro_ip_hash` | HMAC do IP do cadastro (limite de 3 por hora por IP) |

### `usuarios` (migration 012: quem entra)
Cada pessoa tem o próprio login (e-mail cifrado, `email_hash` único no sistema todo), senha, perfil (`admin` | `analista`),
idioma e avisos. Cada empresa tem um proprietário (`dono`, admin). A empresa continua sendo o tenant: localidades, tarefas e
objetos não mudam. Colunas em `docs/schema-atual.md`. Depois da 012, `empresas.senha` não é mais lida (o login é por usuário).

### `tasks` (chamados)
| Coluna | Tipo provável | Preenchido por | Observação |
|---|---|---|---|
| `id` | int/bigint PK | banco | |
| `created_at` | timestamptz | banco | |
| `status` | text | servidor grava `'aberto'` | `aberto | em_andamento | aguardando_cliente | concluido | cancelado` (CHECK; `aguardando_cliente` desde a 011) |
| `numero` | integer | trigger (011) | número do chamado por Administradora (`#12`) |
| `responsavel_usuario` | uuid null → `usuarios` (015) | `setResponsavel` | responsável pelo chamado (null = sem responsável) |
| `type` | text | ambos | `regrafw | ip | fqdn | addressGroup | mac | servico | grupoServico` (os três últimos desde a T0 fase 3) |
| `autor` | text | **fixo `'victor@teste.com'`** | lixo |
| `nome` | text | ambos | nome da regra/objeto |
| `descricao` | text | ambos | vira `set comment` |
| `observacao` | text | ambos | mensagem para quem executa |
| `localidade` | text | ambos | **nome** da localidade, não FK |
| `empresa_origem` / `empresa_destino` | text | ambos | nomes desnormalizados |
| `empresa_origem_uuid` / `empresa_destino_uuid` | uuid | ambos | filtros das listagens |
| `script` | text | ambos | **HTML** (`<span style>`, `&nbsp;`) |
| `porta` | text | regra | `"HTTPS,SSH"` |
| `nat` | int | regra | 0/1 |
| `acao` | int | regra | 1 = accept, 0 = deny |
| `interface_origem` / `interface_destino` | text | regra | |
| `objeto_origem` / `objeto_destino` / `user` / `grupo` | text | regra | listas com vírgula (`user` é palavra reservada no Postgres) |
| `ip` / `mascara` / `fqdn` / `membros` | text | objeto | `mascara` sem `/` |

Tabela larga e esparsa (colunas de regra e de objeto na mesma linha). Candidata a `tasks` + `payload jsonb` ou tabelas por tipo.

### `localidades`
| `nome` text | `empresa` uuid (pai) | `filha_uuid` uuid null → `empresas.uuid` (`on delete set null`, migration 008) |
Cada localidade pertence a **uma** Filha: só ela vê. `null` = ninguém vê (a Pai escolhe no painel). A tabela N:N
`localidades_filhas` (007) fica no banco só até a limpeza pós-deploy; o código não a usa.
Provavelmente tem `id`. Unicidade (`nome`, `empresa`) checada só no update, via código.

### `interfaces`
| `nome` text (pode ser `"port1 (alias: WAN)"`) | `localidade` text (**nome**) | `empresa` uuid | `created_at` | `tipo` (`interface`/`zona`/`sdwan`, 016) | `membros` (cifrado, 016) |
Inclui zonas importadas. O alias fica embutido no nome; deveria ser coluna própria.

### `objetos` (inventário de address / addrgrp por localidade)
Desde a 010: `nome` e `info` **cifrados**, mais `nome_hash` (HMAC de Pai + nome exato; unique parcial com empresa e localidade).
Desde a 016 (T0): também serviços, grupos de serviço, usuários locais e grupos de usuário do FortiGate (só nome, tipo e membros),
em `categoria`; o `nome_hash` é por espaço de nomes e o único é `(empresa, localidade, espaco, nome_hash)` (`docs/cripto.md`).

| `id` | `nome` | `info` text (linha FortiOS: `set subnet 10.0.0.0 255.255.255.0`, `set fqdn x`, `set member a, b`, `set macaddr …`, `set start-ip … set end-ip …`) | `tipo` (`'origem/destino'` ou null) | `localidade` text (nome) | `empresa` uuid (pai) |

## Matriz CRUD (API nova, fase 2)

| Endpoint / ação | empresas | tasks | localidades | interfaces | objetos |
|---|---|---|---|---|---|
| `account` login, forgotPassword, me | R | | | | |
| `account` (012) login, forgotPassword, me, setNewPassword, acceptConvite | R (+ `usuarios` R/U) | | | | |
| `account` (012) listUsuarios, createUsuario (`criar_usuario`), updateUsuario, resendConviteUsuario, deleteUsuario, updateMeusDados, changePassword | R | | | | |
| `account` listClientes | R | | R (`filha_uuid`) | | |
| `account` createCliente (`criar_cliente`), updateCliente, resendConvite | R, W/U (nome, e-mail, senha aleatória, `convite_enviado_em`) | | | | |
| `account` deleteCliente (`excluir_cliente`) | D | | U (`filha_uuid` null) ou D | (D com as localidades) | (D com as localidades) |
| `account` validateConvite, acceptConvite | R, U (senha, `convite_pendente = false`) | | | | |
| `account` setNewPassword | R, U(senha) | | | | |
| `tasks` list | | R (+ `contar_tarefas`) | | | |
| `tasks` get | | R | | | |
| `tasks` createRegra (`criar_chamado`, 018) | R | W (+ W `tarefa_dependencias`) | | | R |
| `tasks` createObjeto (`criar_chamado`, 018) | R | W (+ W/U `tarefa_dependencias` na religação, W `tarefa_mensagens`) | | | R, W (`origem = 'tarefa'`) |
| `tasks` updateStatus (`mudar_status_chamado`, 014; Pai e Admin do cliente) | | U (+ W `tarefa_mensagens`; 021: U dos cancelados em cascata) | | | D (se `cancelado`, também dos cascateados) |
| `tasks` responsaveis, setResponsavel (`definir_responsavel_chamado`, 015) | | U (`responsavel_usuario`) + W `tarefa_mensagens` (+ R `usuarios`) | | | |
| `tasks` mensagens, enviarMensagem, marcarLida | (R, aviso) | R/U (`ultima_msg_*`, `lida_*`, `aviso_*`, status automático) + R/W `tarefa_mensagens` | | | |
| `tasks` delete | | D | | | (`tarefa_id` vira null) |
| `localidades` list | R (nomes das Filhas, Pai) | | R | | |
| `localidades` create (`criar_localidade`) | R (confere a Filha) | | W | | |
| `localidades` update (`atualizar_localidade`) | R (confere a Filha) | U(localidade, se o nome muda) | U (nome, `filha_uuid`) | U (se o nome muda) | U (se o nome muda) |
| `localidades` rename (`renomear_localidade`) | | U(localidade) | U | U | U |
| `localidades` delete (`excluir_localidade`) | | | D | D | D |
| `localidades` import (`importar_config_vpn`, 024; antes `importar_config_nat`) | | R | R, U (`regras_nomes`, `importado_em`, `ngfw_modo`, `central_nat`, `vpn_nomes`) | D, W | D, W |
| `interfaces` list, create, rename, delete | | | (Filha: R `filha_uuid = sub`) | R, W, U, D | |
| `objetos` list | | | (Filha: R `filha_uuid = sub`) | | R |
| `tasks` createRegra / createObjeto | | | (R `filha_uuid = sub` antes de gravar) | | |
| `account` me | R | | R (contagem por `filha_uuid` / as da Filha) | | |

## Problemas de integridade
- As relações continuam por **nome** (sem FK de localidade), mas renomear e excluir uma localidade agora atualizam ou apagam
  tudo numa transação (B7). Renomes feitos pelo código antigo antes da fase 2 deixaram 3 interfaces órfãs, que ficam até um
  rename para aquele nome ou uma limpeza manual.
- `empresa` em localidades/interfaces/objetos é sempre a **pai**. A filha só lê via `empresaPai`, e só as localidades
  dela (`localidades.filha_uuid`, 008). A Filha da localidade é por uuid (renomear não mexe; apagar a Filha deixa `null`);
  o resto continua ligado pelo nome.
- Um objeto criado por tarefa entra em `objetos` na abertura (`origem = 'tarefa'`, `tarefa_id`), sai se a tarefa for cancelada
  e sobrevive ao import enquanto a tarefa estiver aberta ou em andamento (B14).
- `set member` nas tarefas novas segue o formato do import (`a, b`). As linhas antigas criadas por tarefa ainda têm `"a, b"` até o próximo import.
- Status e tipo com `CHECK NOT VALID`. `tasks.script` em HTML (`script_formato = 'html'`) nas antigas e em texto puro nas novas.
- RLS: desligado até o deploy da API nova (`docs/schema-atual.md`, S9).
- Criptografia (010): até o backfill convivem linhas cifradas e em texto puro (o servidor lê as duas). Depois do
  `pos-backfill-cripto.sql`, CHECKs barram texto puro nas colunas cifradas, inclusive vindo de SQL manual.

## Proposta de schema alvo (referência)
```
empresas(id uuid pk, nome, tipo enum('pai','filha'), pai_id uuid fk null, plano, created_at)
usuarios(id uuid pk = auth.users.id, empresa_id fk, email, papel enum('admin','membro'))   -- Supabase Auth
localidades(id pk, empresa_id fk, nome, unique(empresa_id, nome), ultimo_import_em)
interfaces(id pk, localidade_id fk on delete cascade, nome, alias, is_zone bool, unique(localidade_id, nome))
objetos(id pk, localidade_id fk on delete cascade, nome, tipo enum('subnet','iprange','fqdn','mac','group'), valor jsonb, origem enum('import','tarefa'), unique(localidade_id, nome))
tarefas(id pk, created_at, origem_empresa_id fk, destino_empresa_id fk, localidade_id fk, autor_id fk usuarios,
        tipo enum('regra','ip','fqdn','addrgrp'), status enum(...), nome, descricao, observacao,
        payload jsonb, script text)  -- script em TEXTO PURO
tarefa_eventos(id, tarefa_id, autor_id, de_status, para_status, created_at)   -- histórico
```
Com RLS: o usuário vê linhas onde `empresa_id` é a sua ou a pai/filha relacionada.
