# Estilos, assets, dependências e configuração

## CSS

### `src/App.css` (1083 linhas, global, importado em `App.js` e `PageTransition`)
Um só arquivo para tudo, com classes genéricas e sem convenção (BEM, módulos ou similar). Grupos de seletores:

| Grupo | Seletores principais | Usado em |
|---|---|---|
| Resto do template CRA | `.App`, `.App-logo`, `.App-header`, `.App-link`, `@keyframes App-logo-spin` | `.App` sim; o resto é morto |
| Sidebar | `.navbar` (**`position:fixed; width:20%; height:100%`**), `.navBarHeader`, `.navBarFooter`, `.logo`, `.logoholder`, `.SlideBarButtonDiv`, `.SlideBarButton(.btn-active)`, `.slidebarname`, `.slidebaricon` | SideBar |
| Login / reset / planos | `.pageloginBg` (fixed, roxo `#7D33A3`), `#formLogin`, `.login-container`, `.form-group`, `.additional-options`, `.adopt`, `.btn-submit2`, `.responsiveInput`, `.responsiveLabel`, `.h2acesse`, `.minilogo`, `.reset-password-container`, `.form-group2`, `.titlepwreset`, `#password2`, `.pagePlanoBg`, `.plano-container`, `.card`, `.btn-plano`, `.btn-back`, `.icon-bronze/prata/ouro` | PageLogin, ResetPassword, PagePlano |
| Formulários | `.topForm`, `.h2Obj`, `.choiceObjeto`, `.btn-choice`, `.btn-active`, `.formPai` (grid, `width: fit-content`, centralizado), `.formDiv`, `.formDivDescricao`, `.divson`/`.divson2`/`.divsonPlus`/`.divsondesc` (labels), `.inputIp`, `.inputObs`, `.btn-submit`, `.btnSubmitItems`, `.portadivmargtop`, `#localidade2`, `#action, #localidade, #interfaceorigem…` | Form, FormRegraFW |
| Listas editáveis | `.EditableLocalidades`, `.EditableInterfaces`, `.editableText`, `.blockedInput` (e o typo `.blcokedInput`), `.bigInput`, `.editableThing`, `.divDosBotoes`, `.btn-editar/salvar/excluir/cancelar`, `.btn-addLocalidade/.btn-addInterface`, `.listaEditable*` | Editable*, ImportarDados |
| Tabelas de tarefas | `.tasks-table-container`, `.tasks-table` (+ td/th/zebra/hover), `.row-*`, `.col-*`, `.btn-details`, `.status-icon` | PageSeeAllTasks* |
| SweetAlert overrides | `.swal2-*`, `.swal-wide`, `.swal-custom-icon`, `.swal-custom-confirm-button`, `.swal2-custom-modal …`, `.btn-copy`, `.titleStatus`, `#statusDropdown`, `.custom-file-upload`, `.tituloComAjuda`, `.btn-ajuda` | modais |
| Utilitários | `.off` (esconde/desabilita), `.center`, `.centerDois`, `.centerTres`, `.loading-icon` (spin), `.loading-icon-container` | geral |
| Imagens animadas | `.fireImg`, `.gearImg`, `.cubeImg`, `.rocketImg` | cabeçalhos |
| Seletores de elemento globais | `a`, `button`, `input` (duas vezes), `select` (duas vezes), `span`, `h4`, `pre` | **afetam tudo**, inclusive MUI |

Responsividade:
- `@media only screen and (max-width: 1300px) { }` **vazio**. Não há outro breakpoint.
- Larguras fixas: `.formPai` filhos com 490-580px (`#form_importarDados 580px`, inputs 500px/447px, `.card` 300px), e todos os `Autocomplete` com `sx={{ width: 490 }}`.
- A sidebar fixa ocupa 20% e o conteúdo não tem `margin-left` compensando (centraliza na viewport inteira).
- Os modais Swal são fixos em `600px`.
- O `viewport` meta existe (`public/index.html`), mas o layout não se adapta.

Paleta (de fato): roxo primário `#AD49E1`, roxo escuro `#7D33A3`, gradiente `#F5E1FF`, verde `#388E3C`, vermelho `#C62828`, cinzas `#474747`/`#a7a7a7`. O script usa o tema Dracula (`#282A36` fundo, `#50FA7B` texto, `#FFB86C` valores). As chips são rosa (`#ffe3ef`/`#d81b60`).
Fonte: system stack de `index.css`. Não há tema MUI (`ThemeProvider`).

