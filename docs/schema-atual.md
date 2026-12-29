# Schema atual do Supabase (produção)

Tabelas e colunas lidas em 02/12/2026 pela descrição OpenAPI do PostgREST (`/rest/v1/`, só leitura, com a
service role). RLS, índices, constraints e policies vieram das consultas no SQL Editor, rodadas no mesmo dia.
Use este arquivo, e não o schema inferido de `docs/dados.md`, em tudo que tocar o banco.

> **Depois da fase 2**: as migrations `supabase/migrations/001` a `004` foram aplicadas em 02/12/2026. O que elas
> mudaram está na seção "Depois da fase 2", no fim deste arquivo. As seções de RLS, índices e constraints abaixo são o
> estado de **antes** delas.

## Tabelas e colunas

Todas as tabelas têm `id bigint` (PK) e `created_at timestamptz default now()`.

### `empresas`
| Coluna | Tipo | Obrigatória | Default |
|---|---|---|---|
| `id` | bigint (PK) | sim | |
| `created_at` | timestamptz | sim | `now()` |
| `nome` | text | | |
| `uuid` | uuid | | `gen_random_uuid()` |
| `email` | text | | |
| `empresaPai_uuid` | **text** | | |
| `senha` | text (hash bcrypt) | sim | |
| `destinataria` | boolean | | |
| `isDemo` | boolean | sim | `false` |
| `idioma` | text, `CHECK (idioma is null or idioma in ('pt-BR', 'en'))` | | (null = automático) |

`idioma` vem da migration `005_idioma.sql` (i18n fase 2): idioma da área logada e dos e-mails que a empresa recebe.

### `tasks`
| Coluna | Tipo |
|---|---|
| `id` | bigint (PK) |
| `created_at` | timestamptz, `now()` |
| `autor` | text |
| `nome` | text |
| `ip` | text |
| `mascara` | **smallint** |
| `descricao` | text |
| `type` | text |
| `empresa_origem` / `empresa_destino` | text |
| `membros` | text |
| `fqdn` | text |
| `interface_origem` / `interface_destino` | text |
| `objeto_origem` / `objeto_destino` | text |
| `acao` | **boolean** (o código grava 1/0) |
| `porta` | text |
| `localidade` | text |
| `empresa_origem_uuid` | **uuid** |
| `empresa_destino_uuid` | **text** |
| `observacao` | text |
| `nat` | **boolean** (o código grava 1/0) |
| `script` | text (HTML) |
| `status` | text |
| `user` | text |
| `grupo` | text |

### `localidades`
`id`, `created_at`, `nome text`, `empresa text` (uuid da Pai em texto).

### `interfaces`
`id`, `created_at`, `nome text`, `localidade text` (nome), `empresa text`.

### `objetos`
`id`, `created_at`, `nome text`, `tipo text`, `info text`, `localidade text` (nome), `empresa text`.

## Diferenças em relação a `docs/dados.md`
- `empresas` tem `id bigint` como PK e `isDemo boolean`; o `uuid` é uma coluna comum com default.
- `empresaPai_uuid`, `empresa_destino_uuid` e `empresa` (localidades, interfaces, objetos) são **text**; só `empresa_origem_uuid` é `uuid`.
- `tasks.mascara` é `smallint`: para objetos que não são IP o valor deve ser `null` (não `''`).
- `tasks.acao` e `tasks.nat` são `boolean`.

## RLS (consultado em 02/12/2026)

| Tabela | RLS ligado |
|---|---|
| `tasks` | não |
| `interfaces` | não |
| `localidades` | não |
| `empresas` | não |
| `objetos` | não |

São só essas 5 tabelas em `public`. Com o RLS desligado, **qualquer pessoa com a anon key lê e escreve
todas elas pela API REST do Supabase, inclusive `empresas.senha`** (S9 confirmado). O
`supabase/sql/pos-deploy-rls.sql` liga o RLS nas 5, depois do deploy da API nova.

## Índices (consultado em 02/12/2026)

| Tabela | Índice | Definição |
|---|---|---|
| `tasks` | `tasks_pkey` | unique `(id)` |
| `interfaces` | `interfaces_pkey` | unique `(id)` |
| `localidades` | `localidades_pkey` | unique `(id)` |
| `empresas` | `empresas_pkey` | unique `(id)` |
| `empresas` | `empresas_uuid_key` | unique `(uuid)` |
| `objetos` | `objetos_pkey` | unique `(id)` |
| `objetos` | `objetos_unq_nome_empresa_localidade` | unique `(nome, empresa, localidade)` |

Observações:
- `objetos` tem unicidade real por `(nome, empresa, localidade)`. Ela garante no banco o 409 de
  `createObjeto`, mas também faz o import falhar inteiro (depois de já ter apagado os dados da
  localidade) se o config tiver dois objetos com o mesmo nome, por exemplo um `address` e um `addrgrp`.
  Isso já acontecia antes e é o B12 (import sem transação), da fase 2.
- Não há índice em `empresas.email` (login), `empresas."empresaPai_uuid"` (filhas),
  `tasks.empresa_origem_uuid`/`empresa_destino_uuid` (listas) nem em `(empresa, localidade)` de
  `localidades`/`interfaces`/`objetos`. Todas essas consultas varrem a tabela inteira: candidato da fase 2.
- `localidades` e `interfaces` não têm unicidade no banco: a checagem de duplicidade é só no código.
- `empresas.email` não é único no banco: o login recusa e-mail duplicado (trata como inválido).

## Constraints (consultado em 02/12/2026)

| Tabela | Constraint | Definição |
|---|---|---|
| `empresas` | `empresas_pkey` | `PRIMARY KEY (id)` |
| `empresas` | `empresas_uuid_key` | `UNIQUE (uuid)` |
| `interfaces` | `interfaces_pkey` | `PRIMARY KEY (id)` |
| `localidades` | `localidades_pkey` | `PRIMARY KEY (id)` |
| `objetos` | `objetos_pkey` | `PRIMARY KEY (id)` |
| `objetos` | `objetos_unq_nome_empresa_localidade` | `UNIQUE (nome, empresa, localidade)` |
| `tasks` | `tasks_pkey` | `PRIMARY KEY (id)` |

