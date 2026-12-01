# CLAUDE.md: iSendIt

Contexto completo do sistema para o Claude Code, escrito antes de uma **refatoração total**.
Base: leitura integral do repositório `v1ctorsales/iSendit` no commit `8e24df8` (out/2025): 12 funções de API, 22 arquivos React e todo o CSS.

O detalhamento está em `docs/` e é importado abaixo. **Leia os arquivos importados antes de alterar qualquer coisa.**

@docs/fluxos.md
@docs/api.md
@docs/frontend.md
@docs/dados.md
@docs/estilos-assets-deps.md
@docs/problemas-e-plano.md

---

## 1. O que é

O iSendIt é um sistema de **chamados de segurança da informação** que **gera scripts CLI de FortiGate (FortiOS)** para regras de firewall e objetos de endereço. O público são profissionais de rede e segurança: o cliente pede, e o time que administra o firewall recebe o script pronto para colar.

### Papéis (coluna `empresas.destinataria`)
| | Empresa **Pai** (`destinataria = true`) | Empresa **Filha** (`destinataria = false`) |
|---|---|---|
| Quem é | MSP / time que administra o firewall | Cliente / área solicitante |
| Vê no menu | Ver Tarefas, Configurações, Ajuda | Enviar Regras, Enviar Objetos, Ver Tarefas, Configurações, Ajuda |
| Faz | Recebe as tarefas, copia o script, muda o status. Cadastra localidades e interfaces e **importa o config do FortiGate**. | Abre tarefas de **regra** ou **objeto** (IP, FQDN, Address Group) para uma localidade da pai |
| Dono dos dados de rede | Sim (localidades, interfaces e objetos têm `empresa = uuid da pai`) | Lê via `empresaPai` |

Login = empresa: não existem usuários individuais. Não há cadastro self-service (`/signup` é só uma página de preços).

### Fluxo central
Pai importa o config → Filha escolhe localidade, interfaces e objetos (autocomplete) → API gera o script, grava em `tasks` (`aberto`) e manda e-mail para a pai → Pai copia, aplica e muda o status (`em_andamento`, `concluido`, `cancelado`). Os detalhes de cada passo estão em `docs/fluxos.md`.

## 2. Stack em uma linha
React 18 (CRA, JS) + React Router 6 + MUI 7 (só Autocomplete, TextField, Chip, Tooltip) + CSS global + SweetAlert2 + react-toastify no front; **Vercel Serverless Functions** em `/api` com `@supabase/supabase-js` (anon key), `bcryptjs`, `jsonwebtoken`, `nodemailer` (Gmail) e `formidable` no back; **Supabase Postgres**. Sem testes, sem TypeScript, sem CI. Detalhes em `docs/estilos-assets-deps.md`.

## 3. Mapa de arquivos (resumo; o detalhe função a função está em `docs/api.md` e `docs/frontend.md`)

```
api/
  handleAccount.js              login | forgetPassword | validateToken | setNewPassword
  sendFormFW.js                 cria tarefa de REGRA, gera script "config firewall policy", e-mail
  sendFormData.js               cria tarefa de OBJETO (ip|fqdn|addressGroup), insere em objetos, e-mail
  getTasks.js                   tarefas enviadas (filha): lista 10 / detalhe
  getTasksDestinataria.js       tarefas recebidas (pai): lista 10 / detalhe
  updateOrDeleteTask.js         muda status / apaga (sem checar dono)
  getEmpresaInfo.js             dados da empresa + pai/filhas
  getInterfaceOuLocalidade.js   GET lista localidades/interfaces; POST = IMPORTA config FortiGate (parser)
  sendNewInterfaceOuLocalidade.js / updateInterfaceOuLocalidade.js / deleteInterfaceOuLocalidade.js   CRUD
  handleObjects.js              GET objetos da localidade (autocomplete)
src/
  index.js, App.js (rotas + guarda), router.jsx (wrappers; /tarefas escolhe a página pelo papel)
  contexts/AuthContext.js       sessão (localStorage), login(), logout() (nunca chamado)
  contexts/UuidContext.js       morto
  components/
    SideBar, SlideBarButton                         navegação
    PageLogin, ResetPassword, PagePlano, PageAjuda  páginas simples
    FormRegraFW (958 l.)                            formulário de regra (filha)
    Form (685 l.)                                   formulário de objetos, 3 abas (filha)
    PageSeeAllTasks / PageSeeAllTasksRecebidas      listas e modais de tarefa (filha / pai)
    FormConfiguracoes → Informacoes | EditableLocalidades | EditableInterfaces | ImportarDados
    Botoes/BtnSubmit, ShootingStars, PageTransition (morto)
  App.css (1083 l., global), ShootingStars.css, index.css, img/ (GIFs pesados)
```

