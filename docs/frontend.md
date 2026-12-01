# Frontend (`src/`): mapa arquivo por arquivo

React 18 + CRA, JavaScript, React Router v6, um `AuthContext`. Não há camada de serviços: cada componente faz o próprio `fetch('/api/...')`.

## Árvore de renderização

```
index.js
└─ <React.StrictMode>
   └─ <AuthProvider>            contexts/AuthContext.js
      └─ <UuidProvider>         contexts/UuidContext.js  (não usado por ninguém)
         └─ <App>               App.js
            ├─ <SideBar/>       (só se isAuthenticated)
            ├─ <Routes> …       páginas via router.jsx
            └─ <ToastContainer/> (global; MUITOS componentes renderizam outro)
```

## Padrões repetidos (base para os componentes reutilizáveis)

| Padrão | Onde aparece | Sugestão |
|---|---|---|
| `empresaId = destinataria ? uuid : empresaPai` | Form, FormRegraFW, EditableInterfaces | expor no contexto/hook `useEmpresaDona()` |
| `fetch('/api/getInterfaceOuLocalidade?type=localidades&empresa=…')` + loading | Form, FormRegraFW, EditableInterfaces, EditableLocalidades, ImportarDados | `useLocalidades()` |
| `fetch interfaces` por localidade | FormRegraFW, EditableInterfaces | `useInterfaces(localidade)` |
| `fetch('/api/handleObjects?…')` | Form, FormRegraFW | `useObjetos(localidade)` |
| `<Autocomplete>` de localidade com `sx={{width:490, …}}` idêntico | Form (×3), FormRegraFW, EditableInterfaces | `<LocalidadeSelect/>` |
| `<Autocomplete multiple freeSolo>` com Chips rosa e `onKeyDown` Enter/vírgula | FormRegraFW (×5) | `<ChipsInput/>` |
| Campos Descrição + Observação | Form (×3), FormRegraFW | `<DescObsFields/>` |
| Lista editável (input bloqueado, botões excluir/editar/cancelar/salvar, add no fim) | EditableLocalidades, EditableInterfaces | `<EditableList/>` |
| `mapTypeToLabel`, `formatDate`, `getStatusIcon`, `formatKey`, `formatValue` | PageSeeAllTasks e PageSeeAllTasksRecebidas (copiados) | `utils/tasks.js` + `<StatusIcon/>` |
| Modal de detalhes montado como **string HTML** no SweetAlert, com `addEventListener` manual | PageSeeAllTasks*, ImportarDados | modal em JSX (MUI Dialog) |
| Mapa de status → ícone/cor | 3 cópias | constante única `STATUS` |