Observações:
- **Nenhuma foreign key.** As relações (`empresaPai_uuid`, `empresa_*_uuid`, `empresa`, `localidade`) são
  texto solto, sem integridade no banco: apagar ou renomear deixa órfãos (B7). Proposta na fase 2.
- **Nenhum CHECK:** `tasks.status` e `tasks.type` aceitam qualquer texto. Na API nova, o status é validado no
  código (`updateStatus`).
- Os índices únicos da seção anterior são exatamente essas PKs/UNIQUEs (não há índice avulso).

## Policies (consultado em 02/12/2026)

Nenhuma (`pg_policies` vazio em `public`). Ao ligar o RLS com `supabase/sql/pos-deploy-rls.sql`, a anon key
perde todo o acesso, e só a service role (servidor) continua lendo e escrevendo.

## Depois da fase 2 (migrations aplicadas em 02/12/2026)

Todas compatíveis com o código antigo (só índices, colunas novas com default, constraints e funções novas).

**001 `indices`**: `tasks_destino_created_idx (empresa_destino_uuid, created_at desc, id desc)`,
`tasks_origem_created_idx (empresa_origem_uuid, created_at desc, id desc)`, `interfaces_empresa_localidade_idx`,
`objetos_empresa_localidade_idx`, `empresas_email_idx`, `empresas_pai_idx ("empresaPai_uuid")`.

**002 `integridade`**: `localidades_empresa_nome_key UNIQUE (empresa, nome)` (também serve de índice para
`localidades where empresa = ?`); `tasks_status_check` e `tasks_type_check` (`NOT VALID`: valem para linhas novas e alteradas;
as 8 tarefas existentes já passavam).

**003 `colunas`**:

| Tabela | Coluna | Tipo | Default | Uso |
|---|---|---|---|---|
| `tasks` | `script_formato` | text not null, check `html`/`texto` | `'html'` | as antigas (e as do código antigo) são HTML; a API nova grava `'texto'` |
| `objetos` | `origem` | text not null, check `import`/`tarefa` | `'import'` | `'tarefa'` = criado por `createObjeto` |
| `objetos` | `tarefa_id` | bigint null, FK `tasks(id) on delete set null` | | tarefa que criou o objeto (índice parcial `objetos_tarefa_id_idx`) |

**004 `funcoes`** (todas `security invoker`, `search_path = public`, `execute` só para `service_role`; anon recebe 401):

| Função | Faz | Erros |
|---|---|---|
| `renomear_localidade(p_empresa uuid, p_antigo text, p_novo text) → jsonb` | renomeia a localidade, `interfaces.localidade`, `objetos.localidade` e `tasks.localidade` (da Pai) numa transação; devolve as contagens | `IS409` nome novo já existe, `IS404` antigo não existe |
| `excluir_localidade(p_empresa uuid, p_nome text) → jsonb` | apaga interfaces, objetos e a localidade; as tarefas ficam | |
| `importar_config(p_empresa uuid, p_localidade text, p_interfaces jsonb, p_objetos jsonb) → jsonb` | troca interfaces e objetos de import da localidade numa transação, mantendo os objetos de tarefas `aberto`/`em_andamento` | `IS404` localidade não é da empresa |
| `contar_tarefas(p_empresa uuid, p_papel text) → table(status, total)` | contagem por status (Pai por destino, Filha por origem) | |

Continuam valendo: RLS desligado até o deploy (`supabase/sql/pos-deploy-rls.sql`), relações por nome (sem FK de localidade:
o renomear e o excluir agora as mantêm em dia), `empresas.email` sem UNIQUE.

## Migration 007 `localidades_filhas` (aplicada; a remover depois do deploy da 008)

Aplicada em produção. A 008 a substitui: as 5 funções abaixo saem na 008 e a tabela sai depois do deploy
(`supabase/sql/pos-deploy-localidades-filhas.sql`). Mantida aqui como registro.

**Tabela `localidades_filhas`** (RLS ligado, sem policies: só a service role acessa; **a remover depois do deploy**):

| Coluna | Tipo | |
|---|---|---|
| `localidade_id` | bigint not null | FK `localidades(id) on delete cascade` |
| `filha_uuid` | uuid not null | FK `empresas(uuid) on delete cascade` (usa o UNIQUE `empresas_uuid_key`) |
| `created_at` | timestamptz not null | `now()` |

PK `(localidade_id, filha_uuid)`; índice `localidades_filhas_filha_idx (filha_uuid)`. Quais Filhas veem cada localidade da
Pai: **sem linha = nenhuma Filha vê**. O vínculo é pelo id: renomear a localidade não mexe nele, excluir apaga em cascata.
A localidade continua da Pai (`localidades.empresa`) e o nome continua único por Pai; interfaces, objetos, tarefas e as funções
da 004 não mudam.

**Backfill** (idempotente): (1) localidade → Filhas que já enviaram tarefa para ela (`tasks.empresa_origem_uuid`, mesma Pai,
`destinataria` não `true`); (2) Pai com uma Filha só: todas as localidades dela para essa Filha. O resto fica sem Filha.
Bloco opcional comentado: liberar as que sobraram para todas as Filhas da Pai (o comportamento antigo).

**Funções** (todas `security invoker`, `search_path = public`, `execute` só para `service_role`):

| Função | Faz | Erros |
|---|---|---|
| `listar_localidades(p_pai uuid, p_filha uuid default null) → table(id, nome, filhas uuid[])` | Pai: todas, com as Filhas (`{}` se nenhuma), por nome. Filha: só as vinculadas a ela e da Pai | |
| `filha_acessa_localidade(p_pai uuid, p_filha uuid, p_nome text) → boolean` | a localidade da Pai existe e está liberada para a Filha | |
| `definir_filhas_localidade(p_pai uuid, p_nome text, p_filhas uuid[]) → jsonb` | troca o conjunto de Filhas (vazio = nenhuma); devolve `{ filhas }` | `IS404`, `IS422` |
| `criar_localidade(p_pai uuid, p_nome text, p_filhas uuid[]) → jsonb` | cria a localidade e os vínculos numa transação | `IS409`/`23505`, `IS422` |
| `_conferir_filhas(p_pai uuid, p_filhas uuid[]) → uuid[]` | uso interno: cada uuid é Filha da Pai (`"empresaPai_uuid" = p_pai::text`, `destinataria` não `true`) | `IS422` |

