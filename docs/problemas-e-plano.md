# Problemas conhecidos e plano de refatoração

Cada item aponta arquivo:linha. A severidade considera produção com vários tenants.

## 🔴 Segurança e autenticação

| # | Problema | Onde |
|---|---|---|
| S1 | **Nenhuma rota da API autentica.** O JWT é emitido e nunca verificado. O tenant vem do body ou da query, o que dá IDOR total entre empresas. | todos os `api/*.js` |
| S2 | `updateOrDeleteTask` altera ou **apaga qualquer tarefa só pelo id**. | `api/updateOrDeleteTask.js:16-38` |
| S3 | O import aceita qualquer `empresa` e **apaga e sobrescreve** o inventário de qualquer tenant. | `api/getInterfaceOuLocalidade.js:338-410` |
| S4 | `sendFormFW` usa `empresaPai` **do body** como destino. | `api/sendFormFW.js:141` |
| S5 | `getEmpresaInfo` recebe o papel (`destinataria`) do cliente. | `api/getEmpresaInfo.js:10` |
| S6 | O JWT de login serve como token de reset (mesmo segredo, sem claim de propósito). O reset é reutilizável. | `api/handleAccount.js:48,82,137` |
| S7 | **Stored XSS**: campos do usuário viram HTML no `script`, nos modais Swal (`html:` string) e nos e-mails. | `sendFormFW.js:68-110,166-191`, `sendFormData.js:92-130`, `PageSeeAllTasks*.jsx` |
| S8 | **Injeção no script FortiOS**: `"` e `\n` nos campos não são escapados, então dá para gerar comandos arbitrários que o admin vai colar no firewall. | geradores de script |
| S9 | Anon key no servidor. Se o RLS estiver desligado, `empresas.senha` fica legível publicamente via REST do Supabase. | todos |
| S10 | Logs de hash de senha, JWT e e-mail. | `handleAccount.js:117,125,150` |
| S11 | Sem rate limit no login e no reset. A política de senha existe só no front. | `handleAccount.js`, `ResetPassword.jsx:56` |
| S12 | Sessão no localStorage, sem expiração no front e **logout inexistente**. | `AuthContext.js`, `SideBar.jsx:73` |
| S13 | Autorização por papel só no menu. `/firewall` e `/objetos` abrem para a pai pela URL. | `App.js`, `SideBar.jsx` |
| S14 | `target="_blank"` sem `rel="noopener"`. | `PagePlano.jsx` |

## 🟠 Bugs funcionais

| # | Problema | Onde |
|---|---|---|
| B1 | Refresh numa rota protegida manda para /login (a sessão é restaurada num efeito depois do redirect). | `AuthContext.js:13`, `App.js` |
| B2 | Chama `/api/getLastImportDate`, que **não existe**. | `ImportarDados.jsx:28` |
| B3 | Sem tarefas, a API responde 404 e a tela mostra "Erro". | `getTasks.js:45`, `getTasksDestinataria.js:45` |
| B4 | NAT gravado 0/1 e exibido comparando com `'enable'`: sempre "Desabilitar". | `PageSeeAllTasks.jsx:186`, `PageSeeAllTasksRecebidas.jsx:239` |
| B5 | Depois de `MySwal.update`, o select de status e o botão Copiar perdem os listeners. | `PageSeeAllTasksRecebidas.jsx:132` |
| B6 | Copiar o script destrói a indentação e as quebras (`\s{2,}` vira um espaço). | `PageSeeAllTasksRecebidas.jsx:316` |
| B7 | Renomear uma localidade deixa interfaces, objetos e tarefas órfãos. Apagar uma localidade deixa os objetos. | `updateInterfaceOuLocalidade.js:69`, `deleteInterfaceOuLocalidade.js:31` |
| B8 | `desc.trim()` com `desc` undefined: 500. | `sendFormFW.js:103` |
| B9 | `masc.replace` roda para fqdn/addressGroup. A máscara padrão é `/1`. | `sendFormData.js:131`, `Form.jsx:18` |
| B10 | `pattern` de IP em sintaxe PCRE, ignorado pelo navegador: não há validação de IP/FQDN em lugar nenhum. | `Form.jsx:589` |
| B11 | Tarefa gravada e depois falha do e-mail: o usuário vê erro, reenvia e cria duplicata. O callback do `sendMail` é frágil em serverless. | `sendFormFW.js:199`, `sendFormData.js:267` |
| B12 | Import sem transação: uma falha no meio deixa a localidade vazia. | `getInterfaceOuLocalidade.js:338-420` |
| B13 | As regex lazy `…end` do parser cortam a seção em nomes que contêm "end". | `getInterfaceOuLocalidade.js:52,223` |
| B14 | O objeto entra no inventário ao abrir a tarefa e não sai se ela for cancelada. Há dois formatos de `set member`. | `sendFormData.js:161-220` |
| B15 | O texto pendente com vírgula no FormRegraFW vira um item único no submit. | `FormRegraFW.jsx:181-205` |
| B16 | Trocar a localidade no FormRegraFW mantém interfaces e objetos selecionados de outra localidade. | `FormRegraFW.jsx:122` |
| B17 | `Form`: o `catch` do handleSubmit nunca dispara (a função interna engole o erro). `membrosSelecionados` não é resetado. | `Form.jsx:115-140,146` |
| B18 | Sidebar com o item ativo errado no refresh ou na navegação direta. | `SideBar.jsx:13` |
| B19 | Só as 10 últimas tarefas, sem paginação, filtro ou busca. | `getTasks*.js` |
| B20 | `ShootingStars.css` aplica `body{overflow:hidden}` global (compensado com `!important`). | `ShootingStars.css:1` |
| B21 | Labels de ResetPassword apontam para ids errados. Ids duplicados nas abas do Form. | |

