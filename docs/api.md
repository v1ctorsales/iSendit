# API (`/api`): mapa completo

Reescrito na **backend fase 1** e atualizado na **fase 2** (dados, integridade e performance). A versão anterior
(12 funções sem autenticação) está no histórico do git.

## Estrutura

- **`/api`**: 5 Vercel Serverless Functions, uma por recurso (o plano Hobby aceita até 12 arquivos; sobram 7).
  Cada arquivo só liga as ações ao `defineEndpoint`.
- **`/server`**: código compartilhado (fica fora de `/api`, então não vira função).
- **`supabase/migrations/`**: SQL versionado (índices, constraints, colunas, funções). Aplicado à mão no SQL Editor;
  ver `docs/dados.md`. `supabase/sql/pos-deploy-rls.sql` só depois do deploy.

```
api/
  account.js       login | forgotPassword | validateResetToken (alias validateToken) | setNewPassword | me | regiao | updatePreferencias
  tasks.js         list | get | createRegra | createObjeto | updateStatus | delete
  localidades.js   list | create | rename | delete | import
  interfaces.js    list | create | rename | delete
  objetos.js       list
server/
  env.js           variáveis de ambiente (validadas no carregamento)
  supabase.js      cliente único com a service role + falhaNoBanco()
  http.js          HttpError + defineEndpoint({ actions }) (lê X-Idioma)
  i18n.js          mensagens e e-mails em pt-BR e en: msg, bloco, m (marcador zod), traduzir
  auth.js          tokens de sessão (8h) e de reset (30 min, uso único)
  empresa.js       empresaDona(sessao)
  mailer.js        enviarEmail() pela API do Resend (fetch, devolve { id }), escapeHtml()
  segundo-plano.js emSegundoPlano(promessa): waitUntil da Vercel, ou await onde não houver
  validar.js       helpers zod (texto, textoOpcional com { linha }, chave, taskId, STATUS, CONTROLE)
  net.js           cidrToMask
  fortios/script.js   buildPolicyScript, buildObjetoScript (texto puro), escapeFortiValue, separarLista, cleanAlias
  fortios/parser.js   parseFortigateConfig(texto) → { zonas, interfaces, objetos }
  fortios/__fixtures__/script-html-legado.js   gerador HTML antigo, congelado, só para o teste de equivalência
  actions/account.js, actions/tasks.js, actions/rede.js   as ações de cada endpoint
  test/            Supabase falso em memória (com as 4 funções SQL em JS) e helper para chamar handlers
```

## Contrato comum (`defineEndpoint`)

- Só `POST` (405 nos outros) com `Content-Type: application/json` (415). Toda resposta tem `Cache-Control: no-store`.
- Corpo: `{ "type": "<ação>", ...campos }`. `type` desconhecido: 400 `Ação desconhecida`.
- Ações autenticadas exigem `Authorization: Bearer <token de sessão>`. Sem token, token expirado, inválido ou de formato antigo (sem `purpose`): **401**.
- `papeis` da ação: papel da sessão fora da lista = **403**.
- **Idioma:** header `X-Idioma: pt-BR | en` (o front sempre manda o idioma ativo). Ausente ou inválido: pt-BR. Todas as
  mensagens (`message`) saem nele; o `code` nunca muda. Os e-mails não seguem o header: o de tarefa nova vai no idioma salvo
  da Pai, o de reset no idioma salvo da empresa (senão o do header). Ver `docs/i18n.md`.
- Entrada validada com **zod**. Erro = 400 com a primeira mensagem (no idioma do `X-Idioma`). Só os campos do schema chegam à ação: `uuid`, `empresa`, `empresaPai`, `destinataria`, `empresa_destino_uuid`, `status` etc. **são descartados**. O tenant sempre vem do token.
- Erros esperados: `{ message, code }` com o status. Erro inesperado: 500 `{ message: 'Erro interno', code: 'interno', requestId }`, logado como `[api] <type> falhou (req <id>): <nome>: <mensagem interna>`. A mensagem do Supabase nunca vai para o cliente.
- Variável de ambiente faltando: 500 `Servidor sem configuração` (e o log `[env]` lista os nomes).

### Sessão (`server/auth.js`)