## Migration 008 `localidade_uma_filha` (pendente: rodar pouco antes do deploy)

Roteiro em `docs/deploy-localidades-filhas.md`. Cada localidade pertence a **uma** Filha.

| Tabela | Coluna | Tipo | |
|---|---|---|---|
| `localidades` | `filha_uuid` | uuid null, sem default | FK `empresas(uuid) on delete set null`; índice `localidades_empresa_filha_idx (empresa, filha_uuid)` |

Nullable de propósito: o código antigo não grava a coluna, e a conversão deixa sem Filha as localidades com vários vínculos
(ou nenhum, numa Pai com várias Filhas). Sem Filha = ninguém vê. A obrigatoriedade é do servidor (create/update).

**Conversão** (só onde `filha_uuid is null`, pode rodar de novo): (1) um vínculo só em `localidades_filhas` e a empresa ainda é
Filha da mesma Pai → essa Filha; (2) Pai com uma Filha só → essa Filha. Bloco opcional comentado: com vários vínculos, a Filha com
mais tarefas na localidade.

**Funções**: saem `listar_localidades(uuid, uuid)`, `filha_acessa_localidade(uuid, uuid, text)`, `_conferir_filhas(uuid, uuid[])`,
`definir_filhas_localidade(uuid, text, uuid[])` e `criar_localidade(uuid, text, uuid[])`. Entram (security invoker,
`search_path = public`, `execute` só para `service_role`):

| Função | Faz | Erros |
|---|---|---|
| `criar_localidade(p_pai uuid, p_nome text, p_filha uuid) → jsonb` | cria a localidade com a Filha | `IS422` (Filha nula ou não é Filha da Pai), `IS409`/`23505` |
| `atualizar_localidade(p_pai uuid, p_nome text, p_novo_nome text, p_filha uuid) → jsonb` | nome e Filha numa transação; nome novo chama `renomear_localidade`; devolve `{ nome, filha_uuid, filha_anterior, interfaces, objetos, tarefas }` | `IS404`, `IS409`, `IS422` |

Listar e conferir acesso são consultas simples no servidor (`.eq('empresa', pai).eq('filha_uuid', filha)`).

## Migration 009 `clientes_convite` (pendente: rodar depois da 008 e antes do deploy)

Roteiro em `docs/deploy-clientes.md`. A Administradora (Pai) cadastra os clientes (Filhas) e cada um recebe um convite por e-mail.

| Tabela | Coluna | Tipo | |
|---|---|---|---|
| `empresas` | `convite_pendente` | boolean not null default false | conta criada por convite que ainda não criou a senha; não entra pelo login |
| `empresas` | `convite_enviado_em` | timestamptz null | último convite enviado (60 s entre envios, 30 por hora por Administradora, "expirado" depois de 7 dias) |

Índice `empresas_email_lower_idx (lower(email))`. **Sem** índice único: a produção pode ter e-mails duplicados antigos (a prévia
da 009 lista). As contas que já existem ficam `convite_pendente = false` (o default).

| Função | Faz | Erros |
|---|---|---|
| `criar_cliente(p_pai uuid, p_nome text, p_email text, p_idioma text, p_senha_hash text) → jsonb` | cria a conta pendente (e-mail em minúsculas, `destinataria = false`, `"empresaPai_uuid" = p_pai`), com `pg_advisory_xact_lock` por e-mail; devolve `{ uuid, nome, email }` | `IS404` (Administradora não existe), `IS409` (e-mail usado por qualquer empresa, sem diferenciar maiúsculas) |
| `excluir_cliente(p_pai uuid, p_cliente uuid, p_excluir_localidades boolean) → jsonb` | numa transação: com a caixa, `excluir_localidade` em cada localidade do cliente; apaga a empresa (as localidades restantes ficam com `filha_uuid` null pela FK da 008; as tarefas ficam). Devolve `{ localidades_excluidas, localidades_sem_cliente, interfaces, objetos }` | `IS404` (não é cliente desta Administradora) |

Security invoker, `search_path = public`, `execute` só para `service_role`. A senha da conta pendente é um hash bcrypt de bytes
aleatórios (ninguém a conhece); reenviar o convite troca esse hash, o que invalida o link anterior.

## Migration 010 `cripto_campos` (pendente: rodar antes do deploy da criptografia)

Roteiro em `docs/deploy-cripto.md`; o que é cifrado e por quê, em `docs/cripto.md`. Só aditiva:

| Tabela | Coluna | Tipo | |
|---|---|---|---|
| `empresas` | `email_hash` | text null | HMAC-SHA256 (hex) do e-mail normalizado (NFC, trim, minúsculas) |
| `objetos` | `nome_hash` | text null | HMAC de `objeto:` + uuid da Pai + `:` + nome exato |
| `tasks` | `mascara_cifrada` | text null | a máscara cifrada (`tasks.mascara` é smallint e fica null nas tarefas novas) |

Índices: `empresas_email_hash_idx (email_hash)` (não único) e `objetos_empresa_localidade_nome_hash_key` unique
`(empresa, localidade, nome_hash) where nome_hash is not null`.
Tabela `cripto_chaves (kid text pk, impressao text not null, criada_em timestamptz default now())`, RLS ligado sem policies.

| Função | Faz | Erros |
|---|---|---|
| `criar_cliente_cifrado(p_pai uuid, p_nome text, p_email_cifrado text, p_email_hash text, p_idioma text, p_senha_hash text) → jsonb` | como `criar_cliente`, com o e-mail já cifrado e o lock/duplicidade pelo hash; devolve `{ uuid, nome }` | `IS404`, `IS409`, `22023` (e-mail sem cifra ou sem hash) |
| `importar_config_cifrado(p_empresa uuid, p_localidade text, p_interfaces jsonb, p_objetos jsonb) → jsonb` | como `importar_config`, com objetos `{ nome, nome_hash, tipo, info }` (cifrados), dedup e upsert pelo `nome_hash` | `IS404` |

