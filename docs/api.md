# API (`/api/*.js`): mapa completo

Cada arquivo em `/api` é uma **Vercel Serverless Function** (Node). A rota é `/api/<nomeDoArquivo>`.
Todos seguem o mesmo esqueleto:

```js
import { createClient } from '@supabase/supabase-js';
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
export default async function nome(req, res) {
  if (req.method === 'POST') { ... } else { res.status(405).json({ message: 'Método não permitido' }); }
}
```

Regras que valem para **todas** as rotas hoje:
- **Nenhuma** verifica o JWT, sessão ou papel. O tenant vem do body ou da query (`uuid`, `empresa`, `empresaPai`).
- Não há validação de schema. Os campos são desestruturados direto de `req.body`.
- O cliente Supabase é recriado em cada arquivo, sempre com a **anon key**.
- Erros vão para `console.error` e voltam como `{ message }` (às vezes com `error: error.message` ou `detalhes`, o que vaza detalhes internos).
- Corpo JSON, exceto o import (multipart).

Legenda das tabelas: **R** = lê, **W** = insere, **U** = atualiza, **D** = apaga.

---

## Índice

| Rota | Método | Ações | Tabelas | Chamado por |
|---|---|---|---|---|
| `handleAccount` | POST | `login`, `forgetPassword`, `validateToken`, `setNewPassword` | empresas R/U | `AuthContext.login`, `PageLogin.handleForgotPassword`, `ResetPassword` |
| `sendFormFW` | POST | cria tarefa de regra + e-mail | empresas R, tasks W | `FormRegraFW.sendFormDataComponent` |
| `sendFormData` | POST | cria tarefa de objeto + objeto + e-mail | empresas R, objetos R/W, tasks W | `Form.sendFormDataComponent` (a interna) |
| `getTasks` | POST | lista/detalhe das tarefas **enviadas** | tasks R | `PageSeeAllTasks` |
| `getTasksDestinataria` | POST | lista/detalhe das tarefas **recebidas** | tasks R | `PageSeeAllTasksRecebidas` |
| `updateOrDeleteTask` | POST | `update` (status) / `delete` | tasks U/D | `PageSeeAllTasksRecebidas.handleStatusChange` (só `update`) |
| `getEmpresaInfo` | POST | dados da empresa, pai e filhas | empresas R | `Informacoes` |
| `getInterfaceOuLocalidade` | GET | lista localidades ou interfaces | localidades R, interfaces R | `Form`, `FormRegraFW`, `EditableInterfaces`, `EditableLocalidades`, `ImportarDados` |
| `getInterfaceOuLocalidade` | POST multipart | **importa config FortiGate** | interfaces D/W, objetos D/W | `ImportarDados.handleEditClick` |
| `sendNewInterfaceOuLocalidade` | POST | cria localidade/interface | localidades W, interfaces W | `EditableLocalidades.handleAddClick`, `EditableInterfaces.handleAddClick` |
| `updateInterfaceOuLocalidade` | POST | renomeia localidade/interface | localidades R/U, interfaces R/U | `EditableLocalidades.handleSaveClick`, `EditableInterfaces.handleSaveClick` |
| `deleteInterfaceOuLocalidade` | POST | apaga localidade (+ interfaces) / interface | localidades D, interfaces D | `EditableLocalidades.handleDeleteClick`, `EditableInterfaces.handleDeleteClick` |
| `handleObjects` | GET | lista objetos de uma localidade | objetos R | `Form` (membros do address group), `FormRegraFW` (origem/destino) |
| ~~`getLastImportDate`~~ | GET | **não existe** | (nenhuma) | `ImportarDados` (falha em silêncio) |

---

## `api/handleAccount.js` (168 linhas)

Handler único `handleAccount(req, res)` (l.21), que despacha pelo campo `action` do body. Desestrutura `{ action, email, token, newPassword, username, password }` **antes** de checar o método.

Módulo: `JWT_SECRET`, `BASE_URL = NEXT_PUBLIC_BASE_URL`, `EMAIL`/`EMAIL_PW` (as variáveis se chamam `supabaseEmail`/`supabaseEmailPw`, mas são do Gmail).