| | Token de sessão | Token de reset |
|---|---|---|
| Payload | `{ sub: uuid, papel: 'pai'\|'filha', pai: uuid\|null, purpose: 'session' }` | `{ sub: uuid, purpose: 'reset' }` |
| Segredo | `JWT_SECRET` | `JWT_SECRET + hash atual da senha` |
| Validade | 8h | 30 min, e morre quando a senha muda (uso único) |

Um token de um tipo nunca é aceito no lugar do outro (assinaturas e `purpose` diferentes). Corrige S6.

`empresaDona(sessao)`: `sub` para Pai, `pai` para Filha (dona de localidades, interfaces e objetos). Filha sem Pai = 403.

### Códigos (`code`) usados

`metodo` 405 · `content_type` 415 · `json_invalido` 400 · `acao_desconhecida` 400 · `validacao` 400 · `sem_token` 401 · `sessao_invalida` 401 · `papel` 403 · `sem_pai` 403 · `login_invalido` 401 · `reset_invalido` 400 · `nao_encontrada` 404 · `duplicado` 409 · `arquivo_grande` 413 · `vazio` 400 · `configuracao` 500 · `interno` 500.

Erros das funções SQL: o SQLSTATE `IS404` vira 404 `nao_encontrada`, e `IS409` ou `23505` (UNIQUE) viram 409 `duplicado`.
Qualquer outro erro do banco vira 500 sem detalhe.

---

## `POST /api/account`

| `type` | Papéis | Entrada | Saída | Erros |
|---|---|---|---|---|
| `login` | público | `{ username, password }` (username = e-mail) | `{ success: true, token, uuid, destinataria, empresaPai_uuid, nome, idioma }` (`idioma`: `'pt-BR' \| 'en' \| null`) | 401 `Usuário ou senha incorretos` (mesma mensagem para e-mail e senha; compara com um hash falso quando o e-mail não existe) |
| `forgotPassword` | público | `{ email }` | sempre 200 `{ message }` genérica, **mesmo se o e-mail falhar** (a falha só vai para o log) | 400 validação |
| `validateResetToken` / `validateToken` | público | `{ token }` | `{ valid: boolean }` | |
| `setNewPassword` | público | `{ token, newPassword }` (6 a 200 caracteres, a mesma regra do front) | `{ message }` | 400 `reset_invalido` (inválido, expirado, já usado ou token de login) |
| `regiao` | público | (nada) | `{ pais }`: o header `x-vercel-ip-country` da Vercel (ISO 3166-1, duas letras maiúsculas) ou `null` se ausente ou fora do formato (no `vercel dev` e nos testes o header não existe). Só serve para o site escolher a moeda (BR = BRL, resto = USD) e o idioma padrão; ver `docs/i18n.md`. | |
| `me` | pai, filha | (nada) | `{ uuid, nome, email, papel, idioma, pai: { nome, email } \| null, filhas: [{ nome, email }] }` (filhas só para Pai) | 404 se a empresa sumiu |
| `updatePreferencias` | pai, filha | `{ idioma: 'pt-BR' \| 'en' \| null }` (`null` = automático) | `{ idioma, message }` (message no idioma novo; com `null`, no da requisição) | 400 `validacao` com outro valor. Grava **só** em `empresas.uuid = sessao.sub`: um `uuid`/`empresa` no body é descartado |

O e-mail de recuperação leva `${NEXT_PUBLIC_BASE_URL}/reset-password?token=…`.

## `POST /api/tasks`