Os valores das colunas cifradas (lista em `server/campos-cifrados.js`) passam a ser `enc:<kid>:<iv>:<tag>:<dados>` nas linhas novas e,
depois do `npm run cripto -- backfill --aplicar`, em todas.

**Depois do backfill (`supabase/sql/pos-backfill-cripto.sql`):** CHECK `<tabela>_<coluna>_cifrado_check` em cada coluna cifrada (null,
`''` ou `enc:v…`), `tasks_mascara_vazia_check (mascara is null)`, `empresas_email_hash_key` unique parcial, `empresas_email_hash_presente_check`,
`objetos_nome_hash_presente_check`; saem `objetos_unq_nome_empresa_localidade`, `importar_config`, `criar_cliente`,
`empresas_email_lower_idx` e `empresas_email_idx`.

## Migration 011 `chamados_conversa` (pendente: rodar depois da 010 e antes do deploy)

Roteiro em `docs/deploy-chamados.md`. Só aditiva:

| Tabela | Coluna | Tipo | |
|---|---|---|---|
| `tasks` | `numero` | integer null | número do chamado por Administradora (backfill por `created_at, id`; legado sem destino fica null) |
| `tasks` | `ultima_msg_em`, `ultima_msg_papel` | timestamptz null, text null (`pai`/`filha`) | última mensagem da conversa (para o "não lida") |
| `tasks` | `lida_pai_em`, `lida_filha_em` | timestamptz null | última leitura de cada lado |
| `tasks` | `aviso_pai_em`, `aviso_filha_em` | timestamptz null | último aviso por e-mail de cada lado (1 a cada 10 min) |
| `empresas` | `email_mensagens` | boolean not null default true | avisos de conversa por e-mail |

- `tarefas_numeracao (empresa text pk, ultimo int check >= 0)`, RLS sem policies; triggers `tasks_atribuir_numero` (before insert,
  `atribuir_numero_tarefa`) e `tasks_manter_numero` (before update, `manter_numero_tarefa`); índice único `tasks_destino_numero_key`
  `(empresa_destino_uuid, numero) where numero is not null`.
- `tasks_status_check` recriado com `aguardando_cliente` (e validado).
- `tarefa_mensagens (id identity pk, created_at, tarefa_id → tasks on delete cascade, autor_papel, autor_uuid, tipo 'mensagem'|'status',
  texto cifrado, status_anterior, status_novo, automatico bool)`, CHECKs `tarefa_mensagens_mensagem_check`, `_status_check`,
  `_texto_cifrado_check`; índices `(tarefa_id, id)` e `(autor_uuid, created_at)`; RLS sem policies.

| Função | Faz | Erros |
|---|---|---|
| `mudar_status_tarefa(p_empresa uuid, p_tarefa bigint, p_status text, p_texto text) → jsonb` | status + evento (com o comentário cifrado) + remoção dos objetos da tarefa em `cancelado`; `{ mudou, anterior, status, numero, evento }` | `IS404`, `IS422` (`aguardando_cliente` sem texto) |
| `enviar_mensagem_tarefa(p_empresa uuid, p_papel text, p_tarefa bigint, p_texto text) → jsonb` | mensagem + `ultima_msg_*`; Filha em `aguardando_cliente` volta para `em_andamento` (evento automático) | `IS404`, `IS422` |
| `marcar_conversa_lida(p_empresa uuid, p_papel text, p_tarefa bigint)` | `lida_<papel>_em = now()` | `IS404` |
| `reservar_aviso_tarefa(p_tarefa bigint, p_destino text, p_intervalo interval, p_forcar boolean) → boolean` | reserva o aviso (atualiza `aviso_<destino>_em`) se passou o intervalo ou se forçado | |
| `importar_config_cifrado` | recriada igual à da 010, mantendo também os objetos de tarefas `aguardando_cliente` | `IS404` |

## Migration 012 `usuarios` (pendente: rodar depois da 011 e antes do script e do deploy)

Roteiro em `docs/deploy-usuarios.md`. Só aditiva (tabela e funções novas, colunas nullable):

`usuarios` (quem entra no sistema; a empresa continua sendo o tenant), RLS ligado sem policies:

| Coluna | Tipo | |
|---|---|---|
| `id` | uuid pk default `gen_random_uuid()` | nos migrados, `= empresas.uuid` (links antigos de reset e convite continuam valendo) |
| `created_at` | timestamptz not null default now() | |
| `empresa_uuid` | uuid not null → `empresas(uuid)` **on delete cascade** | excluir o cliente apaga os usuários dele |
| `nome` | text null, 1..100 | null nos migrados (pedido no 1º acesso) |
| `email` | text not null, CHECK `like 'enc:v%'` | **nasce cifrado** (AAD `isendit:usuarios.email`) |
| `email_hash` | text not null, **unique** (`usuarios_email_hash_key`) | índice cego: um e-mail = um usuário no sistema todo |
| `senha` | text not null | bcrypt |
| `perfil` | text not null default `analista`, CHECK `admin \| analista` | |
| `dono` | boolean not null default false | um por empresa (`usuarios_um_dono_key`, parcial), sempre admin (`usuarios_dono_admin_check`) |
| `convite_pendente`, `convite_enviado_em` | boolean default false, timestamptz null | como os de `empresas` (009), agora por usuário |
| `convidado_por` | uuid null → `usuarios(id)` on delete set null | |
| `idioma` | text null, `pt-BR \| en` | preferência pessoal |
| `email_mensagens`, `email_tarefas` | boolean not null default true | avisos por e-mail da pessoa |
| `sessao_versao` | integer not null default 1 | trocar a senha incrementa: as sessões abertas caem |
| `ultimo_acesso_em` | timestamptz null | |

Índices: `usuarios_email_hash_key`, `usuarios_um_dono_key (empresa_uuid) where dono`, `usuarios_empresa_idx`,
`usuarios_convite_enviado_idx`.