### `src/ShootingStars.css` (93)
Animação do fundo do login. Contém **`body { overflow: hidden; }` global**: como o CRA aplica o CSS importado ao documento inteiro, isso vaza para todas as páginas. Por isso `index.css` tem `body { overflow: auto !important; }`, uma gambiarra para compensar.

### `src/index.css` (14)
Reset do CRA, com a font stack e `overflow: auto !important` no body.

## Assets (`src/img`)
| Arquivo | Tamanho | Uso |
|---|---|---|
| `rocket.gif` | 1,8 MB | cabeçalho das tarefas |
| `cube.gif` | 1,2 MB | **não usado** |
| `cube2.gif` | 1,1 MB | cabeçalho de objetos |
| `fire.gif` | 300 KB | cabeçalho de regras |
| `gear.gif` | 55 KB | configurações |
| `isendit.png` | 85 KB | logo (sidebar, login) |
| `isenditIcon.png` | 60 KB | **não usado** |
| `icon2.zip` | 466 KB | **lixo versionado** |
| `src/logo.svg` | | **não usado** (CRA) |

Cerca de 4 MB de GIF por página. Trocar por SVG/Lottie/WebP ou remover.

`public/`: `index.html` (título "iSendit", vários `<link>` de favicon), `favicon/*` (geradas), `manifest.json` (**ainda o do CRA**: "Create React App Sample", aponta para `logo192.png`, que não existe), `robots.txt`.

## Dependências (`package.json`, nome `"sendtask"`)

| Pacote | Versão | Onde é usado | Comentário |
|---|---|---|---|
| react / react-dom | ^18.3.1 | front | |
| react-scripts | 5.0.1 | build | CRA descontinuado, migrar para Vite |
| react-router-dom | ^6.26.1 | front | |
| @mui/material + @emotion/* | ^7.0.2 / ^11.14 | Autocomplete, TextField, Chip, Tooltip | só 4 componentes |
| react-icons | ^5.3.0 | ícones | |
| react-toastify | ^10.0.5 | toasts | |
| sweetalert2 + sweetalert2-react-content | ^11.12 / ^5.0.7 | modais | usado com HTML em string |
| react-tooltip | ^5.28 | **não usado** | |
| react-transition-group | ^4.4.5 | **não usado** | |
| @supabase/supabase-js | ^2.45.1 | api | |
| bcryptjs | ^2.4.3 | api | |
| jsonwebtoken | ^9.0.2 | api | |
| ~~nodemailer~~ | | | removido: o e-mail sai pela API HTTP do Resend (`fetch` nativo, `server/mailer.js`), sem dependência |
| formidable | ^3.5.4 | api (import) | |
| vercel | ^37.6.0 | CLI | não deveria ser dependência de runtime |
| node | ^22.9.0 | (nenhum) | **remover**; usar `engines` |
| ajax | ^0.0.4 | (nenhum) | **remover** |
| web-vitals | ^2.1.4 | (nenhum) | resto do CRA |
| @testing-library/* | | (nenhum) | não há testes |
| ajv (dev) | ^7.2.4 | | gambiarra de resolução do CRA |

Scripts: `start`, `build`, `test`, `eject` (CRA padrão). Sem lint/format/typecheck próprios. ESLint `react-app`.

## Configuração e deploy
- **Vercel**: o front é estático (build do CRA) e `/api/*.js` são as funções. Sem `vercel.json` (rewrites SPA dependem do default da Vercel para CRA).
- **Env vars** (só no servidor): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `JWT_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO` (e-mail pelo Resend; antes `EMAIL`/`EMAIL_PW` do Gmail), `NEXT_PUBLIC_BASE_URL`. O prefixo `NEXT_PUBLIC_` é enganoso (não é Next; no CRA só `REACT_APP_*` iria para o bundle). Não há `.env.example`.
- `.gitignore` padrão do CRA.
- **Local**: `npm start` não serve `/api`. É preciso `vercel dev` com as env vars.
- Sem CI, sem testes, sem Dockerfile.