Status: `aberto` (#3FABFF, `CiCircleInfo`), `em_andamento` (#FFDB0F, `GoIssueReopened`), `concluido` (#29DC77, `CiCircleCheck`), `cancelado` (#BF4141, `CiCircleRemove`), desconhecido (#898989).
Tipos: `regrafw` → "Regra de Firewall" (`BsFire` vermelho); `ip`, `fqdn`, `addressGroup` → "Objeto …" (`IoCube` azul).

---

## `src/index.js` (17)
Monta `AuthProvider > UuidProvider > App` em `#root`. Importa `index.css`.

## `src/App.js` (36)
`App()` lê `isAuthenticated` do `AuthContext`, renderiza `<SideBar/>` se logado e as rotas:
`/login`, `/firewall`*, `/objetos`*, `/tarefas`*, `/reset-password`, `/signup`, `/configuracoes`*, `/ajuda`*, `*` → `/login` (\* = `isAuthenticated ? <Page/> : <Navigate to="/login"/>`).
- Não há rota para `/` (cai em `*`, que vai para /login). Depois do login o destino é `/tarefas`.
- Não há guarda por papel. Logado, visitar `/login` mostra o login **com** a sidebar.
- Importa `'../src/App.css'` (caminho estranho, mas funciona).

## `src/router.jsx` (57)
Wrappers de uma linha: `LoginPage` (não usado), `FirewallPage → FormRegraFW`, `ObjetosPage → Form`, `EnviosPage`, `ConfiguracoesPage → FormConfigurar`, `AjudaPage`, `ResetPW → ResetPassword`, `SignUp → PagePlano`.
- `EnviosPage()` (l.25) é a **única lógica**: `destinataria ? <PageSeeAllTasksRecebidas/> : <PageSeeAllTasks/>`.

## `src/contexts/AuthContext.js` (108)
`AuthContext` + `AuthProvider({children})`.

| Estado | Inicial | Fonte |
|---|---|---|
| `isAuthenticated` | `false` | login / localStorage |
| `destinataria` | `false` | resposta do login (`'true'` string no storage) |
| `uuid` | `null` | resposta do login |
| `empresaPai` | `null` | `empresaPai_uuid` |
| `token` | `null` | JWT (guardado, **nunca usado**) |

- `useEffect` de montagem (l.13): se a rota for `/reset-password`, força `isAuthenticated=false` e sai. Senão, lê `authToken`, `uuid`, `destinataria`, `empresaPai_uuid` do `localStorage` e, se os três primeiros existirem, restaura a sessão. Não confere expiração. Roda **depois** do primeiro render, então as rotas protegidas redirecionam para /login no refresh.
- `login(username, password)` (l.39): `POST /api/handleAccount {action:'login'}`. Em sucesso, seta o estado e grava no localStorage. Retorna `{success, uuid, destinataria, empresaPai}` ou `{success:false, message}`.
- `logout()` (l.78): limpa estado e storage. **Ninguém chama.**
- Valor exposto: `{ isAuthenticated, setIsAuthenticated, login, logout, destinataria, uuid, setUuid, empresaPai, token }`.

## `src/contexts/UuidContext.js` (15)
`UuidContext`/`UuidProvider` com `{uuid, setUuid}`. Envolve o App mas **nenhum componente consome**. Código morto.

---

## Layout / navegação

### `components/SideBar.jsx` (84)
- Estado `activeButton` (inicial `'tarefas'`, não segue a URL; no refresh em /firewall o destaque fica errado).
- `useEffect` com `console.log` de `destinataria`/`empresaPai`.
- Itens: **só filha** (`destinataria === false`): "Enviar Regras de Firewall" (`/firewall`, `ImFire`) e "Enviar Objetos" (`/objetos`, `IoCube`). **Todos**: "Ver Tarefas" (`/tarefas`), "Configurações", "Ajuda". Rodapé: "Sair", um `<Link to="/login" onClick={() => console.log('a')}>` que **não chama `logout()`**.
- Imports não usados: `FaPaperPlane`, `FaCalendarTimes`, `redirect`, `isAuthenticated`.
- `<Link>` envolve um `<button>` (HTML inválido: elemento interativo aninhado).

### `components/SlideBarButton.jsx` (14)
`SlideBarButton({icon, name, isActive, onClick})` → `div.SlideBarButtonDiv(.active) > button.SlideBarButton(.btn-active) > .slidebaricon + .slidebarname`.

### `components/PageTransition.jsx` (12)
Wrapper `div.page-transition`. **Não usado.**

### `components/ShootingStars.jsx` (21)
`<section class="shooting-stars">` com 10 `<span>` animados (CSS em `ShootingStars.css`). Fundo do login.

### `components/Botoes/BtnSubmit.jsx` (29)
`BtnSubmit({disabled, isLoading})`: `button.btn-submit[type=submit]` que mostra "Enviando..." com spinner (`AiOutlineLoading3Quarters`) ou "Enviar" (`IoIosSend`). Usado por Form e FormRegraFW.

---

## Páginas públicas

### `components/PageLogin.jsx` (186)
- Estado: `username`, `password`, `isLoading`.
- `handleSubmit(e)` (l.26): chama `login()` do contexto. Em sucesso faz toast e `navigate('/tarefas')`; senão toast de erro.
- `handleForgotPassword()` (l.49): `Swal` com input de e-mail, depois loading, depois `POST /api/handleAccount {action:'forgetPassword', email}`, e por fim um Swal de sucesso ou erro. Usa `.then` aninhado.
- UI: `div.pageloginBg > <ShootingStars/> > div.login-container > form#formLogin`, logo `isendit.png`, inputs `.responsiveInput`, botão `.btn-submit2` desabilitado com campo vazio. Links: "Esqueci minha senha" (`href="#!"`) e "Criar uma conta" (`<a href="/signup">`, que **recarrega a página** em vez de usar `<Link>`).
- Renderiza um `<ToastContainer/>` próprio. `setUuid` desestruturado e não usado.

### `components/ResetPassword.jsx` (122)
- Lê `?token=` com `useSearchParams`.
- `useEffect → validateToken()` (l.21): `POST handleAccount {action:'validateToken', token}`. Se inválido, `isTokenValid=false`.
- `handleSubmit` (l.48): confere se as senhas coincidem e têm 6 ou mais caracteres, chama `POST {action:'setNewPassword', token, newPassword}` e, em sucesso, redireciona para `/login` após 2 s.
- Os `<label htmlFor>` apontam para `password`/`confirmPassword`, mas os ids são `password2`/`confirmPassword2`.

### `components/PagePlano.jsx` (76)
Página `/signup`: três cards estáticos (Bronze R$299, Prata R$499, Ouro R$699) com limites de "empresas remetentes", armazenamento e SLA. Botões `<button><a href="https://web.whatsapp.com/send?phone=553191173876…" target="_blank">` (sem `rel="noopener"`, `<a>` dentro de `<button>`). Botão "Voltar para Login". Tudo fixo no código.

---

## Páginas autenticadas

### `components/FormRegraFW.jsx` (958): **Enviar Regra de Firewall** (filha)

Estado (cerca de 30 `useState`):
- Campos: `nomeRegra`, `porta` (legado, não usado no envio), `nat` (`'disable'`), `interfaceOrigem`, `interfaceDestino`, `objetoorigem`/`objetouser`/`objetogrupo`/`objetodestino` (legado), `desc`, `obs`, `action` (`'accept'`), `localidade`.
- Chips: `objetosOrigemSelecionados` + `objetosOrigemInput`, `objetosDestinoSelecionados` + `objetosDestinoInput`, `usersSelecionados` + `usersInput`, `gruposSelecionados` + `gruposInput`, `portasSelecionadas` + `portasInput`.
- Dados: `localidades`, `interfaces`, `objetos` (`[{nome, info}]`).
- Flags: `isSubmitting`, `isLoading` (duplicado), `isLoadingLocalidades`, `isLoadingInterfaces`, `isLoadingObjetos`.

Helpers (declarados dentro do componente, fora de hooks):
- `norm(item)` (l.38): string ou `{nome}` → nome.
- `chipifyInput(input, selected, setSelected)` (l.46): divide o texto por vírgula, deduplica por `norm` e adiciona como chips (string).
- `chipifyInputGeneric(input, selected, setSelected, mapFn)` (l.55): igual, com transformação.
- `chipifyPortas` (l.68): versão do genérico que converte para MAIÚSCULAS.
- `isButtonDisabled()` (l.84): exige nome, ao menos uma porta, as duas interfaces, objetos de origem e destino (chip ou texto digitado), ação e localidade.

Efeitos:
- l.78: `console.log` do uuid.
- l.99: `fetchLocalidades()`, que faz GET `getInterfaceOuLocalidade?type=localidades&empresa=empresaId`.
- l.122: quando `localidade` muda, `fetchInterfaces()` (acrescenta as fixas **`any`** e **`virtual-wan-link`** no início) e `fetchObjetos()` (GET `handleObjects`). Os objetos já selecionados **não** são limpos ao trocar de localidade.

Envio, `handleSubmit(e)` (l.175):
- Junta chips + texto pendente em `origemList`, `destinoList`, `usersList`, `gruposList` e `portasList`. O texto pendente entra como **um único item**, sem dividir por vírgula.
- Chama `sendFormDataComponent({...})` (l.942, função de módulo), que faz `POST /api/sendFormFW` e lança erro se `!ok`, com payload `{uuid, empresaPai, regrafw:'regrafw', nomeRegra, porta: portas.join(','), interfaceOrigem, interfaceDestino, objetoorigem, objetodestino, objetouser, objetogrupo, desc, obs, action, localidade, nat, status:'aberto'}`.
- Em sucesso reseta os campos, **mantém a localidade** e mostra o toast "Regra de Firewall enviada!".

UI (ordem): Localidade → Nome → **Interfaces** (Origem, Destino: Autocomplete simples. O nome exibido remove `(alias: X)`, mostra `*` e um Tooltip com o alias) → **Objetos** (Origem: multiple+freeSolo com tooltip do `info`; User(s); Grupo(s); Destino: igual à origem mas **filtra os objetos com `set macaddr`**) → Porta(s) (freeSolo, maiúsculas, dedup) → NAT (Autocomplete Desativado/Ativado) → Ação (Aceitar/Recusar) → Descrição (vira `set comment`) → Observação (só vai no e-mail/tarefa) → `BtnSubmit`.
- Todos os campos MUI com `sx={{ width: 490 }}`. As chips têm cor rosa fixa (`#ffe3ef`/`#d81b60`).
- A `<textarea>` tem atributos inválidos (`type="textarea"`, `textarea`).
- O seletor de NAT aparece mesmo com ação `deny` (o backend ignora).

### `components/Form.jsx` (685): **Enviar Objetos** (filha)

Três abas (`activeForm`: `'ip'` padrão, `'addressGroup'`, `'fqdn'`), renderizadas com botões `.btn-choice`. Cada aba é um `<form>` **quase idêntico** (Localidade, Nome, campo específico, Descrição, Observação, BtnSubmit).

Estado: `nomeObj`, `ip`, `masc` (`'/1'`, péssimo padrão), `membros` (string `"a, b"`), `membrosSelecionados`, `desc`, `obs`, `fqdn`, `localidades`, `localidadeSelecionada`, `isLoadingLocalidades`, `activeForm`, `isSubmitting`, `objetos`, `isLoadingObjetos`. `empresaId` é derivado.

Funções:
- `isButtonDisabled(formType)` (l.34): campos obrigatórios por tipo.
- `fetchLocalidades()` (l.44) + efeito (l.61).
- `handleSubmit(formType)` (l.67): uma closure que valida (toast "O campo X é obrigatório") e chama a `sendFormDataComponent` **interna** (l.146), que recebe **19 parâmetros posicionais**, faz `POST /api/sendFormData` com `{uuid, formType, nomeObj, ip, masc, desc, obs, fqdn, membros, localidade, empresa_destino_uuid, status:'aberto'}` e reseta os campos (não reseta `membrosSelecionados`). Ela **engole o erro** (próprio try/catch), então o `catch` do `handleSubmit` nunca dispara.
- Efeito (l.212): quando a localidade muda, limpa os membros e busca `handleObjects`.
- `handleSelectChange` (l.241): seta `masc`.
- `sendFormDataComponent` de **módulo** (l.640): duplicata antiga, **código morto**.

Por aba:
- **IP**: `input.inputIp` com `pattern` PCRE (`(?>…)(?1)`), **inválido em JS** e ignorado pelo navegador, então não há validação de IP. `<select id="mascara">` vai de /1 a /32.
- **Address Group**: Autocomplete `multiple` (sem freeSolo) sobre `objetos`, com tags como `<span>` cinza. Só permite membros já existentes.
- **FQDN**: input texto, sem validação.
- Ids duplicados entre abas (`localidade`, `nomeObj`, `desc`, `obs`).

### `components/PageSeeAllTasks.jsx` (340): **Tarefas Recentes** (filha)
- Efeito (l.27): `POST /api/getTasks {uuid}`, depois `setTasks(data.tasks.slice(-10))` (redundante). Com 404 (sem tarefas) mostra "Erro: Erro ao buscar tarefas".
- `getStatusIconHtml(status)` (l.63): ícone grande via `ReactDOMServer.renderToString` para o Swal.
- `handleViewDetails(task)` (l.105): `POST /api/getTasks {uuid, taskId}`, formata o status (`em_andamento` vira "Em Andamento"), **apaga** `id, autor, empresa_*` e **`script`** (comentário: "isDemo", ideia de mostrar o script só para quem paga), formata com `formatKey`/`formatValue` (l.161/170) e abre `MySwal.fire({ html: <string> })`. **Os valores entram no HTML sem escape (XSS).** `formatValue('nat')` compara com `'enable'`, mas o banco tem 0/1, então mostra sempre "Desabilitar".
- `mapTypeToLabel` (l.225), `formatDate` (l.235, remove o ano), `getStatusIcon` (l.246).
- Tabela `.tasks-table`: Data | Tipo | Nome | Localidade | Status | Ações (botão "Detalhes"). `key={index}`.

### `components/PageSeeAllTasksRecebidas.jsx` (427): **Tarefas Recebidas** (pai)
- Efeito (l.26): `POST /api/getTasksDestinataria {uuid}`, remove `empresa_destino_uuid` e faz `slice(-10)`.
- `getStatusIcon` (l.65).
- `handleStatusChange(taskId, newStatus, taskInfoHtml)` (l.99): `MySwal.showLoading()`, depois `POST /api/updateOrDeleteTask {type:'update', status, taskId}`, atualiza a lista local e chama `MySwal.update({title: <select…>, html})`. **Bug:** o `update` recria o `<select>` e o botão Copiar, mas os listeners (do `didOpen`) não são religados, então a segunda troca de status e o "Copiar" param de funcionar no mesmo modal.
- `handleViewDetails(task)` (l.167): `POST getTasksDestinataria {uuid, taskId}`, apaga campos internos, `formatKey`/`formatValue` (l.197/207). O `script` é renderizado num `<pre>` com botão "Copiar" (id `copy-button-<id>`) e vai por último. O título do Swal é um `<select id="statusDropdown">` com os quatro status. `didOpen` liga o `change` à `handleStatusChange` e o click à `copyToClipboard`.
- `copyToClipboard(text)` (l.316): remove `<span>`, `&nbsp;` e `&quot;` com regex e colapsa espaços (`\s{2,}` vira um espaço, o que **destrói a indentação e as quebras de linha** do script copiado), depois `navigator.clipboard.writeText`.
- `mapTypeToLabel`, `formatDate` duplicados.
- Tabela: Data | Tipo | Empresa (`empresa_origem`) | Localidade | Nome | Status | Ações.
- `selectedStatus` declarado e não usado.

### `components/FormConfiguracoes.jsx` (71): **Configurações** (exportado como `FormConfigurar`)
- Abas (`activeForm`): `informacoes` (todos), `rede` → EditableLocalidades, `interfaces` → EditableInterfaces, `importar` → ImportarDados. As três últimas só se `!destinataria === false` (isto é, **pai**).
- Cabeçalho com `gear.gif`.

### `components/Informacoes.jsx` (178)
- Efeito (l.17): `POST /api/getEmpresaInfo {uuid, destinataria}`.
- Pai: mostra o nome e e-mail da própria empresa e a lista de **empresas filhas** (nome/e-mail). Filha: mostra os dados próprios e os da **empresa pai** (ícone `FaHandshake`).
- Só leitura (inputs desabilitados). Não há edição de perfil nem troca de senha logado.

### `components/EditableLocalidades.jsx` (260) (pai)
CRUD de localidades da empresa `uuid`.
- Efeito (l.25): GET localidades.
- `handleDeleteClick(index)` (l.48): Swal de confirmação ("as interfaces associadas também serão excluídas") e `POST deleteInterfaceOuLocalidade {type:'localidades', nome, empresa:uuid}`.
- `handleAddClick()` (l.87): `POST sendNewInterfaceOuLocalidade {type:'localidades', nome, empresa}`.
- `handleEditClick`/`handleCancelClick`/`handleSaveClick` (l.131/136/142): edição inline; salvar faz `POST updateInterfaceOuLocalidade {type:'localidades', oldName, newName, empresa}`. Muta `localidades[index].nome` direto (mutação de estado).
- UI: uma linha `.EditableLocalidades` por item (input `.editableText`/`.blockedInput` + `.divDosBotoes` com `.btn-excluir`, `.btn-editar`, `.btn-cancelar`, `.btn-salvar`, alternados pela classe `.off`) e, no fim, um input para adicionar com `.btn-addLocalidade`.

### `components/EditableInterfaces.jsx` (370) (pai)
Igual ao anterior, para interfaces, com um Autocomplete de localidade no topo.
- Efeitos: localidades (l.34) e interfaces da localidade (l.56). `isFetchSuccessful` habilita o campo de adicionar.
- `handleDeleteClick` (l.89), `handleAddClick` (l.139), `handleEditClick`/`handleCancelClick`/`handleSaveClick` (l.184/189/195). O salvar trata 409 restaurando o nome.
- Lê com `empresaId` e escreve com `uuid`. Como só a pai acessa, dá na mesma, mas é inconsistente.
- Qualquer `error` substitui o componente inteiro por "Erro: …".

### `components/ImportarDados.jsx` (273) (pai)
- Efeito (l.16): GET localidades e, **para cada uma**, `GET /api/getLastImportDate` (**rota inexistente**: 404 → `resp.json()` falha → `ultimoArquivo: null`). `ultimoArquivo` nem é exibido.
- `handleEditClick(index)` (l.60): Swal com um `<input type=file accept=.txt>` em HTML string, valida a extensão no `didOpen` e, no `preConfirm`, monta um `FormData {file, localidade, empresa:uuid, action:'import'}` para `POST /api/getInterfaceOuLocalidade`. Em sucesso mostra "Arquivo importado com sucesso" (**sem mostrar o resumo** de interfaces/objetos que a API devolve, e **sem avisar que apaga** o que existia).
- `handleHelpClick()` (l.152): Swal com o script de console FortiGate a rodar (`config system console / set output standard / show system zone / show system interface / show firewall address / show firewall addrgrp / show firewall service custom / show firewall service group / set output more`) e botão Copiar.
- `copyPlainTextToClipboard(text)` (l.213): clipboard + toast com `setTimeout`.
- UI: uma linha por localidade, com nome bloqueado e botão de upload (`AiOutlineUpload`).

### `components/PageAjuda.jsx` (78)
Abas "Contato" (tabela fixa: suporte@, gabriel.gatti@, victor.sales@ isendit.com.br; estilos inline; `width: 38%`) e "Atualizações" (**lorem ipsum**, data 04/09/2024).