`tasks` e `tarefa_mensagens` ganham `autor_usuario uuid null → usuarios(id) on delete set null` e `autor_nome text null` (o
nome gravado na hora: o histórico não muda se a pessoa mudar o nome ou sair).

| Função | Faz | Erros |
|---|---|---|
| `sessao_usuario(p_usuario uuid) → jsonb` | usuário + empresa numa consulta (`usuario, empresa, nome, perfil, dono, convite_pendente, sessao_versao, destinataria, empresa_pai`); null se não existe | |
| `criar_usuario(p_empresa, p_nome, p_email_cifrado, p_email_hash, p_perfil, p_idioma, p_senha_hash, p_convidado_por) → jsonb` | usuário pendente (`{ id }`), com lock por empresa | `IS404`, `IS409` (e-mail em uso), `IS422` (50 por empresa) |
| `criar_cliente_com_usuario(p_pai, p_nome_empresa, p_email_cifrado_empresa, p_email_cifrado_usuario, p_email_hash, p_nome_responsavel, p_idioma, p_senha_hash, p_convidado_por) → jsonb` | a empresa cliente e o proprietário pendente (`id = uuid`), numa transação | `IS404`, `IS409` |
| `contar_convites_hora(p_pai uuid) → integer` | convites da última hora dos usuários da Administradora e dos clientes dela | |
| `mudar_status_tarefa_usuario(…, p_usuario uuid, p_autor_nome text)` | a da 011 + quem fez | como a da 011 |
| `enviar_mensagem_tarefa_usuario(…, p_usuario uuid, p_autor_nome text)` | a da 011 + quem escreveu | como a da 011 |

As da 010/011 (`criar_cliente_cifrado`, `mudar_status_tarefa`, `enviar_mensagem_tarefa`) ficam até o
`supabase/sql/pos-deploy-usuarios.sql`. `empresas.email`, `empresas.senha` e `empresas.email_mensagens` **ficam** (o código novo
grava o e-mail do proprietário em `empresas.email` e uma senha aleatória em `empresas.senha` dos clientes novos; não lê `senha`).

## Migration 013 `cadastro_teste` (pendente: depois da 012 e do `migrar-usuarios`, antes do deploy)

Roteiro em `docs/deploy-usuarios.md` (ordem combinada das fases 1 e 2). Só aditiva (colunas nullable ou com default,
índices, um trigger e funções novas; `sessao_usuario` recriada com um campo a mais).

`empresas`:

| Coluna | Tipo | |
|---|---|---|
| `plano` | text null, CHECK `teste \| gratis \| starter \| pro \| enterprise` | `null` = conta antiga, sem plano registrado |
| `acesso_ate` | timestamptz null | **null = sem limite** (todas as contas existentes). Vale para a Administradora; os clientes herdam o dela |
| `origem` | text not null default `manual`, CHECK `manual \| cadastro \| convite` | clientes = `convite` (update na migration + trigger `empresas_origem_cliente` no insert, inclusive do código antigo) |
| `cadastro_ip_hash` | text null | HMAC do IP do cadastro (chave de índice, prefixo `ip:`); nunca o IP |

`usuarios.aviso_conta_em` (timestamptz null): último e-mail "você já tem uma conta" (1 por hora).

Índices: `empresas_cadastro_created_idx (created_at) where origem = 'cadastro'` e
`empresas_cadastro_ip_idx (cadastro_ip_hash, created_at) where cadastro_ip_hash is not null` (os limites de cadastro).

| Função | Faz | Erros |
|---|---|---|
| `sessao_usuario(p_usuario)` (recriada) | a da 012 + `conta: { estado: ativa\|teste\|expirada, plano, acesso_ate, dias_restantes, administradora_nome }`, sempre da **Administradora** (a própria ou a do cliente) | |
| `cadastrar_administradora(p_nome_empresa, p_email_cifrado_empresa, p_email_cifrado_usuario, p_email_hash, p_nome, p_idioma, p_senha_hash, p_ip_hash) → { uuid }` | Administradora (`destinataria`, `origem = 'cadastro'`, `plano = 'teste'`, `acesso_ate` null até a confirmação, `convite_pendente`) + proprietário pendente (`id = uuid`), com lock pelo hash | `IS409` |
| `contar_cadastros(p_ip_hash) → { total_hora, ip_hora }` | cadastros da última hora (total e do IP) | |
| `iniciar_teste(p_empresa, p_dias) → timestamptz` | `acesso_ate = now() + dias` só se for cadastro em teste ainda sem prazo (idempotente) | |
| `aceitar_convite(p_usuario, p_hash_antigo, p_senha_nova, p_nome, p_dias_teste) → { ok, iniciou_teste, acesso_ate }` | o aceite atômico da 012 (senha, pendente, nome, `sessao_versao`) e, no proprietário de um cadastro, `iniciar_teste` na mesma transação | |
| `liberar_conta(p_empresa, p_plano, p_ate) → jsonb` | plano e prazo de uma Administradora (`p_ate` null = sem limite); só pelo script | `IS404`, `IS422` (cliente ou plano inválido) |

Todas `security invoker`, `search_path = public`, `execute` só para `service_role`.

## Migration 014 `cliente_status` (pendente: rodar antes do deploy)

Roteiro em `docs/deploy-cliente-status.md`. Só aditiva: uma função nova, nada alterado.

| Função | Faz | Erros |
|---|---|---|
| `mudar_status_chamado(p_empresa uuid, p_papel text, p_tarefa bigint, p_status text, p_texto text, p_usuario uuid, p_autor_nome text) → jsonb` | a `mudar_status_tarefa_usuario` (012) com o papel: `pai` acha o chamado por `empresa_destino_uuid` (text), `filha` por `empresa_origem_uuid` (uuid); o evento, `ultima_msg_papel` e `lida_<papel>_em` seguem `p_papel`; `cancelado` apaga os objetos `origem = 'tarefa'` do chamado com `empresa = tasks.empresa_destino_uuid` (o inventário é da Administradora). Mesmo retorno (`mudou`, `anterior`, `status`, `numero`, `evento` sem `autor_uuid`) | `IS404` (não é da empresa pelo papel), `IS422` (papel ou status inválido, comentário faltando em `aguardando_cliente`, cliente pedindo `aguardando_cliente`) |