## 🟡 Responsividade e UX
- Nenhum breakpoint efetivo (media query vazia). Larguras fixas de 490-600px. A sidebar fixa ocupa 20% sem compensar o conteúdo. As tabelas não rolam nem viram cards. Os modais têm 600px.
- `ToastContainer` duplicado em quase todo componente.
- Labels são `<div htmlFor>`, `<Link>` envolve `<button>`, `<a>` fica dentro de `<button>`. `alt` genéricos. Sem foco visível consistente.
- Erros de carregamento substituem a página inteira ("Erro: …").
- O import não mostra o resumo nem avisa que apaga os dados atuais.
- A filha não é notificada quando o status muda.
- GIFs pesados (~4 MB).

## 🟡 Organização do código
- Componentes gigantes com estado espalhado (`FormRegraFW` 958 linhas e cerca de 30 `useState`; `Form` 685 linhas com 3 forms copiados).
- Lógica duplicada (ver a tabela de padrões em `frontend.md`).
- Sem camada de API, sem hooks de dados, sem tipos.
- Backend: `createClient` repetido em 12 arquivos; transporter e busca filha→pai duplicados; endpoints RPC-like com nomes confusos (`getInterfaceOuLocalidade` também importa, `updateItem`); 73 `console.log`.
- Código morto: `UuidContext`, `PageTransition`, `LoginPage`, a segunda `sendFormDataComponent` de `Form.jsx`, `cube.gif`, `isenditIcon.png`, `icon2.zip`, `logo.svg`, o CSS do CRA, imports não usados, deps não usadas.
- Dados fixos no código: `autor: 'victor@teste.com'`, preços, WhatsApp, contatos, lorem ipsum.

---

## Plano sugerido (incremental, cada fase deixa o sistema rodando)

### Fase 0: rede de segurança
1. Extrair **sem mudar o comportamento**:
   - `lib/fortios/script.js`: `buildPolicyScript(dto)`, `buildAddressScript(dto)`, `buildFqdnScript(dto)`, `buildAddrgrpScript(dto)`, todos retornando **texto puro**, mais `escapeFortiValue()`.
   - `lib/fortios/parser.js`: `parseFortigateConfig(text) → { zones, interfaces:[{nome, alias}], objetos:[…] }`.
   - `lib/net.js`: `cidrToMask`, validação de IPv4/CIDR/FQDN.
2. Testes (Vitest) com snapshots dos scripts e configs FortiGate de exemplo (incluindo nomes com "end"/"next", aspas, multi-linha em `set member`, VDOM).

### Fase 1: autenticação e autorização (prioridade máxima)
- Recomendado: **Supabase Auth** (usuários por empresa) + **RLS** por `empresa_id`, com o front falando com o Supabase direto para leituras simples e as funções serverless para regras de negócio (gerar script, e-mail, import) usando `service_role` **só no servidor**.
- Alternativa: manter o JWT próprio, só que em **cookie httpOnly+Secure+SameSite**, com um middleware `withAuth(handler, { role })` em todas as rotas, o tenant derivado do token, um segredo e claim separados para o reset (`purpose:'reset'`, uso único), rate limit e logout real.
- No front: `AuthProvider` com estado `loading`, `<ProtectedRoute role="pai|filha">`, logout que limpa tudo e expiração tratada.

### Fase 2: backend e dados
- `lib/supabase.js` (cliente único), `lib/mailer.js` (com `await`, template escapado), `lib/validate.js` (zod), `lib/http.js` (erros padronizados).
- Rotas REST: `POST /api/tasks` (regra|objeto), `GET /api/tasks?direction=sent|received&page=`, `PATCH /api/tasks/:id/status`, `GET/POST/PATCH/DELETE /api/localidades`, `…/interfaces`, `GET /api/objetos`, `POST /api/localidades/:id/import`.
- Migrations SQL versionadas (ver `dados.md`): FKs por id, enums, `script` em texto, histórico de status, `ultimo_import_em`.
- Import transacional (RPC/função SQL ou staging + swap). Retornar e exibir o resumo.

### Fase 3: frontend
- Vite + TypeScript. Estrutura por feature: `features/auth`, `features/tarefas`, `features/regras`, `features/objetos`, `features/configuracoes`; `components/ui`; `lib/api`.
- TanStack Query para os dados. `react-hook-form` + zod nos formulários.
- Componentes: `LocalidadeSelect`, `InterfaceSelect` (alias como metadado), `ObjetoMultiSelect`, `ChipsInput`, `TaskTable`, `TaskDetailsDialog` (JSX, script com highlight, copiar texto puro), `StatusBadge`, `EditableList`.
- Um sistema de estilo (tema MUI com a paleta roxa **ou** Tailwind) e layout responsivo: sidebar que vira drawer abaixo de `md`, formulários em largura fluida (`max-width`), tabelas com scroll ou cards no mobile.
- Um único `ToastContainer`. Remover o SweetAlert ou usá-lo só para confirmações simples.

### Fase 4: limpeza e qualidade
- Remover código, assets e deps mortos. Mover textos e contatos para config.
- `.env.example`, README técnico, ESLint + Prettier, CI (lint, typecheck, test, build).
- Logs estruturados sem dados sensíveis.
