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