A `mudar_status_tarefa_usuario` (012) fica até o `supabase/sql/pos-deploy-cliente-status.sql`.

## Migration 015 `responsavel` (pendente: rodar antes do deploy)

Roteiro em `docs/deploy-responsavel.md`. Só aditiva.

- `tasks.responsavel_usuario uuid null → usuarios(id) on delete set null` (`tasks_responsavel_usuario_fkey`) e o índice parcial
  `tasks_responsavel_idx (responsavel_usuario) where responsavel_usuario is not null`.
- `tarefa_mensagens.responsavel_nome text null` (o nome gravado na hora; null = removeu, '' = usuário sem nome) e o CHECK
  `tarefa_mensagens_tipo_check` passa a aceitar `'mensagem' | 'status' | 'responsavel'`.

| Função | Faz | Erros |
|---|---|---|
| `definir_responsavel_chamado(p_empresa uuid, p_papel text, p_tarefa bigint, p_responsavel uuid, p_usuario uuid, p_autor_nome text) → jsonb` | acha o chamado pelo papel (`pai`: `empresa_destino_uuid`; `filha`: `empresa_origem_uuid`, `for update`); confere o alvo (usuário da empresa de quem chama, ativo, e Admin se for o cliente); mesmo responsável = `mudou: false` sem evento; senão grava e insere o evento `'responsavel'` (sem mexer em `ultima_msg_*`). Retorna `{ mudou, responsavel: { id, nome } \| null, evento }` (evento sem `autor_uuid`) | `IS404` (chamado), `IS422` (papel inválido ou pessoa que não pode ser responsável) |

## Migration 016 `t0_inventario` (pendente: rodar antes do deploy da T0)

Uma migration só para as 3 fases da T0 (inventário do FortiGate por categoria). Só aditiva, compatível com o código no ar.

| Tabela | Coluna | Tipo | |
|---|---|---|---|
| `objetos` | `categoria` | text not null default `'endereco'`, CHECK `objetos_categoria_check` (`endereco \| grupo_endereco \| servico \| grupo_servico \| usuario \| grupo_usuario`) | as linhas anteriores ficam `endereco` (inclusive os addrgrp antigos; a próxima importação corrige) |
| `objetos` | `espaco` | text, **gerada** (stored) | espaço de nomes do FortiOS: `endereco` (endereco + grupo_endereco), `servico` (servico + grupo_servico), `usuario`, `grupo_usuario` |
| `interfaces` | `tipo` | text not null default `'interface'`, CHECK `interfaces_tipo_check` (`interface \| zona \| sdwan`) | |
| `interfaces` | `membros` | text null, **cifrado** (CHECK `interfaces_membros_cifrado_check`) | JSON de array com as interfaces membro (zona e zona SD-WAN) |
| `localidades` | `regras_nomes` | text null, **cifrado** (CHECK `localidades_regras_nomes_cifrado_check`) | JSON de array com os nomes das regras do firewall; null = nenhum no arquivo |
| `localidades` | `importado_em` | timestamptz null | última importação pela T0 |
| `tasks` | `protocolo` | text null, **cifrado** (CHECK `tasks_protocolo_cifrado_check`) | pedido de serviço (fase 3) |

- Índice único `objetos_empresa_localidade_espaco_nome_hash_key (empresa, localidade, espaco, nome_hash) where nome_hash is not null`;
  sai o `objetos_empresa_localidade_nome_hash_key` (010). Um address e um service com o mesmo nome convivem.
- `tasks_type_check` (NOT VALID, como na 002): `regrafw | ip | fqdn | addressGroup | mac | servico | grupoServico`.

| Função | Faz | Erros |
|---|---|---|
| `importar_config_cifrado` (recriada) | igual à da 011 (mesma assinatura e retorno), com o `on conflict` no índice novo (o código no ar continua importando) | `IS404` |
| `importar_config_t0(p_empresa uuid, p_localidade text, p_interfaces jsonb, p_objetos jsonb, p_regras_nomes text) → jsonb` | numa transação, com a localidade travada: apaga interfaces e objetos de import, mantém os objetos de tarefas `aberto`/`em_andamento`/`aguardando_cliente`, insere interfaces `{ nome, tipo, membros }` e objetos `{ nome, nome_hash, tipo, info, categoria }` (dedup e upsert por `(espaco, nome_hash)`) e grava `regras_nomes` e `importado_em = now()` na localidade. Devolve `{ interfaces, objetos, objetos_de_tarefa_mantidos, importado_em }` | `IS404` |

## Migration 017 `t1` (pendente: rodar antes do deploy da T1)

Uma migration só para as 3 fases da T1 (`docs/deploy-t1.md`). Só aditiva, compatível com o código no ar (o da T0). Nenhuma
função existente é recriada.

| Tabela | Coluna | Tipo | |
|---|---|---|---|
| `objetos` | `categoria` | CHECK `objetos_categoria_check` mais largo: as 6 da 016 + `grupo_perfis \| perfil_ssl \| perfil_av \| perfil_web \| perfil_dns \| perfil_app \| perfil_ips` | perfis de segurança (só o nome; `info` = `flow`/`proxy` em AV e Web Filter, null nos outros). A coluna gerada `espaco` devolve a própria categoria: cada categoria de perfil é o seu espaço de nomes (sem mudar a coluna nem o índice) |
| `localidades` | `ngfw_modo` | text null, CHECK `localidades_ngfw_modo_check` (`profile-based \| policy-based`) | null = ainda não importada com o TXT da T1 |
| `tasks` | `perfis` | text null, **cifrado** (CHECK `tasks_perfis_cifrado_check`) | JSON com os perfis da regra: `{ tipo: 'individual', inspecao, ssl, av?, web?, dns?, app?, ips? }` ou `{ tipo: 'grupo', grupo }`; null = sem perfis |
| `tarefa_mensagens` | `dependencia_tarefa_id` | bigint null, FK `tasks(id) on delete set null` (índice parcial `tarefa_mensagens_dependencia_idx`) | **fase 2**: o chamado referido por um evento `'dependencia'` |
| `tarefa_mensagens` | `evento` | text null, CHECK `tarefa_mensagens_evento_check` (`cancelada \| religada \| desbloqueada` e, desde a 021, `cancelada_cascata`; só com `tipo = 'dependencia'`) | **fase 2**: o texto do evento não é gravado (o front monta a frase com o `numero` e o `nome` do chamado referido) |

