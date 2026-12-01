# Proposta de modernização visual e UX

Aprovada por Victor em 2026-12-01. Escopo: **só o frontend**. A API (`/api/*.js`), o banco e o formato dos scripts FortiOS **não mudam** nestas fases.

## Decisões fechadas

| # | Decisão | Escolha |
|---|---|---|
| 1 | Stack de estilos | **Tailwind CSS v4 + shadcn/ui (Radix) + lucide-react + sonner**. Sai MUI, SweetAlert2, react-toastify, react-icons, `App.css`, GIFs |
| 2 | Build | **Vite** (sai react-scripts/CRA) na fase 1 |
| 3 | Linguagem | **JavaScript** (`.jsx`). TypeScript fica para uma fase futura separada |
| 4 | Tema | **Claro e escuro**, com seletor; padrão = preferência do sistema |
| 5 | Tarefas além das 10 últimas | Fora do escopo. Filtros e busca valem sobre as tarefas carregadas |
| 6 | Segurança (auth das APIs, XSS no backend) | Fora destas fases; é o próximo passo depois delas |

Regras de trabalho: **o Victor testa localmente e faz todos os commits**. O Claude Code nunca roda `git commit`, `git push` nem abre PR.

## Princípios

- Menos passos e menos ruído: campos agrupados pelo que o profissional de rede pensa (onde, origem, destino, serviço, ação).
- Mobile de verdade: tudo usável a partir de 360px, sem rolagem horizontal da página.
- Feedback claro: loading, vazio e erro dentro do bloco, nunca a página inteira trocada por "Erro: …".
- Visual sóbrio de ferramenta técnica: roxo da marca (`#AD49E1`, escuro `#7D33A3`) como destaque, neutros, sem GIFs.
- UI e mensagens em pt-BR.

## Stack: o que substitui o quê

| Peça | Substitui |
|---|---|
| Tailwind CSS v4 (`@tailwindcss/vite`) | `App.css` (1083 l.), `ShootingStars.css`, `sx={{width:490}}` |
| shadcn/ui (JS, `components.json` com `"tsx": false`) | MUI (Autocomplete, TextField, Chip, Tooltip) e SweetAlert2. Usar Button, Input, Label, Textarea, Select, Command, Popover, Dialog, AlertDialog, Sheet, Tabs, Badge, Table, Tooltip, Skeleton, Card, Switch, ToggleGroup, DropdownMenu |
| sonner | react-toastify (um único `<Toaster/>`) |
| lucide-react | react-icons e GIFs |
| Vite | react-scripts |

## Responsividade (breakpoints Tailwind: sm 640, md 768, lg 1024)

| Elemento | Celular (< 768px) | Tablet (768–1023px) | Desktop (≥ 1024px) |
|---|---|---|---|
| Navegação | Barra superior com logo + botão de menu; menu em Sheet | Sidebar recolhida (só ícones + tooltip) | Sidebar fixa de 240px, recolhível; conteúdo começa depois dela |
| Formulários | 1 coluna, campos 100% | 1 coluna, max 720px | Origem e Destino lado a lado, max 1040px |
| Lista de tarefas | Cards empilhados | Tabela com colunas essenciais | Tabela completa |
| Detalhe da tarefa | Sheet de baixo, tela cheia | Painel lateral | Painel lateral de 560px |
| Script FortiOS | Bloco com rolagem horizontal própria e Copiar fixo no topo | igual | igual |
| Confirmações | AlertDialog com largura 100% menos margens | max 480px | igual |

Alvos de toque ≥ 40px, foco visível em todos os controles, nenhuma largura fixa em px em campos.

## Mudanças por tela

### Navegação (telas logadas)
- Sidebar com item ativo seguindo a URL (`NavLink`).
- Rodapé: nome da empresa, papel (Pai/Filha), seletor de tema, **Sair que chama `logout()`**.
- Refresh em rota protegida mantém a página (AuthProvider com estado `loading`). `/` → `/tarefas`.
- Guarda por papel: `/firewall` e `/objetos` só para Filha; abas de rede de Configurações só para Pai.
- Um único Toaster.

