# Problemas conhecidos e plano de refatoração

Cada item aponta arquivo:linha. A severidade considera produção com vários tenants.

## 🔴 Segurança e autenticação

| # | Problema | Onde |
|---|---|---|
| S1 | ✅ **Resolvido (backend fase 1):** tokens verificados em todas as ações e tenant do token. ~~**Nenhuma rota da API autentica.** O JWT é emitido e nunca verificado. O tenant vem do body ou da query, o que dá IDOR total entre empresas.~~ | todos os `api/*.js` |
| S2 | ✅ **Resolvido (backend fase 1):** `updateStatus`/`delete` só com `empresa_destino_uuid = sub`. ~~`updateOrDeleteTask` altera ou **apaga qualquer tarefa só pelo id**.~~ | `api/updateOrDeleteTask.js:16-38` |
| S3 | ✅ **Resolvido (backend fase 1):** import só na localidade da própria Pai. ~~O import aceita qualquer `empresa` e **apaga e sobrescreve** o inventário de qualquer tenant.~~ | `api/getInterfaceOuLocalidade.js:338-410` |
| S4 | ✅ **Resolvido (backend fase 1):** destino lido do banco. ~~`sendFormFW` usa `empresaPai` **do body** como destino.~~ | `api/sendFormFW.js:141` |
| S5 | ✅ **Resolvido (backend fase 1):** `account/me` lê o papel do banco. ~~`getEmpresaInfo` recebe o papel (`destinataria`) do cliente.~~ | `api/getEmpresaInfo.js:10` |
| S6 | ✅ **Resolvido (backend fase 1):** reset com segredo próprio, `purpose` e uso único. ~~O JWT de login serve como token de reset (mesmo segredo, sem claim de propósito). O reset é reutilizável.~~ | `api/handleAccount.js:48,82,137` |
| S7 | ✅ **Resolvido (backend fase 2):** o script é gravado em texto puro (`script_formato = 'texto'`) e exibido como texto no front (nada vira HTML); no e-mail, o script e todos os valores passam por `escapeHtml`. As tarefas antigas (HTML) passam por `scriptToText` (DOMParser inerte). Os modais Swal com `html:` string saíram na refatoração do front. ~~Stored XSS: campos do usuário viram HTML no `script`, nos modais Swal (`html:` string) e nos e-mails.~~ | `sendFormFW.js:68-110,166-191`, `sendFormData.js:92-130`, `PageSeeAllTasks*.jsx` |
| S8 | ✅ **Resolvido (backend fase 2):** `escapeFortiValue` em todo valor entre aspas (`"` → `\"`, `\` → `\\`) e a validação recusa quebra de linha e caracteres de controle (400). Limites de nome do FortiOS (policy 35, address/addrgrp 79). ~~Injeção no script FortiOS: `"` e `\n` nos campos não são escapados, então dá para gerar comandos arbitrários que o admin vai colar no firewall.~~ | geradores de script |
| S9 | Anon key no servidor. Se o RLS estiver desligado, `empresas.senha` fica legível publicamente via REST do Supabase. | todos |
| S10 | ✅ **Resolvido (backend fase 1):** logs de debug removidos; lint barra `console.log` em `api/` e `server/`. ~~Logs de hash de senha, JWT e e-mail.~~ | `handleAccount.js:117,125,150` |
| S11 | ✅ **Resolvido no login e na senha atual (022):** limite de tentativas no banco e regra de senha no servidor. O "Esqueci a senha" ainda não tem limite próprio. ~~Sem rate limit no login e no reset. A política de senha existe só no front.~~ | `handleAccount.js`, `ResetPassword.jsx:56` |
| S12 | Sessão no localStorage, sem expiração no front e **logout inexistente**. | `AuthContext.js`, `SideBar.jsx:73` |
| S13 | Autorização por papel só no menu. `/firewall` e `/objetos` abrem para a pai pela URL. | `App.js`, `SideBar.jsx` |
| S14 | `target="_blank"` sem `rel="noopener"`. | `PagePlano.jsx` |

## 🟠 Bugs funcionais

| # | Problema | Onde |
|---|---|---|
| B1 | Refresh numa rota protegida manda para /login (a sessão é restaurada num efeito depois do redirect). | `AuthContext.js:13`, `App.js` |
| B2 | Chama `/api/getLastImportDate`, que **não existe**. | `ImportarDados.jsx:28` |
| B3 | ✅ **Resolvido (backend fase 1):** lista vazia = 200 `[]`. ~~Sem tarefas, a API responde 404 e a tela mostra "Erro".~~ | `getTasks.js:45`, `getTasksDestinataria.js:45` |
| B4 | NAT gravado 0/1 e exibido comparando com `'enable'`: sempre "Desabilitar". | `PageSeeAllTasks.jsx:186`, `PageSeeAllTasksRecebidas.jsx:239` |
| B5 | Depois de `MySwal.update`, o select de status e o botão Copiar perdem os listeners. | `PageSeeAllTasksRecebidas.jsx:132` |
| B6 | Copiar o script destrói a indentação e as quebras (`\s{2,}` vira um espaço). | `PageSeeAllTasksRecebidas.jsx:316` |
| B7 | ✅ **Resolvido (backend fase 2):** `renomear_localidade` leva interfaces, objetos e tarefas junto; `excluir_localidade` apaga também os objetos (tarefas ficam como histórico). Cada uma numa transação. ~~Renomear uma localidade deixa interfaces, objetos e tarefas órfãos. Apagar uma localidade deixa os objetos.~~ | `updateInterfaceOuLocalidade.js:69`, `deleteInterfaceOuLocalidade.js:31` |
| B8 | ✅ **Resolvido (backend fase 1):** `desc` opcional. ~~`desc.trim()` com `desc` undefined: 500.~~ | `sendFormFW.js:103` |
| B9 | ✅ **Resolvido (backend fase 1):** máscara só para IP (`null` nos outros). ~~`masc.replace` roda para fqdn/addressGroup. A máscara padrão é `/1`.~~ | `sendFormData.js:131`, `Form.jsx:18` |
| B10 | `pattern` de IP em sintaxe PCRE, ignorado pelo navegador: não há validação de IP/FQDN em lugar nenhum. | `Form.jsx:589` |
| B11 | ✅ **Resolvido (fase 1 + fase 2):** a falha do e-mail não falha a tarefa, e o e-mail sai depois da resposta (`waitUntil`), então a criação não espera o Gmail. ~~Tarefa gravada e depois falha do e-mail: o usuário vê erro, reenvia e cria duplicata. O callback do `sendMail` é frágil em serverless.~~ | `sendFormFW.js:199`, `sendFormData.js:267` |
| B12 | ✅ **Resolvido (backend fase 2):** `importar_config` faz tudo numa transação, numa ida ao banco (testado: erro no meio não apaga nada). ~7x mais rápido num config de 1050 itens. ~~Import sem transação: uma falha no meio deixa a localidade vazia.~~ | `getInterfaceOuLocalidade.js:338-420` |
| B13 | ✅ **Resolvido (backend fase 2):** parser por linhas e profundidade nas 4 seções, com strings entre aspas de várias linhas; "end"/"next" em nomes e comentários não cortam nada. Deduplica por nome. ~~As regex lazy `…end` do parser cortam a seção em nomes que contêm "end".~~ | `getInterfaceOuLocalidade.js:52,223` |
| B14 | ✅ **Resolvido (backend fase 2):** objetos de tarefa têm `origem = 'tarefa'` e `tarefa_id`; cancelar a tarefa os remove, e o import os mantém enquanto a tarefa estiver aberta. `set member` no formato do import nas tarefas novas. ~~O objeto entra no inventário ao abrir a tarefa e não sai se ela for cancelada. Há dois formatos de `set member`.~~ | `sendFormData.js:161-220` |
| B15 | O texto pendente com vírgula no FormRegraFW vira um item único no submit. | `FormRegraFW.jsx:181-205` |
| B16 | Trocar a localidade no FormRegraFW mantém interfaces e objetos selecionados de outra localidade. | `FormRegraFW.jsx:122` |
| B17 | `Form`: o `catch` do handleSubmit nunca dispara (a função interna engole o erro). `membrosSelecionados` não é resetado. | `Form.jsx:115-140,146` |
| B18 | Sidebar com o item ativo errado no refresh ou na navegação direta. | `SideBar.jsx:13` |
| B19 | ✅ **Resolvido (backend fases 2 e 3):** `tasks.list` com keyset (`cursor`), `limite` (20/50), filtro por `status`, `busca` e contagens por status; no front, `useInfiniteQuery` com "Carregar mais", chips pelas contagens do servidor e busca com debounce. ~~Só as 10 últimas tarefas, sem paginação, filtro ou busca.~~ | `getTasks*.js` |
| B20 | `ShootingStars.css` aplica `body{overflow:hidden}` global (compensado com `!important`). | `ShootingStars.css:1` |
| B21 | Labels de ResetPassword apontam para ids errados. Ids duplicados nas abas do Form. | |
| B22 | Nome de regra único (T0 fase 2): a checagem (`situacaoDoNomeRegra`) e o insert não são uma transação nem há índice único. Dois envios simultâneos com o mesmo nome na mesma localidade podem passar os dois. Aceito nesta entrega (raro: o formulário já avisa em tempo real). Correção futura: função SQL com `for update` na localidade, ou índice único parcial por `(empresa_destino_uuid, localidade, lower(nome))` nos chamados abertos de regra. O mesmo vale para o nome de objeto (T0 fase 3, `situacaoDoNomeObjeto`): a correção seria o índice por `(empresa_destino_uuid, localidade, espaço, lower(nome))`. | `server/regra-inventario.js`, `server/actions/tasks.js` |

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

### Verificação manual da backend fase 2

Com o `vercel dev` (ou um deploy de preview) e as migrations 001 a 004 aplicadas:
1. **Filha** abre uma regra com nome `a"b`: sucesso imediato (sem esperar o e-mail); o e-mail chega com `set name "a\"b"`.
   Nome com quebra de linha (colar texto com Enter na descrição): mensagem "… não pode ter quebra de linha …".
2. Com `EMAIL_PW` errado no ambiente: a regra é criada, o usuário vê sucesso, o log mostra `e-mail falhou (EAUTH)`.
3. **Pai** abre a tarefa nova e uma antiga: as duas mostram o script indentado, e o Copiar cola certo no FortiGate (nova sem `<span>`, antiga sem entidades).
4. **Filha** cria um objeto FQDN; ele aparece no autocomplete de objetos. **Pai** cancela a tarefa: o objeto some do autocomplete. Volta para "aberto": continua fora.
5. **Pai** importa um config com um addrgrp que tem o membro `backend-srv`: o grupo aparece inteiro. Um objeto de tarefa ainda aberta continua na lista depois do import.
6. **Pai** renomeia uma localidade com interfaces, objetos e tarefas: tudo aparece com o nome novo (Configurações, autocomplete e lista de tarefas). Exclui uma localidade de teste: objetos somem junto.
7. O app antigo (produção) continua listando, criando e importando normalmente com as migrations aplicadas.

### Verificação manual da backend fase 3 (TanStack Query)

Com o `vercel dev` (ou um preview). Abra a aba Rede do navegador para ver as chamadas `/api`.

**Pai**
1. Login → Tarefas: lista e chips com as contagens. Configurações → voltar a Tarefas em menos de 30 s: nenhuma chamada nova.
2. Passe o mouse numa linha e clique: o painel abre completo, sem nova chamada. Feche e reabra: idem.
3. Chips de status e busca: cada filtro novo faz uma chamada (a busca só depois de parar de digitar); a lista anterior fica esmaecida até a nova chegar. Busca sem resultado: "Nenhuma tarefa com esses filtros".
4. Com mais de 20 tarefas: "Carregar mais" traz a próxima página sem repetir; o rodapé mostra "Mostrando N de M tarefas".
5. Mude o status: a linha, o chip e o painel mudam na hora. Derrube o `vercel dev` e mude de novo: a linha volta ao status anterior e aparece um toast.
6. Deixe a aba aberta: uma tarefa nova enviada pela Filha aparece sozinha em até 1 minuto (com a aba visível).
7. Configurações: criar, renomear e excluir localidade e interface; importar um config; Informações. Tudo atualiza sem recarregar.
8. Sair e entrar com outra empresa: nenhum dado da anterior aparece, nem por um instante.

**Filha**
9. Enviar regra: trocar de localidade e voltar não faz nova chamada; passar o mouse/setas numa localidade do seletor já busca as interfaces e objetos dela.
10. A Pai renomeia uma localidade; na Filha, abrir Enviar regra (após a invalidação ou em até 5 min) mostra o nome novo. Na mesma sessão da Pai, o nome novo aparece na hora em todas as telas.
11. Enviar regra e objeto: aparecem em Tarefas sem recarregar; o objeto novo aparece no autocomplete de membros do grupo.

**Sessão e senha**
12. Troque o `authToken` do localStorage por um texto qualquer e recarregue: o app abre e cai no login com "Sua sessão expirou".
13. Esqueci minha senha → link do e-mail → nova senha → login. Link já usado: "Link inválido ou expirado".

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