| `type` | Papéis | Entrada | Saída |
|---|---|---|---|
| `list` | pai, filha | `{ status?, busca?, cursor?, limite? }` | `{ tasks, nextCursor, counts? }` (detalhes abaixo). Sem tarefas: `tasks: []` (B3). |
| `get` | pai, filha | `{ taskId }` | `{ task }` com as colunas do detalhe. A Pai recebe também `script` e `script_formato`; a Filha não recebe nenhum dos dois, nem `autor` ou os uuids. De outra empresa: 404. |
| `createRegra` | filha | `{ nomeRegra, porta, interfaceOrigem, interfaceDestino, objetoorigem, objetodestino, objetouser?, objetogrupo?, desc?, obs?, action: accept\|deny, localidade, nat?: enable\|disable }` (listas como `"a,b"`) | `{ message, taskId }` |
| `createObjeto` | filha | `{ formType: ip\|fqdn\|addressGroup, nomeObj, localidade, ip?, masc?, fqdn?, membros?, desc?, obs? }`. `ip` + `masc` (`/0`-`/32`) obrigatórios só para `ip`; `fqdn` para `fqdn`; `membros` (`"a, b"`) para `addressGroup`. | `{ message, taskId }`; 409 se já existe objeto com o nome na localidade |
| `updateStatus` | pai | `{ taskId, status: aberto\|em_andamento\|concluido\|cancelado }` | `{ message, task: { id, status } }`; 404 se não for da Pai (S2). `cancelado` também remove o objeto criado pela tarefa (abaixo). |
| `delete` | pai | `{ taskId }` | `{ message }`; 404 se não for da Pai. O front não usa. |

### `list`: paginação, filtros e contagens (B19)