- `tarefa_mensagens_tipo_check`: `'mensagem' | 'status' | 'responsavel' | 'dependencia'`.
- Tabela nova **`tarefa_dependencias`** (fase 2; RLS ligado, sem policies): `id` bigint identity, `created_at`, `tarefa_id` bigint
  not null → `tasks(id) on delete cascade` (o chamado bloqueado), `depende_de` bigint not null → `tasks(id) on delete restrict`
  (o chamado do objeto), `unique (tarefa_id, depende_de)` (`tarefa_dependencias_unica`), `check (tarefa_id <> depende_de)`, índices
  `tarefa_dependencias_tarefa_idx` e `tarefa_dependencias_depende_de_idx`.

| Função | Faz | Erros |
|---|---|---|
| `importar_config_t1(p_empresa uuid, p_localidade text, p_interfaces jsonb, p_objetos jsonb, p_regras_nomes text, p_ngfw_modo text) → jsonb` | a `importar_config_t0`, com o mesmo retorno, gravando também `localidades.ngfw_modo` (vazio/null = `profile-based`). A da T0 continua (o código no ar a chama) | `IS404` |

## Migration 018 `dependencias` (pendente: rodar antes do deploy da T1 fase 2)

Só funções (nenhuma coluna nem tabela; a estrutura veio na 017). Compatível com o código no ar: ele não grava dependências, então
a `mudar_status_chamado` recriada se comporta como a da 014 (o retorno só ganha chaves).

| Função | Faz | Erros |
|---|---|---|
| `criar_chamado(p_empresa uuid, p_tarefa jsonb, p_depende_de bigint[], p_objeto jsonb) → jsonb` (nova) | numa transação: insere o chamado (linha já cifrada pelo servidor; `empresa_destino_uuid` tem que ser `p_empresa`), as dependências confirmadas no banco (mesma Administradora e localidade, chamado `aberto`/`em_andamento`/`aguardando_cliente`, travados `for share`), o objeto no inventário (`origem 'tarefa'`, `tarefa_id` = o novo) e a religação (dependências de chamados não concluídos nem cancelados que apontavam para um chamado **cancelado** com o mesmo nome sem diferenciar maiúsculas, mesmo espaço e localidade passam para o novo; evento `religada`; `aguardando_cliente` → `em_andamento` com evento automático). Devolve `{ id, numero, dependencias, religadas }` | `IS422` (outra Administradora), `23505` (objeto repetido no espaço) |
| `mudar_status_chamado` (recriada, mesma assinatura) | como na 014 e: `concluido` com dependência não concluída = `IS409`; `concluido` = evento `desbloqueada` nos dependentes abertos que ficaram sem pendência (retorno `desbloqueados`); `cancelado` = dependentes `aberto`/`em_andamento` → `aguardando_cliente` (evento automático) e evento `cancelada` em todo dependente aberto (retorno `afetados`) | `IS404`, `IS409`, `IS422` |

## Migration 020 `marcador_auditoria` (pendente: rodar antes do deploy da auditoria)

Só funções (nenhuma coluna nem tabela). Compatível com o código no ar: ele não manda `numero` em `p_tarefa`, e o trigger
`tasks_atribuir_numero` da 011 continua numerando como antes. O trigger, `tarefas_numeracao` e o índice único
`tasks_destino_numero_key` não mudam.

| Função | Faz | Erros |
|---|---|---|
| `reservar_numero_chamado(p_empresa uuid) → integer` (nova) | o mesmo upsert do trigger em `tarefas_numeracao` (`ultimo + 1`) e devolve o número. O servidor reserva depois de toda validação e antes de gerar o script com o marcador `ISendIt#<nº>`. Reserva sem chamado (o `criar_chamado` falhou depois) = buraco na sequência, como os de chamados apagados | `IS422` (empresa nula) |
| `criar_chamado` (recriada a partir da 019, mesma assinatura e retorno) | o insert grava `numero` de `p_tarefa`: preenchido, tem que ser `> 0` e `<=` o `ultimo` da empresa (reservado por ela); null = o trigger numera | `IS422` (outra Administradora ou número não reservado), `23505` (objeto repetido no espaço ou número repetido, `tasks_destino_numero_key`) |

## Migration 021 `cancelamento_cascata` (pendente: rodar LOGO ANTES do deploy da auditoria fase 2)

Nenhuma coluna nem tabela. Entre a migration e o deploy, o código no ar já cancela em cascata (é o banco), mas sem o e-mail
novo (e `afetados` vem vazio, então também sem o aviso antigo de `aguardando_cliente`). Nenhum chamado existente muda: os que
já estão em `aguardando_cliente` por um objeto cancelado antes dela ficam assim (prévia 2 da migration) e a religação continua
valendo para eles.

| Objeto | Faz | Erros |
|---|---|---|
| CHECK `tarefa_mensagens_evento_check` (recriado, `not valid` + `validate`) | `evento in ('cancelada', 'cancelada_cascata', 'religada', 'desbloqueada')`, só com `tipo = 'dependencia'` | |
| `dependentes_em_cascata(p_tarefa bigint) → table (id bigint, numero integer, nome text, type text, status text, via bigint)` (nova, `stable`) | CTE recursiva sobre `tarefa_dependencias`: os dependentes diretos e indiretos de `p_tarefa` que estão `aberto`/`em_andamento`/`aguardando_cliente` (concluído e cancelado param a cadeia), sem repetição (`union`). `via` = o chamado da cadeia (ou `p_tarefa`) do qual cada um depende direto; o de menor `numero` se forem vários. Ordem por `numero`. Usada pelo `tasks.get` (`cascata`) e pelo cancelamento | |
| `mudar_status_chamado` (recriada a partir da 018, mesma assinatura) | o bloco "cancelado → dependentes em `aguardando_cliente`" saiu. Com `cancelado` e o status mudando: trava os chamados de `dependentes_em_cascata` em ordem de `id` (`for update`), e cada um ainda aberto vira `cancelado`, perde os objetos `origem 'tarefa'` dele na Administradora, ganha **um** evento `'dependencia'`/`'cancelada_cascata'` (`automatico`, `dependencia_tarefa_id` = `via`, autor = quem cancelou, sem texto) e a conversa fica nova para o outro lado (`ultima_msg_papel`/`lida_<papel>_em` de quem cancelou). Retorno ganha `cancelados_em_cascata: [{ id, numero, nome, type, status_anterior, via, via_numero, via_nome, responsavel_usuario, empresa_origem_uuid, empresa_destino_uuid }]`; `afetados` continua, sempre `[]` | `IS404`, `IS409`, `IS422` |