### Login e redefinição de senha
- Duas colunas no desktop (painel da marca + formulário), uma no celular. Sai ShootingStars e o `body{overflow:hidden}` global (e o `!important` compensando em `index.css`).
- "Esqueci minha senha" em Dialog, com resultado no próprio Dialog.
- "Criar conta" → `<Link>` interno para `/signup` (Planos).
- Reset mostra as regras de senha ao digitar; labels corrigidos.

### Tarefas (Pai e Filha, uma tela)
- Um componente de lista com variante por papel no lugar de `PageSeeAllTasks` e `PageSeeAllTasksRecebidas`.
- Filtro por status (chips com contagem) e busca por nome/localidade (no cliente).
- Data completa com ano; `StatusBadge` e ícone de tipo; constante única `STATUS`.
- Estado vazio com ação ("Envie sua primeira regra" para Filha). 404 de "sem tarefas" tratado como lista vazia.
- Detalhe em Sheet/painel em **JSX** (sem HTML em string): cabeçalho (tipo, nome, status), campos em grade, script em bloco de código.
- **Copiar preserva indentação e quebras** (converter o HTML legado do `script` em texto puro sem colapsar espaços).
- Pai troca status por Select quantas vezes quiser.
- NAT exibido corretamente (valor gravado é 0/1).

### Enviar regra de firewall (Filha)
Blocos em ordem: 1. Localidade (trocar limpa interfaces e objetos) · 2. Origem (interface, objetos, users, grupos) · 3. Destino (interface, objetos sem `macaddr`) · 4. Serviço (portas em chips, MAIÚSCULAS) · 5. Ação (ToggleGroup Permitir/Negar; NAT só com Permitir) · 6. Identificação (nome, descrição, observação).
- Texto pendente com vírgulas vira vários itens, também no submit.
- Barra fixa no rodapé com resumo ("LAN → WAN, 3 objetos, 2 portas, Permitir") e Enviar; mostra o que falta em vez de só desabilitar.
- Payload enviado à API **idêntico** ao de hoje.

### Enviar objeto (Filha)
- Um formulário com seletor de tipo (IP / FQDN / Grupo).
- IP aceita `10.0.0.0/24` ou IP + máscara, com validação real; máscara padrão /32.
- FQDN validado; Grupo com busca nos objetos da localidade.
- Payload idêntico ao de hoje.

### Configurações (Pai)
- Tabs responsivas (viram Select no celular): Informações, Localidades, Interfaces, Importar.
- Localidades e Interfaces usam o mesmo `EditableList`: edição inline, botões de ícone, AlertDialog que diz o que será apagado.
- Importar: Dialog com arrastar e soltar `.txt`, aviso de que substitui interfaces e objetos da localidade, **resumo do resultado** (contagens que a API já devolve), passo a passo do comando de export com Copiar. Remover a chamada a `/api/getLastImportDate` (rota inexistente).
- Informações em cards.

### Ajuda e Planos
- Ajuda: contatos em cards, sem lorem ipsum (aba Atualizações sai).
- Planos: cards responsivos; WhatsApp como `<a>` com `rel="noopener noreferrer"` (sem `<a>` dentro de `<button>`).

## Fases

| Fase | Escopo | Teste manual |
|---|---|---|
| 1. Fundação | CRA → Vite, Tailwind, shadcn/ui, tokens claro/escuro, fonte, sonner. Visual quase igual | `npm install`, `vercel dev`, login e envio de regra como antes; `npm run build` |
| 2. Layout e acesso | Sidebar/gaveta, logout, refresh, guarda por papel, Login, Reset, Planos | Os dois papéis no desktop e em 375px; sair/entrar; refresh em cada rota |
| 3. Tarefas | Lista única, filtros, busca, painel de detalhe, copiar, status | Copiar script e colar (indentação ok), trocar status 2x, lista vazia |
| 4. Formulários | Regra e Objeto com `LocalidadeSelect`, `InterfaceSelect`, `ChipsInput`, validação | Enviar regra e os 3 objetos; comparar script com um anterior |
| 5. Configurações e limpeza | Configurações, Importar, Ajuda; remove MUI, SweetAlert2, toastify, react-icons, `App.css`, GIFs, deps mortas; liga o preflight | CRUD localidade/interface, importar config, tamanho do build |