- Ordem `created_at desc, id desc`. Pai: `empresa_destino_uuid = sub`; Filha: `empresa_origem_uuid = sub`.
- Colunas: Pai `id, created_at, type, nome, localidade, status, empresa_origem`; Filha sem `empresa_origem`. **Nunca `script`.**
- `limite`: padrão 20, de 1 a 50 (400 fora disso).
- `status`: um dos 4 status (400 se outro).
- `busca`: até 100 caracteres, sem quebra de linha. `ilike` em `nome`, `localidade` e, só para a Pai, `empresa_origem`.
  `%`, `_` e `\` são escapados (a busca é literal). O valor vai entre aspas no filtro do PostgREST, então aspas,
  vírgulas e parênteses não quebram a consulta. Exceção conhecida: o PostgREST trata `*` como curinga no `ilike`.
- **Keyset**: `nextCursor` é o base64url de `created_at|id` da última tarefa da página, ou `null` na última página.
  A página seguinte manda o mesmo `status`/`busca`/`limite` + `cursor`. Cursor malformado: 400. Empates de
  `created_at` são desempatados pelo `id` (nenhuma tarefa é pulada ou repetida).
- `counts` (`{ aberto, em_andamento, concluido, cancelado, total }`, via `contar_tarefas`) vem **só na primeira página**
  (sem `cursor`) e ignora `status`/`busca`: é para os chips de filtro. Página e contagem rodam em paralelo.

### Criação (regra e objeto)

- Filha e Pai lidas **do banco numa consulta só** (`in('uuid', [sub, pai])`); o destino nunca vem do body (S4). Filha sem
  Pai: 403. Se a Pai do banco não for a do token (o vínculo mudou depois do login): 401 `sessao_invalida`, e o front pede login de novo.
- `createObjeto` checa a duplicidade do nome em paralelo com a busca das empresas.
- `status = 'aberto'`, `autor` = e-mail da Filha logada.
- **Script em texto puro** (`server/fortios/script.js`), gravado com `script_formato = 'texto'`. É o mesmo texto que o admin
  copiava antes (teste de equivalência contra o gerador HTML legado), com estas diferenças de propósito:
  - todo valor entre aspas passa por `escapeFortiValue` (`\` → `\\`, `"` → `\"`): um nome `a"b` gera `set name "a\"b"` (S8);
  - itens vazios de lista são descartados;
  - o script de addrgrp não começa mais com uma linha em branco.
- **Validação dos campos que vão para o script** (400 com mensagem): sem quebra de linha nem caractere de controle
  (`"O nome da regra não pode ter quebra de linha nem caracteres de controle."`). A observação pode ter várias linhas (só vai para o e-mail e a tarefa).
- Limites do FortiOS 7.x: nome de policy até **35** caracteres; nome de address/addrgrp até **79**; comentário de address até **255**
  (o de policy aceita 1023; aqui fica em 1000). O front limita os campos de nome (`maxLength`).
- Regra: `nat` e `acao` gravados como 1/0; `desc` opcional (B8); interfaces sem o sufixo de alias.
- Objeto: `mascara` (smallint) só para IP, `null` nos outros tipos (B9). `membros` gravado normalizado (`a, b`).
- **Objeto no inventário (B14):** entra em `objetos` da Pai já na abertura (para aparecer no autocomplete), com
  `origem = 'tarefa'` e `tarefa_id`. O `info` segue o formato do import (`set member a, b`, `set fqdn "x"`, `set subnet ip máscara`).
  - `updateStatus` para `cancelado` apaga os objetos com aquele `tarefa_id` (da mesma Pai).
  - Voltar de `cancelado` para outro status **não recria** o objeto. Ele volta com o próximo import (se foi aplicado no firewall) ou com uma nova tarefa.
  - O import mantém os objetos de tarefas `aberto`/`em_andamento` e apaga os de tarefas concluídas ou canceladas (o import é a verdade do firewall).
- **E-mail fora do caminho crítico (B11):** a tarefa é gravada, a resposta sai e o e-mail é enviado com `waitUntil` de `@vercel/functions`
  (`server/segundo-plano.js`; onde não há `waitUntil`, como testes e Node puro, a função espera o envio). Falha no e-mail só vai para o log
  (`[tasks] createRegra: tarefa gravada, mas o e-mail falhou (validation_error, status 403)`); o usuário sempre vê sucesso. O e-mail leva o script num `<pre>` com `escapeHtml`.

## `POST /api/localidades`

| `type` | Papéis | Entrada | Saída |
|---|---|---|---|
| `list` | pai, filha | (nada) | `[{ nome }]` de `empresaDona` |
| `create` | pai | `{ nome }` | `{ success, message }`; 409 se já existe (UNIQUE `(empresa, nome)` no banco) |
| `rename` | pai | `{ oldName, newName }` | `{ message, interfaces, objetos, tarefas }` (quantas linhas mudaram); 409 se `newName` existe; 404 se `oldName` não existe |
| `delete` | pai | `{ nome }` | `{ success, message, localidades, interfaces, objetos }` |
| `import` | pai | `{ localidade, conteudo }` (texto do arquivo, até 4 MB) | `{ success, message, interfaces: string[], objetos: string[], objetosDeTarefaMantidos }` |

- `rename` chama `renomear_localidade` (uma transação): a localidade, as interfaces, os objetos e as tarefas recebidas pela Pai
  passam para o nome novo (B7). Interfaces/objetos órfãos que já tinham o nome novo (de renomes do código antigo) são apagados antes.
- `delete` chama `excluir_localidade` (uma transação): interfaces, **objetos** e a localidade. As tarefas ficam (histórico com o nome).

`import`:
- 413 acima de 4 MB (o corpo de uma função na Vercel aceita 4,5 MB). O front confere antes de enviar.
- `parseFortigateConfig` (ver abaixo). Nada reconhecível: 400, e nada é apagado.
- **Uma ida ao banco, numa transação** (`importar_config`, B12): confere que a localidade é da empresa logada (404 se não: S3),
  apaga interfaces e objetos de import, mantém os objetos de tarefas abertas, insere tudo com `jsonb_array_elements`.
  Se qualquer passo falhar, nada muda (testado ao vivo: um erro depois dos deletes deixou a localidade intacta).

### Parser (`server/fortios/parser.js`, B13)

Um método só para `config system zone`, `config system interface`, `config firewall address` e `config firewall addrgrp`:
a seção começa na linha que é exatamente o cabeçalho e termina no `end` do mesmo nível (sub-blocos aninhados são contados).
Só `edit`/`next`/`end`/`config` em linha própria contam como estrutura, e uma string entre aspas que atravessa linhas é uma linha só:
"end"/"next" em nomes (`backend-srv`) ou comentários não cortam nada. Nomes aceitam `\"` e `\\`. Interfaces e objetos são
deduplicados por nome (vale o primeiro). Diferenças em relação à fase 1, todas de propósito e testadas:
- zone e addrgrp não são mais cortados no primeiro "end" do texto. Antes, um addrgrp com membro `backend-srv` fazia a seção inteira sumir,
  e uma zona `backend` sumia e os membros viravam interfaces;
- `config firewall address6`/`addrgrp6` não se confundem com `address`/`addrgrp`;
- `edit` dentro de sub-blocos de uma interface não vira interface, e só os `set` do próprio item contam;
- seções repetidas (vários VDOMs) são todas lidas.

O snapshot do config de exemplo da fase 1 não mudou.

## `POST /api/interfaces`