| `action` (linha) | Entrada | O que faz | Saída |
|---|---|---|---|
| `validateToken` (l.28) | `token` | `jwt.verify(token, JWT_SECRET)` | 200 `{valid:true}` / 400 `{valid:false}` |
| `forgetPassword` (l.38) | `email` | Busca `empresas.email`. Se não existe, responde 200 com mensagem genérica (bom: não enumera). Se existe, assina `jwt.sign({email}, JWT_SECRET, {expiresIn:'30m'})` e envia e-mail (Gmail via nodemailer) com o link `${BASE_URL}/reset-password?token=...`. | 200 / 500 se o e-mail falhar (aí enumera) |
| `setNewPassword` (l.80) | `token`, `newPassword` | Verifica o JWT, pega `decoded.email`, confere se existe, faz `bcrypt.hash(newPassword, 10)` e um `update empresas.senha` | 200 / 400 / 500 |
| `login` (l.115) | `username` (= e-mail), `password` | `select uuid,email,destinataria,senha,empresaPai_uuid` por e-mail, `bcrypt.compare`, depois `jwt.sign({userId,email,destinataria,empresaPai}, 1h)` | 200 `{success, token, uuid, destinataria, empresaPai_uuid}` / 401 / 500 |
| (outra) | | | 400 `Ação desconhecida` |

Problemas específicos:
- `console.log` do usuário consultado (**inclui o hash `senha`**) e do **JWT gerado**.
- O token de reset e o de login usam o mesmo segredo, e nenhum dos dois tem claim de propósito. Um JWT de login tem `email`, então **serve como token de reset**.
- O token de reset é reutilizável até expirar. `newPassword` não é validado no servidor.
- `sendMail` é usado com callback (`return transporter.sendMail(opts, cb)`), um padrão frágil em serverless.
- Não há rate limit nem lockout.

---

## `api/sendFormFW.js` (211 linhas): cria tarefa de REGRA

Handler `sendFormFW(req, res)` (l.13).

**Body** (enviado por `FormRegraFW`):
`{ uuid, empresaPai, regrafw:"regrafw", nomeRegra, porta, interfaceOrigem, interfaceDestino, objetoorigem, objetodestino, objetouser, objetogrupo, desc, obs, action:"accept"|"deny", localidade, nat:"enable"|"disable", status:"aberto" }`.
Os campos de lista chegam como **string separada por vírgula**.

Funções internas:
- `cleanAlias(str)` (l.17): remove o sufixo ` (alias: X)` do nome da interface.
- `formatMultipleValues(value)` (l.68): `"a,b"` vira `<span style='color:#FFB86C'>"a"</span> <span ...>"b"</span>`.

Passos:
1. Valida apenas `localidade` (400).
2. `natBinary = nat === 'enable' ? 1 : 0`.
3. Lê `empresas` (nome, empresaPai_uuid) da filha `uuid`. Se houver pai, lê `empresas` (nome, email) da pai.
4. Monta `firewallScript` (l.79-110) **em HTML** (`&nbsp;` para indentar, `<span>` para cor):
   ```
   config firewall policy
       edit 0
       set name "<nomeRegra>"
       set srcintf "<ifaceOrigem>"
       set dstintf "<ifaceDestino>"
       set action "accept|deny"
       set srcaddr "<o1>" "<o2>"
       set dstaddr "<d1>"
       set schedule "always"
       set service "<P1>" "<P2>"
       [set groups ...]   se objetogrupo
       [set users ...]    se objetouser
       [set nat "enable|disable"]  só se action === accept
       [set comment "<desc>"]      se desc
   next
   end
   ```
5. `insert tasks` com: `status, autor:'victor@teste.com' (FIXO), nome, descricao, observacao, type:regrafw, porta, nat(0/1), interface_origem, interface_destino, objeto_origem, objeto_destino, user, grupo, acao(1/0), localidade, empresa_origem, empresa_destino, empresa_origem_uuid:uuid, empresa_destino_uuid:empresaPai (DO BODY), script`.
6. Envia e-mail para `empresaPaiEmail` com o script num `<pre>` e uma lista de campos (tudo interpolado sem escape).
7. 200 só depois do e-mail. Se o e-mail falhar, retorna 500, **mas a tarefa já foi gravada**.

Bugs: `desc.trim()` quebra se `desc` for `undefined` (l.103); o destino vem do cliente; nenhum valor é escapado (aspas ou quebra de linha injetam comandos no script; HTML injeta no e-mail e no modal); o mesmo transporter e a mesma busca filha→pai estão duplicados em `sendFormData`.

---

## `api/sendFormData.js` (283 linhas): cria tarefa de OBJETO

Handler `sendFormData(req, res)` (l.13).

**Body** (de `Form`): `{ uuid, formType:"ip"|"fqdn"|"addressGroup", nomeObj, ip, masc:"/24", desc, obs, fqdn, membros:"a, b", localidade, empresa_destino_uuid (ignorado), status:"aberto" }`.