## Migration 022 `seguranca` (aplicada em 27/12/2026)

Roteiro em `docs/deploy-seguranca.md`. Só aditiva. Vale para as duas fases da segurança.

- `usuarios`: `mfa_segredo` (text null, **cifrado**, CHECK `like 'enc:v%'`), `mfa_ativado_em` (timestamptz null = desligada; CHECK:
  ativa exige segredo) e `mfa_ultimo_passo` (bigint null, o último intervalo de 30 s aceito).
- `usuario_mfa_codigos`: `usuario_id` → `usuarios` cascade, `codigo_hash` (SHA-256 em hex), `usado_em`; unique
  `(usuario_id, codigo_hash)`.
- `tentativas_acesso`: `chave` (PK; HMAC de e-mail/IP ou id do usuário, nunca em claro), `total`, `expira_em` (janela fixa).
- `eventos_seguranca`: `usuario_id` → `usuarios` cascade, `tipo` (CHECK: `login`, `senha_alterada`, `senha_redefinida`,
  `sessoes_encerradas` e os `mfa_*`), `navegador` (até 60), `pais` (2 letras), `created_at`. Sem IP. 90 dias. Índice
  `(usuario_id, id desc)`.
- As 3 tabelas com RLS ligado e sem policies.
- Funções (`security invoker`, execute só para `service_role`): `registrar_tentativas(jsonb)`, `liberar_tentativas(text[], text[])`,
  `registrar_evento_seguranca(uuid, text, text, text)`, `mfa_ativar`, `mfa_desativar`, `mfa_trocar_codigos`.

## Migration 023 `nat` (pendente: rodar antes do deploy do NAT)

Roteiro em `docs/deploy-nat.md`. Compatível com o código no ar.

- `objetos`: `categoria` aceita também `vip`, `grupo_vip` e `ippool`. `espaco` (gerada) recriada: `vip` e `grupo_vip` no espaço
  `endereco`; `ippool` no dele. O índice único `(empresa, localidade, espaco, nome_hash)` sai e volta igual.
- `localidades.central_nat`: boolean null. `true` = Central NAT ligado; `false` = importada com o TXT novo, desligado; null = não
  se sabe (ainda não importada com os comandos novos).
- `tasks.nat_info`: text null, **cifrado** (CHECK `tasks_nat_info_cifrado_check`). Regra: `{ pool }`; VIP: `{ extip, mappedip,
  extintf, portforward, protocolo, extport, mappedport }`; IP pool: `{ tipo, inicio, fim }`. Regra em firewall com Central NAT:
  `tasks.nat` null.
- `tasks_type_check`: + `vip`, `ippool` (NOT VALID, como antes).
- Funções: `importar_config_nat` (a `importar_config_t1` + `p_central_nat` e o espaço dos VIPs) e `criar_chamado` recriada (grava
  `nat_info`; a religação conhece VIP e IP pool). A `importar_config_t1` continua.

## Migration 024 `vpn` (pendente: rodar antes do teste e do deploy da T2)

Roteiro em `docs/deploy-t2.md`. Compatível com o código no ar. Vale para as 4 fases da T2.

- `interfaces`: `tipo` aceita `vpn`; `origem` (`import` | `tarefa`, padrão `import`); `tarefa_id` (FK `tasks`, `on delete set null`);
  `detalhes` text null, **cifrado**, só nas zonas SD-WAN. Único parcial `(empresa, localidade, lower(nome))` com `origem = 'tarefa'`.
- `localidades.vpn_nomes`: text null, **cifrado** (null = ainda não importada desde a T2).
- `tasks.vpn_info`: text null, **cifrado**; `tasks_type_check`: + `vpn`. Nenhuma coluna guarda a chave pré-compartilhada
  (`tasks.script` tem a linha pendente). JSON de `vpn_info`: `{ v, wan: { interface, zona, ip }, peer, interfaceLocal, servicos,
  gerarRegras, redesLocais, redesRemotas, cidrLocais, cidrRemotas, ike, dpd, seletores, fase1, fase2 }`.
- Funções: `importar_config_vpn` (a `importar_config_nat` + `p_vpn_nomes`, `detalhes` e os túneis de chamados abertos mantidos);
  `criar_chamado` recriada (grava `vpn_info` e, em `vpn`, o túnel em `interfaces`; 23505 se repetido); `mudar_status_chamado`
  recriada (cancelar também tira o túnel, inclusive dos cancelados em cascata).

## Migration 025 `pedir_com_ia` (pendente: rodar antes do teste e do deploy do Pedir com IA)

Compatível com o código no ar. Vale para as 3 fases. Roteiro: `docs/deploy-ia.md`.

- `empresas`: `ia_ativa` (boolean, padrão false), `ia_ativada_em`, `ia_ativada_por` (FK `usuarios`, `on delete set null`).
- `tasks`: `criada_com_ia` (boolean, padrão false) e `ia_pedido` (text null, **cifrado**, CHECK).
- `ia_conversas` (`id` uuid; `conteudo` **cifrado**; contadores de mensagens e tokens) e `ia_apelidos` (`termo` e `alvo`
  **cifrados**, `termo_hash`, `tipo`): só a `service_role` acessa.
- Funções: `limpar_conversas_ia`; `criar_chamado` recriada (grava `criada_com_ia` e `ia_pedido`).