| `type` | Papéis | Entrada | Saída |
|---|---|---|---|
| `list` | pai, filha | `{ localidade }` | `[{ nome, created_at }]` de `empresaDona` (sem `any`/`virtual-wan-link`; o front acrescenta) |
| `create` | pai | `{ localidade, nome }` | `{ success, message }`; 409 se já existe na localidade |
| `rename` | pai | `{ localidade, oldName, newName }` | `{ message }`; 409 duplicado, 404 se não existe |
| `delete` | pai | `{ localidade, nome }` | `{ success, message }` |

## `POST /api/objetos`

| `type` | Papéis | Entrada | Saída |
|---|---|---|---|
| `list` | pai, filha | `{ localidade }` | `[{ nome, info }]` de `empresaDona` (autocomplete) |

---

## Validação de nomes

- Nomes **novos** (`create`, `newName`, campos de tarefa) passam por `trim`.
- Nomes usados para **achar** um registro (`localidade`, `oldName`, `nome` no delete) não passam por `trim` (`chave()` em `server/validar.js`): precisam bater com o banco mesmo com espaços legados.
- Campos que vão para o script FortiOS: `texto(..., { linha: true })` recusa quebra de linha e caracteres de controle.
- Tamanhos máximos: nome de policy 35, nome de objeto 79, outros nomes 200, listas 4000, descrição 1000 (regra) ou 255 (objeto), observação 4000, e-mail 254, senha 200, FQDN 255, busca 100.

## Front

`src/lib/api.js`: `api(endpoint, type, payload, { fallback, auth = true, signal })`, o único `fetch` do front. Manda o `Bearer` do `localStorage.authToken`; em 401 de chamada autenticada dispara `auth:expired`, e o `AuthContext` faz logout e mostra "Sua sessão expirou. Entre novamente.". Chamada autenticada sem token no storage (sessão já encerrada) nem vai ao servidor: lança 401 `sem_token` local, sem disparar o evento de novo. Erros lançam `Error` com `message`, `status` e `code`.

As telas não chamam `api()` direto: tudo passa pelo TanStack Query (`queries.js`/`mutations.js` de cada feature; ver `docs/frontend.md`, "Camada de dados").
A backend fase 3 não mudou nenhum contrato da API.

`ScriptBlock` recebe `formato` (`tasks.script_formato`): `'html'` passa por `scriptToText` (tarefas antigas), `'texto'` é exibido e copiado como está.
A lista de tarefas usa `tasks.list` paginada (`useInfiniteQuery` sobre `nextCursor`), com filtro de status e busca no servidor e os chips pelas `counts`.

## Testes (`npm test`)

Vitest, ambiente `node`, só `server/**/*.test.js`, variáveis falsas em `vitest.config.mjs`:
- `fortios/script.test.js`: snapshots do gerador HTML legado (congelado), **equivalência** `buildPolicyScript(dto) === scriptToText(HTML legado)` em todos os casos, escape (S8).
- `fortios/parser.test.js`: snapshot do config de exemplo (inalterado desde a fase 1) e os casos do B13 (`backend-srv`, "end"/"next" em nomes e comentários de várias linhas, aspas escapadas, `set member` em várias linhas, iprange, seções ausentes, address6, sub-blocos, VDOMs, CRLF).
- `auth.test.js`: sessão x reset, expiração, reset morre após troca de senha.
- `http.test.js`: 405, 415, 400, 401, 403, 409, 500 sem vazar detalhe, `no-store`.
- `segundo-plano.test.js`: com `waitUntil` a resposta não espera o e-mail; sem ele, espera.
- `actions/endpoints.test.js`: os 5 endpoints com Supabase falso: isolamento entre duas Pais, papéis, S2-S8, B3, B7-B9, B12, B14, B19 (paginação sem pular nem repetir, busca literal, contagens), uma consulta de empresas, e-mail escapado.

As funções SQL são reimplementadas em JS no Supabase falso. As de verdade foram testadas ao vivo (conta Pai, localidade de teste
apagada no fim): paginação com timestamps reais, busca com aspas e vírgulas, UNIQUE, `renomear_localidade`, `excluir_localidade`,
`importar_config` (inclusive a falha no meio sem perder dados). Roteiro manual no fim da fase 2 (`docs/problemas-e-plano.md`).