Funções internas:
- `cidrToMask(cidr)` (l.24): `"/24"` vira `"255.255.255.0"`. Retorna `null` fora de 0-32.

Passos:
1. 400 se faltar `uuid`.
2. Lê a filha (nome, empresaPai_uuid) e a pai (nome, email). Aqui o destino vem do banco, não do body (melhor que `sendFormFW`).
3. **Checa duplicidade** em `objetos` (`localidade`, `empresa = empresaPai_uuid`, `nome`) com `maybeSingle()`. Se existe, 409 `Já existe um objeto com esse nome nesta localidade`. A mensagem do caminho de erro (l.80) está trocada: diz "já existe" quando é erro de consulta.
4. Monta o `script` em HTML:
   - `fqdn`: `config firewall address / edit "n" / set type fqdn / set fqdn "x" / [set comment] / next / end`
   - `addressGroup`: `config firewall addrgrp / edit "n" / set member "a" "b" / [set comment] / next / end` (começa com `\n`)
   - `ip`: `config firewall address / edit "n" / set subnet "ip/prefixo" / [set comment] / next / end`
5. `masc.replace('/', '')` roda **para qualquer tipo** (quebra se `masc` vier vazio).
6. `insert tasks` (`autor` fixo `'victor@teste.com'`, `mascara` sem `/`, `empresa_destino_uuid` vindo do banco).
7. **Insere também em `objetos`** (empresa = pai), para o objeto aparecer no autocomplete **antes de ser aplicado**:
   - ip: `info = "set subnet <ip> <mascaraDecimal>"`
   - fqdn: `info = 'set fqdn "<fqdn>"'`
   - addressGroup: `info = 'set member "<a, b>"'`, `tipo = 'origem/destino'`. **Formato diferente** do import, que grava `set member a, b`.
   - Erros aqui são só logados.
8. Envia o e-mail e responde 200 no callback.

---

## `api/getTasks.js` (58 linhas): tarefas ENVIADAS (filha)

`getTasks(req, res)` (l.8). Body `{ uuid, taskId? }`.
- Sem `taskId`: `select id, created_at, type, nome, localidade, status where empresa_origem_uuid = uuid order created_at desc limit 10`, respondendo `{ tasks }`.
- Com `taskId`: `select * where id = taskId and empresa_origem_uuid = uuid single`, respondendo `{ task }`. Inclui `script` (o front apaga antes de exibir).
- Lista vazia vira **404**, que o front trata como erro. Erro de banco vira 500 com `error.message`.

## `api/getTasksDestinataria.js` (58 linhas): tarefas RECEBIDAS (pai)

Igual a `getTasks`, mas filtrando por `empresa_destino_uuid`. A lista inclui `descricao, observacao, empresa_origem`. Os mesmos 404 e `limit 10`.

## `api/updateOrDeleteTask.js` (52 linhas)

`updateOrDeleteTask(req, res)` (l.7). Body `{ type:'update'|'delete', status?, taskId }`.
- `update`: `update tasks set status where id = taskId`.
- `delete`: `delete tasks where id = taskId` (o front não usa).
- **Não recebe nem verifica a empresa.** Qualquer um muda ou apaga qualquer tarefa. O `status` não é validado contra a lista permitida.

## `api/getEmpresaInfo.js` (96 linhas)

`getEmpresaInfo(req, res)` (l.8). Body `{ uuid, destinataria }`. **O papel vem do cliente.**
- `destinataria === true` (pai): filhas (`nome, email where empresaPai_uuid = uuid`) e a própria pai. Retorna `{ paiNome, paiEmail, empresasFilhas }`.
- `destinataria === false` (filha): filha (`empresaPai_uuid, nome, email`) e, se houver, a pai. Retorna `{ nome, email, paiNome, paiEmail }`.
- Outro valor: 400.

---

## `api/getInterfaceOuLocalidade.js` (489 linhas): listagem **e** importação

`export const config = { api: { bodyParser: false } }` (necessário para o `formidable`, e afeta também o GET).

### GET (l.440): listagem
Query `?type=localidades|interfaces&empresa=<uuid>[&localidade=<nome>]`.
- `localidades`: `select nome from localidades where empresa`.
- `interfaces`: `select nome, created_at from interfaces where localidade and empresa` (400 sem `localidade`).
- Retorna o array cru.