## 4. Contratos que a refatoração NÃO pode quebrar sem migração
- **Formato dos scripts FortiOS** (exemplos completos em `docs/api.md` → `sendFormFW` / `sendFormData`). Ao mudar o gerador, compare com um snapshot.
- **Parser de import** (zonas, interfaces com alias, `firewall address`, `firewall addrgrp`) e a regra "membros de zona não viram interface".
- Interfaces extras sempre oferecidas: `any`, `virtual-wan-link`. Objetos com `set macaddr` não aparecem como destino.
- Portas e serviços em MAIÚSCULAS. `set nat` só quando a ação é `accept`. `edit 0` na policy.
- Valores gravados: status `aberto | em_andamento | concluido | cancelado`; tipos `regrafw | ip | fqdn | addressGroup`. As tarefas antigas têm `script` em HTML.
- UI e mensagens em **pt-BR**.

## 5. Top 10 do que está errado (lista completa com arquivo:linha em `docs/problemas-e-plano.md`)
1. **APIs sem autenticação**: o JWT nunca é verificado e o tenant vem do cliente (IDOR total).
2. `updateOrDeleteTask` altera ou apaga qualquer tarefa só pelo id; o import sobrescreve o inventário de qualquer empresa.
3. Token de login aceito como token de reset; logs de hash de senha e JWT.
4. **XSS e injeção de comandos FortiOS** (nada é escapado).
5. **Logout não existe**; refresh numa rota protegida manda para /login.
6. **Zero responsividade** (media query vazia, larguras fixas de 490-600px, sidebar fixa de 20%).
7. Relações por nome em texto: renomear ou apagar uma localidade deixa órfãos.
8. Componentes gigantes e copiados (Form com 3 forms iguais, duas páginas de tarefas duplicadas, 5 cópias de "buscar localidades").
9. `ImportarDados` chama uma rota inexistente; NAT sempre exibido como "Desabilitar"; o copiar script perde a indentação; o modal de status perde os listeners.
10. Código, assets e deps mortos; dados fixos no código (`autor: 'victor@teste.com'`, preços, contatos, lorem ipsum).

## 6. Como trabalhar neste repo
- Rodar: `npm install`, depois `vercel dev` (o `npm start` sozinho não serve `/api`). Env vars: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `JWT_SECRET`, `EMAIL`, `EMAIL_PW`, `NEXT_PUBLIC_BASE_URL`.
- Não há schema no repo: confirme as tabelas no Supabase antes de migrar (`docs/dados.md` tem o schema inferido e uma proposta).
- Siga a ordem de `docs/problemas-e-plano.md`: **Fase 0** (extrair gerador e parser e testar) → **Fase 1** (auth e RLS) → Fase 2 (backend e dados) → Fase 3 (frontend responsivo) → Fase 4 (limpeza).
- Nunca confiar em `uuid`/`empresa`/`empresaPai`/`destinataria` vindos do cliente. Nunca logar token, senha ou hash. Sempre escapar os valores no script e no HTML.
- Commits em pt-BR no estilo existente (`feat: …`, `fix: …`).