### POST (l.17): importação de config FortiGate
Multipart: `action=import`, `localidade`, `empresa`, `file` (.txt). Todo o processamento roda **dentro do callback** `form.parse(req, async (err, fields, files) => {...})`. A checagem de `action` vem **antes** de checar `err`.

Pipeline (o texto é normalizado para `\n`):
1. **Zonas** (l.52): regex `/config system zone([\s\S]*?)end/`. Cada `edit "X"` vira zona. As interfaces em `set interface "a" "b"` entram em `interfacesToExclude` (membros de zona não são importados).
2. **Interfaces**: `extractInterfaceBlock(content)` (l.80) é uma máquina de estados que acha `config system interface` e conta a profundidade de `config`/`end` aninhados (sub-blocos `config ipv6`, etc.). Ela é chamada **duas vezes** (l.106 e l.111, com shadowing de `sectionContent`). Depois, um laço por linhas: `edit "nome"` … `next` → `processInterfaceBlock(name, block)` (l.122). Se houver `set alias "Y"`, o nome final é `"nome (alias: Y)"`. Os membros de zona são ignorados.
3. **Objetos address** (l.168): regex `/config firewall address([\s\S]*?)\nend\s*(?:\n|$)/`, e em cada `edit "n" … next` lê todos os `set k v` num map. `info` recebe, por prioridade: `set subnet …`, `set start-ip … [set end-ip …]`, `set macaddr …`, `set fqdn …` (senão fica `null`). `tipo = 'origem/destino'`.
4. **Objetos addrgrp** (l.223): regex `/config firewall addrgrp([\s\S]*?)end/`, mais um laço por linhas com `pushCurrentBlock()` (l.236), que junta os `set member` de várias linhas e extrai os nomes entre aspas, gerando `info = "set member a, b, c"`. Sem membros, o objeto é ignorado (`objetosInvalidos`).
5. Se não achou nada: 400.
6. **Apaga** `interfaces` e `objetos` de (`empresa`, `localidade`). Depois **insere** as interfaces (zonas + interfaces) em lotes de 50 com `setTimeout(150ms)` e os objetos num único insert. **Sem transação**: uma falha no meio deixa a localidade vazia.
7. Retorna 200 `{ success, message, interfaces:[nomes], objetos:[nomes] }`.

Fragilidades do parser:
- As regex lazy `...([\s\S]*?)end` de zona e addrgrp **param no primeiro "end" do texto**, inclusive dentro de nomes (`"backend"`, `"frontend-srv"`) e comentários, truncando a seção. O regex de address (`\nend`) é mais seguro, e o de `edit…next` dele também pode casar `next` dentro de nomes.
- Ignora VDOMs, `config firewall service custom/group` (o script de ajuda manda exportar, mas nada é importado), `addrgrp6`/`address6`, `iprange` sem `start-ip`, `wildcard-fqdn`, `geography`.
- Dezenas de `console.log` (incluindo o conteúdo do arquivo e cada objeto).

**Candidato número 1 a virar módulo puro testável** (`parseFortigateConfig(text) → { zones, interfaces, objetos }`).

---

## `api/sendNewInterfaceOuLocalidade.js` (45 linhas)
Body `{ type:'localidades'|'interfaces', nome, localidade?, empresa }`.
- `localidades`: `insert localidades {nome, empresa}`.
- `interfaces`: `insert interfaces {nome, localidade, empresa}`.
- Sem checagem de duplicidade (o update tem). A mensagem sai como "Interfaces criada com sucesso".

## `api/updateInterfaceOuLocalidade.js` (85 linhas)
Handler exportado como `updateItem`. Body `{ type, oldName, newName, localidade?, empresa }`.
- `interfaces`: 409 se `newName` já existe na localidade, senão `update interfaces set nome=newName where nome=oldName and localidade and empresa`.
- `localidades`: 409 se já existe, senão `update localidades set nome` **apenas**. As linhas de `interfaces.localidade`, `objetos.localidade` e `tasks.localidade` ficam com o nome antigo (**órfãs**).
- Sem `try/catch` geral.

## `api/deleteInterfaceOuLocalidade.js` (67 linhas)
Body `{ type, nome, localidade?, empresa }`.
- `interfaces`: `delete interfaces match {nome, localidade, empresa}`.
- `localidades`: `delete interfaces match {localidade:nome, empresa}`, depois `delete localidades match {nome, empresa}`. **Não apaga os `objetos`** da localidade.

## `api/handleObjects.js` (44 linhas)
GET `?empresa=<uuid>&localidade=<nome>`, que faz `select nome, info from objetos where empresa and localidade`. Usado pelos autocompletes.
