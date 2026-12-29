# Frontend (`src/`)

> **Estado atual (backend fase 3).** A primeira seção abaixo, "Camada de dados", descreve o front de hoje (Vite, shadcn/ui,
> `src/features`, TanStack Query). O resto do arquivo, a partir de "Mapa antigo", é o mapa do front **antes** da
> refatoração (CRA, `src/components/*.jsx`), mantido como referência histórica.

## Idiomas

pt-BR e inglês via `src/i18n` (camada própria, sem biblioteca). Como adicionar texto, região e moeda: `docs/i18n.md`.
Tudo traduzido: site público, Login, Reset (i18n fase 1) e a área logada (fase 2). Logado, vale o idioma salvo da empresa
(Configurações > Preferências); o tema também fica lá (só neste navegador). `api()` manda `X-Idioma`.

## Camada de dados (TanStack Query)

Regra: **dados do servidor só via TanStack Query.** Nenhum componente chama `fetch` nem `api()` direto; o `AuthContext`
guarda só a sessão. O único `fetch` é o de `src/lib/api.js`.

| Arquivo | O que tem |
|---|---|
| `src/lib/api.js` | `api(endpoint, type, payload, { fallback, auth, signal })`: POST com `Bearer`, erros com `status`/`code`, 401 dispara `auth:expired` |
| `src/lib/query-client.js` | `queryClient` único: `staleTime` 30 s, `refetchOnWindowFocus`, `retry` só para rede (status 0) e 5xx, até 2 vezes (4xx nunca repete), mutations sem retry |
| `src/lib/query-keys.js` | `chaves`: a fábrica de chaves (abaixo) |
| `src/App.jsx` | `QueryClientProvider`; devtools só em dev (`import.meta.env.DEV` + `lazy`, fora do bundle de produção) |
| `src/contexts/AuthContext.jsx` | sessão (`isAuthenticated`, `role`, `uuid`, `idioma` da empresa), `login`, `logout`, `setIdiomaDaEmpresa`. Login e logout fazem `queryClient.clear()` antes de mudar a sessão e navegar |
| `src/features/conta/queries.js` | `useMe()` (`account/me`, 5 min; inclui `idioma`, `emailMensagens`, `filhas[].uuid/email/localidades` da Pai e `localidades` da Filha), `useSemLocalidadesTexto()` |
| `src/features/conta/mutations.js` | `useAtualizarPreferencias()` (idioma da empresa), `useAtualizarEmailMensagens()` (avisos por e-mail, otimista), fluxos de senha, `useCadastrar()` (`account/signup`, 013) |
| `src/features/conta/mutations.js` (022) | `useMfaIniciar`, `useMfaConfirmar`, `useMfaDesativar`, `useMfaNovosCodigos` (`gcTime: 0`; os diálogos chamam `reset()` ao fechar: segredo e códigos não ficam na memória nem no `localStorage`) |
| `src/lib/mfa.js` | duas etapas (022): `precisaAtivarMfa(me)` (a notificação), `normalizarCodigo` (espelho do servidor, testado), `agruparSegredo` |
| `src/lib/conta.js` | estado da conta (013): `normalizarConta`, `DIAS_AVISO_TESTE`, o cartão de primeiros passos no `localStorage` |
| `src/features/rede/hooks.js` | `useLocalidades`, `useInterfacesCadastradas` (`[{ nome, tipo, membros }]`, T0), `useInterfaces` (+ `any`; `virtual-wan-link` só se importada/cadastrada, T0 fase 2), `useObjetos` (5 min; `[{ nome, info, categoria }]`), `useInventarioStatus` (T0: `{ importadoEm, temServicos, temRegrasNomes }`; T1: `ngfwModo`, `temPerfis`), `usePrefetchLocalidade` |
| `src/features/rede/mutations.js` | `useCriarItem(type)` (localidades exigem `filha`), `useAtualizarLocalidade()` (nome + Filha, otimista), `useRenomearItem(type)`, `useExcluirItem(type)` (`type` = `localidades` ou `interfaces`), `useImportarConfig` (T0: devolve `contagem` por categoria, `importadoEm` e `objetosDeTarefaMantidos`; `CONTAGEM_IMPORT` = a ordem do resumo), `erroDeCampo`, `IMPORT_MAX_BYTES` |
| `src/features/clientes/queries.js` | `useClientes()` (`account/listClientes`, 5 min, só a Administradora) |
| `src/features/clientes/mutations.js` | `useCriarCliente`, `useAtualizarCliente` (otimista no nome), `useReenviarConvite`, `useExcluirCliente`, `erroDeCampoCliente` |
| `src/features/usuarios/queries.js` | `useUsuarios(clienteUuid?)` (`account/listUsuarios`, 5 min, só Admin) |
| `src/features/usuarios/mutations.js` | `useCriarUsuario`, `useAtualizarUsuario` (otimista no perfil e no nome), `useReenviarConviteUsuario`, `useRemoverUsuario`, `useDesligarMfaUsuario` (022), `erroDeCampoUsuario` (todas recebem `clienteUuid`) |
| `src/features/usuarios/regras.js` | `MAX_NOME_USUARIO`, `PERFIS`, `iniciais`, `tempoRelativo` |
| `src/features/clientes/regras.js` | limites (nome 100, e-mail 254), `emailValido`, `STATUS_CLIENTE`, `FILTROS_STATUS` |
| `src/features/tarefas/queries.js` | `useTarefas({ status, busca, responsavel })` (`useInfiniteQuery`), `useTarefa(id, resumo)`, `useConversa(taskId)` (`useInfiniteQuery` para trás, 15 s), `usePrefetchTarefa`, `useResponsaveis()` (015, 5 min), `useVerificarNome({ localidade, espaco, nome })` (T0 fase 2 e 3: `regra`, `endereco`, `servico`; 300 ms de debounce) |
| `src/features/tarefas/mutations.js` | `useAtualizarStatus` (otimista, com `comentario`), `useEnviarMensagem`, `useMarcarLida`, `useCriarRegra`, `useCriarObjeto` (T1 fase 3: põe o objeto novo, com `pendente`, na lista de objetos em cache), `useDefinirResponsavel` (015, otimista, toast com Desfazer) |

### Chaves

Toda chave começa com `['empresa', uuid da empresa logada]`. Outra conta = outras chaves, e o logout ainda limpa o cache inteiro:
nenhum dado da conta anterior aparece, nem por um instante.

| Chave | Dados | staleTime |
|---|---|---|
| `['empresa', uuid, 'me']` | `account/me` normalizado (`{ propria, filhas, pai }`) | 5 min |
| `['empresa', uuid, 'atividade']` | `account/atividadeSeguranca` (`[{ id, tipo, navegador, pais, em }]`, 022) | 30 s |
| `['empresa', uuid, 'usuarios', 'propria' \| uuidDoCliente]` | `account/listUsuarios` (`[{ id, nome, email, perfil, dono, status, conviteEnviadoEm, ultimoAcessoEm, voce }]`) | 5 min |
| `['empresa', uuid, 'clientes']` | `account/listClientes` (`[{ uuid, nome, email, status, conviteEnviadoEm, localidades, usuarios, iaAtiva, iaAtivadaEm }]`) | 5 min |
| `['publico', 'convite', token]` | `account/validateConvite` (sem cache entre visitas, `gcTime: 0`) | ∞ |
| `['empresa', uuid, 'tarefas', { status, busca, responsavel }]` | páginas de `tasks.list` (`{ tasks, nextCursor, counts? }`) | 30 s |
| `['empresa', uuid, 'responsaveis']` | `tasks.responsaveis` (`[{ id, nome, perfil, voce }]`, só Administradora e Admin do cliente) | 5 min |
| `['empresa', uuid, 'tarefa', id]` | `tasks.get` | 30 s |
| `['empresa', uuid, 'conversa', id]` | páginas de `tasks.mensagens` (`{ eventos, maisAntigos }`, a primeira é a mais recente) | 0 (volta a cada 15 s com o painel aberto na aba Conversa e a aba do navegador visível) |
| `['empresa', uuid, 'localidades']` | Pai: `[{ nome, filha: { uuid, nome } \| null }]`; Filha: `[{ nome }]` (só as dela) | 5 min |
| `['empresa', uuid, 'interfaces', localidade]` | `[{ nome, tipo, membros }]` (sem as extras) | 5 min |
| `['empresa', uuid, 'inventario', localidade]` | `localidades.inventarioStatus` (`{ importadoEm, temServicos, temRegrasNomes }`, T0) | 5 min |
| `['empresa', uuid, 'objetos', localidade]` | `[{ nome, info, categoria, pendente? }]` (`pendente`: `{ tarefaId, numero, status }`, T1 fase 3) | 5 min |
| `['empresa', uuid, 'apelidos-ia', localidade]` | `tasks.listarApelidosIa` (`[{ id, tipo, termo, alvo, existe }]`, 025; só com a lista aberta) | 30 s |
| `['empresa', uuid, 'nomes', localidade, espaco, nome]` | `tasks.verificarNome` (`{ livre, motivo? }`, T0 fase 2; `nome` em minúsculas e sem espaços nas pontas) | 30 s |

Prefixos para invalidar em grupo: `chaves.tarefas(uuid)` (todas as listas, filtros e páginas), `chaves.tarefa(uuid)`
(todos os detalhes), `chaves.interfaces(uuid)`, `chaves.objetos(uuid)`. Para a Filha, `uuid` é o dela, mesmo que os dados
de rede sejam da Pai (o servidor decide pelo token).

### Invalidação

| Escrita | Atualiza na hora (`setQueryData`) | Invalida |
|---|---|---|
| criar localidade | entra na lista (com a `filha`) | localidades; `me` (contagem por Filha) |
| salvar localidade (nome + Filha, Pai) | **otimista**: nome e `filha` da linha; rollback se falhar (toast, menos 409/Filha inválida, que aparecem no campo) | localidades; `me`; se o nome mudou: interfaces e objetos do nome antigo e do novo e todas as listas e detalhes de tarefa |
| renomear localidade | nome trocado na lista | localidades; interfaces e objetos do nome antigo e do novo; todas as listas e detalhes de tarefa (`tasks.localidade` muda) |
| excluir localidade | sai da lista | localidades; `me`; interfaces e objetos dela; tarefas |
| criar cliente | entra na lista | clientes; `me` |
| salvar cliente (nome, e-mail pendente) | **otimista** no nome; rollback + toast (menos erros de campo) | clientes; `me` |
| reenviar convite | | clientes (status e data) |
| ligar / desligar o Pedir com IA (025) | **otimista**: `iaAtiva` na linha; rollback + toast | clientes; `me` só em 409 `ia_indisponivel` |
| mensagem do Pedir com IA (025) | (o formulário e a conversa são estado da página) | nada no sucesso; `ia_desativada`: `me`; 404: localidades; `inventario_desatualizado`: inventário, objetos e interfaces da localidade |
| lembrar / excluir apelido (025) | excluir: sai da lista | apelidos da localidade |
| excluir cliente | sai da lista | clientes; `me`; localidades; com as localidades junto, interfaces e objetos |
| criar usuário | entra na lista | usuários daquela empresa; com `clienteUuid`, também clientes e `me` (contagem "N usuários") |
| trocar perfil / nome de usuário | **otimista** na linha; rollback + toast | usuários daquela empresa (e clientes e `me` com `clienteUuid`) |
| reenviar convite de usuário / remover acesso | remover: sai da lista | idem |
| o próprio nome (`updateMeusDados`) | `me.usuario.nome` e a sessão (`atualizarUsuario`) | `me`; todas as listas de usuários |
| trocar a própria senha / sair dos outros dispositivos (022) | o token salvo vira o da resposta (`trocarToken`), **antes** de invalidar | atividade |
| ativar / desativar as duas etapas (022) | o token (`trocarToken`, **antes** de tudo) e `me.usuario.mfa` (a bolinha some ou volta na hora) | atividade; `me`; todas as listas de usuários |
| gerar novos códigos de recuperação (022) | | `me`; atividade |
| desligar as duas etapas de outra pessoa (022) | `mfaAtiva` na linha | usuários daquela empresa (e clientes e `me` com `clienteUuid`) |
| avisos de chamado novo (Preferências) | **otimista**: `me.emailTarefas`; rollback + toast | `me` |
| criar / renomear / excluir interface | na lista da localidade | interfaces da localidade |
| importar config | | interfaces, objetos e inventário (`inventarioStatus`) da localidade |
| salvar preferências (idioma) | `me.idioma` | `me` |
| avisos por e-mail (Preferências > Notificações) | **otimista**: `me.emailMensagens`; rollback + toast | `me` |
| mudar status (Pai e, desde a 014, Admin do cliente, pelo diálogo com comentário) | **otimista**: a linha em todas as listas em cache, as contagens dos chips e o detalhe; rollback + toast se falhar (o texto fica no diálogo) | todas as listas (contagens refeitas no servidor), o detalhe e a conversa do chamado; `cancelado` também invalida os objetos (o objeto da tarefa sai do inventário). T1 fase 2: com `concluido`, `cancelado` ou saindo de `concluido`, **todos** os detalhes e conversas (os dependentes mudam) |
| enviar mensagem | o evento entra na conversa em cache (a bolha "enviando" e o "Não enviada · Tentar de novo" ficam no componente) | a conversa; se o servidor mudou o status (Cliente respondeu `aguardando_cliente`): listas e detalhe |
| definir / tirar o responsável (015) | **otimista**: `responsavel` da linha em todas as listas em cache e do detalhe; rollback + toast. Sucesso: toast "Responsável alterado." com **Desfazer** (a mesma mutation com o anterior) | todas as listas (filtro e contagens), o detalhe e a conversa (evento novo) |
| marcar conversa como lida | `naoLida = false` na linha em todas as listas em cache | |
| criar regra (Filha) | | listas de tarefas e as verificações de nome (`nomes`); com `dependencias` na resposta (T1 fase 3), também todos os detalhes (o chamado do objeto ganha o dependente). Em **404** (a localidade deixou de ser da Filha): localidades, interfaces e objetos, e o formulário limpa só a localidade. Em 409 `nome_duplicado`: `nomes`; em 409 `inventario_desatualizado`, 400 `objeto_inexistente` e (T1) 400 `perfis_indisponiveis`/`perfil_proxy`: inventário, objetos e interfaces da localidade |
| criar objeto (Filha) | o objeto entra na lista de objetos da localidade com `pendente` (T1 fase 3: o painel Novo objeto o seleciona com o selo antes da volta do servidor) | listas de tarefas; todos os detalhes e conversas (religação, T1 fase 2); objetos da localidade; as verificações de nome (`nomes`). Em **404**: como na regra; em 409 `nome_duplicado`: `nomes`; em 400 `objeto_inexistente`: objetos da localidade |

### Comportamentos

- **Importação T0** (`configuracoes/importar-config.jsx`): acima da área de arquivo, "Última importação: {data}." (ou "ainda não
  foi importada", de `useInventarioStatus`) e, antes do botão, a nota de privacidade (senhas e credenciais não são lidas nem
  guardadas; o arquivo não é guardado). Depois de importar: um quadro por categoria (zonas, zonas SD-WAN, interfaces, endereços,
  grupos de endereço, serviços, grupos de serviço, usuários, grupos de usuário, nomes de regras; só números) e, com zero serviços ou
  zero nomes de regras, o aviso âmbar "Confira se o arquivo foi gerado com os comandos atualizados". Comandos em
  `src/config/fortigate.js` (`SCRIPT_EXPORTACAO`, também no site em /como-funciona).
- **Selo de zona** (`components/forms/interface-badge.jsx`, `InterfaceBadge`): **Zona** (`Layers`, cinza) e **SD-WAN**
  (`Waypoints`, cor primária) ao lado do nome; passar o mouse, focar ou tocar mostra "Zona SD-WAN: wan1, wan2". Na seção Interfaces
  da localidade; a fase 2 da T0 usa o mesmo no formulário de regra.

- **Responsável (015)** (`components/responsavel.jsx`): na lista, coluna **Responsável** (avatar com iniciais, nome, "Você",
  "Sem responsável" em cinza; nos cards, uma linha abaixo da empresa) e o filtro **Todos / Meus / Sem responsável** na URL
  (`?responsavel=meus|sem`) com as contagens (`counts.meus`, `counts.semResponsavel`). No detalhe, aba Detalhes, junto do
  status: Combobox com as pessoas de `useResponsaveis` (nome + perfil; "Sem responsável") e o atalho **Assumir**; responsável
  do outro lado aparece como "João · Cliente X" com a ajuda "Escolher outra pessoa troca o responsável.". Analista do cliente:
  só leitura. O campo vem **antes** do status: sem responsável, o Select de status fica desabilitado com "Defina um
  responsável para poder mudar o status." (o servidor recusa com 422 `sem_responsavel`). Na conversa, o evento é uma linha centralizada com `UserCheck` ("{autor} definiu {nome} como responsável" /
  "{autor} removeu o responsável").

- **Admin do cliente (014):** no detalhe do chamado (`task-detail-sheet.jsx`), o cliente com `isAdmin` vê a seção Script
  (o mesmo `ScriptBlock`, com "Script gerado para a sua administradora aplicar no firewall.") e o mesmo Select de status da
  Administradora (`StatusSelect` com `cliente`): sem "Aguardando cliente" (num chamado nele, a opção aparece só como o status
  atual, desabilitada), diálogo com "A administradora verá este comentário…" e, para Cancelado, a confirmação "Cancelar o
  chamado #N?" com botão destrutivo. O Analista do cliente continua só com o badge e sem script. A mutation é a mesma
  (`useAtualizarStatus`), com as mesmas invalidações.

- **Cadastro e teste (013):** `/cadastro` (`features/cadastro/cadastro-page.jsx`, `PublicOnlyRoute`, `AuthLayout` com o painel
  "Teste o Pro grátis por 14 dias"): Nome da empresa, Seu nome, E-mail de trabalho (sem senha), honeypot `site` (`sr-only`,
  fora do Tab) e `abertoHa`. Enviado: "Confira seu e-mail" com "Não chegou? Reenviar" depois de 60 s e "Usar outro e-mail".
  `/signup` → `/cadastro`; os CTAs de teste (plano Pro, landing, /precos, menu do site, /como-funciona) e o login ("Teste
  grátis por 14 dias") levam para lá (`ROTA_CADASTRO` em `src/config/site.js`). `/convite` com `tipo: 'cadastro'`: "Confirme
  seu e-mail e crie sua senha"; com `iniciouTeste`, marca o cartão **Primeiros passos** (`components/layout/conta-avisos.jsx`,
  nas Tarefas da Administradora, dispensável por usuário).
- **Estado da conta (013):** o `AuthContext` guarda `conta` (do login/convite, no `localStorage` em `conta`); o `AppShell` usa a
  do `me` quando chega (`atualizarConta`). Em teste, os usuários da Administradora veem a **faixa** "Teste do Pro: faltam N
  dias." (âmbar nos 3 últimos; link `/contato?interesse=assinar`; dispensável até o próximo login). Expirada: `ContaInativa`
  no lugar de todas as telas, menu só Preferências (`/configuracoes` mostra as Preferências e, abaixo, a Segurança, para a pessoa poder trocar a senha) e Sair; texto diferente
  para Administradora e cliente. Um 403 `conta_inativa` de qualquer chamada dispara `auth:conta-inativa` (`src/lib/api.js`):
  a conta vira expirada na hora, o `me` é relido e os toasts de erro somem. Informações mostra o bloco **Plano** (Admins da
  Administradora).

- **Usuários e perfis (012):** o `AuthContext` guarda `usuario` (`{ id, nome, perfil, dono }`, no `localStorage` em `usuario`) e
  expõe `perfil` e `isAdmin`; o `AppShell` acompanha o `me` (outro Admin trocou o perfil) com `atualizarUsuario`.
  `ProtectedRoute` aceita `perfil`. Um 403 `perfil` dispara `auth:perfil` em `src/lib/api.js`: toast com a mensagem, **sem**
  logout. Menu igual para os dois perfis; em Configurações o Analista vê só Informações (sem "Gerenciar clientes") e
  Preferências; os Admins também **Usuários** (`?aba=usuarios`, `UserCog`) e, na Administradora, Clientes.
  `UsuariosLista` (`configuracoes/usuarios-lista.jsx`, prop `clienteUuid`) é a aba Usuários e a seção **Acesso** do painel do
  cliente (`?secao=acesso`, `KeyRound`): linhas com iniciais, nome (ou "Sem nome"), e-mail, selos Admin/Analista,
  Proprietário, Você, o status do convite e "Último acesso" (a partir de `sm`); ações num `DropdownMenu` (Tornar Admin/Analista,
  Reenviar convite com 60 s, Remover acesso com `AlertDialog`; proprietário e "Você" mostram o motivo e ficam desabilitados).
  "Adicionar usuário" (`adicionar-usuario-dialog.jsx`): nome, e-mail, perfil (`RadioGroup`, Analista por padrão) e idioma.
  "Adicionar cliente" ganhou **Nome do responsável** (o proprietário). A lista de clientes mostra "N usuários".
- **Primeiro acesso sem nome:** `components/layout/primeiro-acesso-nome.jsx`, um Dialog que não fecha sem salvar o nome
  (`updateMeusDados`). Em `/convite`, com `precisaNome`, o formulário pede **Seu nome** antes da senha.
- **Aba Segurança (022)** (`configuracoes/seguranca-tab.jsx`, `?aba=seguranca`, `ShieldCheck`, para todos os papéis e perfis):
  **Senha** (`trocar-senha-dialog.jsx`), **Sessões** ("Sair dos outros dispositivos", `AlertDialog`) e **Atividade recente**
  (ícone, tipo, navegador, país por `Intl.DisplayNames`, `tempoRelativo` com a data completa no `title`). O `NovaSenhaForm`
  (convite, redefinição e troca) exige 8 caracteres e um especial (`src/lib/senha.js`, testado contra `server/regra-senha.js`).
- **Verificação em duas etapas (022):** seção no topo da aba Segurança (`mfa-secao.jsx`): desligada, `AvisoAmbar` com "Ativar";
  ligada, selo "Ativa desde…", códigos restantes (âmbar com 2 ou menos), "Gerar novos códigos" e "Desativar"
  (`mfa-senha-codigo-dialog.jsx`). `mfa-ativar-dialog.jsx`: senha → QR (`qrcode.react`, carregado só nesse passo, fundo branco
  também no escuro) → códigos (`mfa-codigos.jsx`). Enquanto o servidor confirma e com os códigos na tela, o diálogo não fecha
  (`mfa-travado.js`). Os diálogos ficam montados fora das versões ligada/desligada: a seção muda com eles abertos.
  **Notificação** (`PontoPendente`, `components/layout/ponto-pendente.jsx`): bolinha âmbar no ícone de Configurações (menu,
  recolhido, gaveta e conta inativa, com o motivo no tooltip), na aba e no `Select` do celular (fechado também).
  **Login** (`components/auth/codigo-login-form.jsx`): `login` devolve `{ mfa, desafio }` e `confirmarMfa` abre a sessão.
  Usuários: selo "2 etapas" e "Desligar verificação em duas etapas" no menu da pessoa.
- **Preferências pessoais:** Minha conta (nome, e-mail só leitura, perfil; a senha fica na aba Segurança desde a 022), idioma (vale só para a pessoa), avisos por e-mail (mensagens; chamados novos só na Administradora) e tema.
  Informações mostra "Você entra como {nome} · {perfil}".
- **Conversa:** "Nome · Empresa" em cada bolha (`autorNome`), "Você" nas minhas (`meuUsuario`), "{nome} mudou o status…"; o
  detalhe do chamado mostra "Aberto por {autorNome}".

- **Sessão:** o app abre na hora com a sessão do `localStorage`. O `AppShell` chama `useMe()`, que valida o token em
  segundo plano; um 401 dispara `auth:expired` → `logout()` (cancela e limpa o cache, apaga o storage, vai para /login com o aviso).
  A aba Informações usa o mesmo `useMe()` (sem nova requisição).
- **Tarefas:** filtro de status e busca são do servidor. A busca tem debounce de 300 ms; `placeholderData: keepPreviousData`
  mantém a lista anterior (esmaecida, `aria-busy`) até a nova chegar. Os chips usam `counts` da primeira página.
  "Carregar mais" (tabela e cards) busca a próxima página pelo `nextCursor`. Abaixo da lista, "Mostrando 20 de 57 tarefas."
  (com busca, "N tarefas encontradas", porque as contagens não consideram a busca).
- **Filtros da lista:** os filtros de status e a busca dividem uma linha só; o filtro de responsável fica embaixo, à esquerda.
  Os botões compactam pela largura da lista (`@container`) e a busca ocupa o que sobra: quando estreita, abre por cima dos
  filtros ao receber o foco. Com a lista abaixo de 43rem (tablet, celular), a busca desce.
- **Pai:** a lista volta sozinha a cada 60 s, só com a aba visível e só enquanto há uma página carregada (depois de
  "Carregar mais", refazer todas as páginas a cada minuto não vale a pena; o foco na janela e "Atualizar" continuam).
- **Detalhe:** passar o mouse ou focar uma linha faz `prefetch` do detalhe. O painel abre com a linha da lista como
  `placeholderData` (cabeçalho na hora, campos em skeleton) e completa quando o detalhe chega; com o prefetch, abre completo.
  O painel está na URL: `/tarefas?chamado=<id>&aba=conversa` (o link dos e-mails; `replace` ao abrir e fechar). Fora da página
  carregada, só o id (cabeçalho em skeleton até o `get` chegar); 404 = toast e o parâmetro sai. Cabeçalho "Tipo · #12".
- **Número e "não lida":** cada linha mostra `#12` (`font-mono`, "—" nos legados; coluna "Nº" primeiro na tabela) e, com
  `naoLida`, um ponto na cor primária com "Mensagem nova" para leitor de tela. A busca aceita `#12` ou `12`. Os toasts de envio
  dizem "Chamado #12 enviado!".
- **Abas Detalhes e Conversa** (`task-detail-sheet.jsx`): o Select de status (Pai) abre um Dialog "Mudar status para <badge>" com
  "Comentário (opcional)" ("(obrigatório)" + ajuda em `aguardando_cliente`), `Ctrl/Cmd+Enter` confirma, foco no Textarea; cancelar
  deixa o Select no status atual. **Conversa** (`components/conversa.jsx`): item sintético "Chamado aberto por <Cliente>", bolhas (as
  minhas à direita), eventos de status centralizados com o comentário citado, separadores "Hoje"/"Ontem"/data (`Intl`), rola para o
  fim só se a pessoa já estava lá (senão "Novas mensagens ↓"), `role="log"` + região `aria-live` para mensagens do outro lado.
  Compositor: Enter envia e Shift+Enter quebra a linha (com `pointer: coarse`, só o botão envia), contador acima de 3500, rascunho
  por chamado em memória. Texto sempre puro (`whitespace-pre-wrap`), nunca HTML.
- **Regra só com o inventário (T0 fase 2)** (`regras/enviar-regra-page.jsx`): todos os campos de seleção são restritos ao
  inventário da localidade (`src/lib/inventario.js`, `sugestoesDoCampo`: endereço origem `endereco`/`grupo_endereco`, destino sem MAC,
  serviço `servico`/`grupo_servico`, usuários, grupos de usuários). `ChipsInput` com `allowFreeText={false}`: digitar filtra sem
  diferenciar maiúsculas e entra o nome do inventário (`resolvedorDeNomes`); colar "a, b, c" adiciona os que existem e o resto fica
  no campo com o aviso (envio bloqueado até corrigir). Grupos com o selo "Grupo"; serviços com o `info` (`TCP 443`). Sem MAIÚSCULAS.
  Pesquisa sem resultado: endereço/serviço mostram "Objeto não encontrado…" com **Abrir Enviar objeto** (até a T1 fase 3; agora **Criar novo objeto**, que abre o painel Novo objeto; antes era aba nova,
  `/objetos?localidade=&tipo=ip|servico&nome=`, que a página Enviar objeto lê; tipo desconhecido = IP); o mesmo link aparece abaixo
  do campo (alcançável pelo teclado). Usuário, grupo e interface: "Não encontrado no inventário desta localidade.". Os objetos e o
  `inventarioStatus` voltam ao focar a janela (`refetchOnWindowFocus: 'always'`). Interfaces: `any` + as da localidade; zonas com
  o selo (`InterfaceBadge estatico`) e os membros como texto secundário (a pesquisa acha pelo membro). Nome: contador 0/35 e
  `useVerificarNome` (mensagem no campo, envio bloqueado). `temServicos = false`: aviso âmbar e envio desabilitado; no painel da
  localidade (Administradora), o aviso com "Importar".
- **Perfis de segurança na regra (T1 fase 1)** (`regras/perfis-secao.jsx`, lógica pura em `src/lib/perfis.js`, testada): seção
  depois de Serviço com um Switch "Usar perfis de segurança" (desligada). Perfis individuais (ToggleGroup flow/proxy; Combobox
  restrito ao inventário para SSL/SSH, obrigatório e pré-selecionado com `certificate-inspection` se existir, e AV, Web Filter,
  DNS Filter, Application Control, IPS com "Nenhum") ou Profile Group (um Combobox). AV/Web `proxy` (selo "proxy") só no modo proxy
  (`perfisDisponiveis`); trocar para flow limpa o proxy escolhido com aviso (`trocarInspecao`). Negar: seção fechada com a linha
  "só valem para Permitir" e os valores limpos no reducer. `situacaoDosPerfis(inventarioStatus)`: `policy_based` (aviso da
  especificação) ou `reimportar` (`ngfwModo` null ou nenhum perfil importado); nos dois, a regra segue sem perfis. As faltas
  (SSL, um perfil além do SSL, grupo) entram no "Falta:" e focam o campo. Resumo do envio: "N perfis (flow)" ou "Profile Group X".
  Detalhe do chamado: "Perfis de segurança" (individuais + inspeção) e cada perfil, ou o Profile Group. Importação: contagens das
  7 categorias novas, "Modo NGFW: …" e o aviso sem `system settings`; painel da localidade: linha "Modo NGFW".
- **Dependência de objeto pendente (T1 fase 2)** (`tarefas/dependencias.js`, frases puras testadas nos dois idiomas;
  `components/dependencias.jsx`): lista com **cadeado** (`Lock` âmbar, motivo no `title` e para leitor de tela) nos itens
  `bloqueado`. No detalhe, aviso âmbar no topo para todos ("Este chamado depende do chamado **#N** (criação do objeto **X**)…",
  cancelada: "O objeto **X** foi cancelado (chamado **#N**)…"; `#N` é link para `/tarefas?chamado=<id>`; grupos dizem "este
  grupo"); Administradora e Admin do cliente veem, no lugar do script, o bloco escuro com o motivo e o **Copiar desabilitado**
  (tooltip + `aria-describedby`); no `StatusSelect`, **Concluído** desabilitado com o motivo. Listas **Dependências** e, no
  chamado de objeto, **Chamados que dependem deste**, com `StatusBadge` e link. Conversa: eventos `dependencia` (`cancelada`,
  `religada`, `desbloqueada`) numa linha centralizada com o link; o automático para `aguardando_cliente` tem frase própria.
  Mudar o status para `concluido`/`cancelado` (ou sair de `concluido`) e criar objeto invalidam **todos** os detalhes e conversas
  em cache (os dependentes mudam); 409 `dependencia_pendente` faz o rollback otimista com o toast.
- **Cancelamento em cascata (021)** (`tarefas/dependencias.js`: `partesDaCascata` e o evento `cancelada_cascata` em
  `partesDoEvento`, testados nos dois idiomas; `components/dependencias.jsx`: `AvisoDeCascata`): no diálogo de mudar o
  status para **Cancelado** (Administradora, com comentário, e Admin do cliente, na confirmação "Cancelar o chamado #N?"),
  com `task.cascata` não vazia, um alerta destrutivo acima dos botões: "O chamado #11 depende deste objeto e também será
  cancelado." / "Os chamados #11 e #12 dependem…" (lista com `Intl.ListFormat` no idioma da interface; cada `#N` é link;
  o botão de confirmar aponta para ele com `aria-describedby`). Regras não têm cascata: nada muda. Conversa: o evento
  `cancelada_cascata` (ícone `Ban`) "Cancelado automaticamente porque o chamado #10 (objeto X), do qual este dependia, foi
  cancelado.". `useAtualizarStatus`: com `canceladosEmCascata` na resposta, as linhas e os detalhes em cache viram
  Cancelado na hora (contagens incluídas); as listas, os detalhes e as conversas são invalidados como antes.
- **Log e status da regra (019)** (`regras/enviar-regra-page.jsx`): na seção Ação, dois `Switch` com ajuda: "Registrar todo o
  tráfego" (`logTodo`, desligado) e "Regra habilitada" (`habilitada`, ligado); o resumo do envio só cita o que foge do padrão
  ("log de todas as sessões", "criada desabilitada"). Lista (`task-list.jsx`, `SeloDesabilitada`): selo "Criada desabilitada"
  (`PowerOff`, contorno cinza) ao lado do nome das regras com `habilitada === false`. Detalhe: "Log" e "Status da regra" depois
  do NAT (só quando o chamado tem os valores).
- **Novo objeto sem sair da regra (T1 fase 3)** (`regras/novo-objeto-painel.jsx`, lógica pura em `regras/novo-objeto.js`,
  testada): botão **Novo objeto** (só ícone no celular, `aria-label` com o campo) ao lado de Endereço de origem, Endereço de
  destino e Serviço; "Criar novo objeto" na mensagem "Objeto não encontrado" e abaixo do campo (alcançável pelo teclado) abrem
  o mesmo painel (o link da T0 para Enviar objeto em aba nova saiu). Sheet à direita (`sm:max-w-xl`), tela cheia no celular com
  **Voltar à regra**; foco no título ao abrir, Esc fecha, fechar com alterações pede "Descartar o novo objeto?"; o foco volta a
  quem abriu (ou ao campo, depois de enviar). O conteúdo é o `ObjetoForm` (`objetos/objeto-form.jsx`, o mesmo da página Enviar
  objeto) com `variante="painel"`, `localidadeFixa` (a da regra, só leitura), o tipo sugerido pelo campo e o nome da pesquisa.
  O painel fica **fora** do `<form>` da regra (o submit dele subiria pelo portal) e tem estado próprio: a regra não muda. Enviado:
  toast "Objeto enviado: chamado #N" e o objeto entra selecionado no campo (`selecionarNoCampo`) se o tipo couber (`cabeNoCampo`,
  `src/lib/inventario.js`), senão o toast diz em que campo escolher. Regra enviada com dependência: "Regra enviada (#M). Ela fica
  bloqueada até o chamado #N ser concluído.".
- **Selo "Pendente – chamado #N"** (`components/forms/pendente-badge.jsx`, âmbar, `Clock`): em toda sugestão e chip do
  `ChipsInput` cujo objeto tem `pendente` (`sugestoesDoCampo` repassa): endereços, serviço e membros de grupo. Na sugestão,
  estático (dica no `title` e para leitor de tela); no chip, botão com tooltip "A regra ficará bloqueada até este chamado ser
  concluído." (mouse, foco e toque).
- **Enviar objeto (T0 fase 3)** (`objetos/enviar-objeto-page.jsx`, que desde a T1 fase 3 só lê a URL e mostra o toast; o
  formulário é o `ObjetoForm`): seis tipos em dois grupos de `ToggleGroup` (uma escolha
  só): **Endereços** (IP / Subnet, FQDN, MAC, Grupo; 2 colunas no celular, 4 a partir de `sm`) e **Serviços** (Serviço, Grupo).
  Trocar de tipo mantém nome, localidade, comentário e observação; entre grupo de endereços e grupo de serviços, limpa os membros.
  Lê `?localidade=&tipo=&nome=` (o link da regra). Nome: contador 0/79 e `useVerificarNome` com o espaço do tipo (`endereco` ou
  `servico`; trocar de espaço refaz a checagem), "Já existe um objeto com este nome neste firewall." no campo e envio bloqueado.
  **MAC**: `ChipsInput` livre, cada chip normalizado (`normalizarMac`, `src/lib/net.js`), inválidos ficam com o aviso; até 50.
  **Serviço** (ajuste da T0, vários protocolos): tipo **TCP/UDP/SCTP**, **ICMP** ou **IP**. TCP/UDP/SCTP mostra as linhas
  (`objetos/servico-linhas.jsx`; regras em `src/lib/servico.js`, testadas contra o servidor): protocolo (Select), portas de
  destino e porta de origem opcional da linha; "+ Adicionar protocolo" (foco nas portas da linha nova) e remover (lixeira;
  desabilitada na última linha: mínimo de 1). Erros no campo da linha: obrigatória, inválida, origem, "Porta repetida no
  protocolo TCP: 443." e 16 por protocolo. O resumo da barra é o do inventário (`TCP 2222 8443:1024-65535 · UDP 2222`). ICMP:
  tipo opcional; IP: número do protocolo (`isByte`). No detalhe do chamado, "Portas" lista cada entrada (`TCP 8443 · origem
  1024-65535`), lida de `tasks.porta` nos dois formatos (`portasDoChamado`). **Grupos**: `ChipsInput` restrito (`allowFreeText={false}`, `resolvedorDeNomes`) a
  `enderecoOrigem` (grupo de endereços) ou `servico` (grupo de serviços) do inventário, com "Não encontrado no inventário desta
  localidade." (sem o link da regra). Erros de formato aparecem ao sair do campo; os demais no "Falta:" do envio, com foco no
  primeiro. As regras de MAC e porta são as do servidor (`src/lib/net.test.js` compara as duas).
- **Chamado de objeto da T0 fase 3:** `TIPOS` (`tarefas/constants.js`) ganha `mac` (`Box`, azul), `servico` e `grupoServico`
  (`Cable`, ciano). No detalhe, MAC mostra "Endereços MAC" (lista, de `membros`); serviço mostra Protocolo e, conforme o
  protocolo, "Portas de destino" (lista) + "Porta de origem" (lidas de `porta`, `destino:origem`), "Tipo ICMP" ou "Número do
  protocolo". A lista de chamados não tem filtro de tipo (só o ícone e o rótulo).
- **Formulários de regra e objeto:** trocar de localidade e voltar não refaz a requisição enquanto o cache estiver fresco.
  Destacar uma localidade no seletor (mouse ou setas) faz `prefetch` das interfaces e objetos dela (no formulário de objeto,
  só dos objetos e só nos grupos). `Combobox` aceita `onHighlight(value)` para isso.
- **Sem aba Localidades (011):** as localidades são configuradas a partir do cliente (abaixo). Links antigos
  (`?aba=localidades[&filha=|&localidade=&secao=]`, `?aba=interfaces|importar&localidade=`) são traduzidos por
  `configuracoes/links-antigos.js` (função pura, testada) com `replace`, depois de carregar localidades e clientes (skeleton da aba
  Clientes enquanto isso). "Adicionar localidade" (Dialog com Nome e Cliente) fica no painel do cliente ("Nova localidade para este
  cliente"); depois de criar, "Configurar interfaces e importar" abre o painel da localidade nova em Interfaces.
- **Painel da localidade** (`localidade-painel.jsx`, Sheet à direita `sm:max-w-xl`, tela cheia no celular;
  `?aba=clientes&cliente=<uuid>&secao=localidades&localidade=X&lsecao=geral|interfaces|importar`): Geral (Nome + Cliente num Salvar só
  via `useAtualizarLocalidade`, aviso ao trocar o cliente, zona de perigo com Excluir), Interfaces (`interfaces-secao.jsx`) e Importar
  config (`importar-config.jsx`). Um painel por vez: com `localidade` na URL, o do cliente fica fechado. **Voltar** (topo esquerdo,
  só ícone no celular, `aria-label` "Voltar para <cliente>") volta para o painel do cliente na seção Localidades: `navigate(-1)` se
  chegou por push (`state.voltarParaCliente`, mesmo cliente), senão `replace`; o foco vai para o "Configurar" daquela localidade. O X
  fecha tudo. Voltar ou fechar com alterações não salvas em Geral pede confirmação. Trocar o cliente e salvar troca `cliente` na URL;
  excluir volta para o cliente. Ao renomear, a URL troca para o nome novo junto com a atualização otimista.
- **Configurações > Clientes (Administradora)** (`clientes-tab.jsx`, depois de Preferências): localidades sem cliente aparecem num
  aviso âmbar acima da lista ("N localidades sem cliente: ninguém consegue usá-las.", "Ver" expande a lista com "Configurar", que
  abre o painel sem `cliente` na URL). Busca (`?busca=`), filtro
  de status (`?status=ativos|pendente|sem_convite`), linhas com nome, e-mail, selo de status, "N localidades" e "Gerenciar" (só ícone
  no celular, com `aria-label`). `?novo=1` abre "Adicionar cliente" (nome, e-mail, idioma do convite; 409 no campo E-mail). Criado:
  toast "Convite enviado para {email}." ou aviso com a ação "Reenviar", e o painel do cliente abre em Localidades.
  Painel "Gerenciar" (`cliente-painel.jsx`, `?cliente=<uuid>&secao=geral|localidades`): Geral (nome; e-mail editável só com o convite
  pendente; bloco Convite com "Reenviar" e contagem regressiva de 60 s; zona de perigo com AlertDialog que pede o nome digitado e a
  caixa opcional, desmarcada, "Excluir também as N localidades"), Localidades (as do cliente com "Configurar", que abre o
  painel da localidade com push no histórico, e "Nova localidade para este cliente", com o cliente já escolhido). Fechar com alterações pede confirmação.
  Informações mostra só o resumo "N clientes (M com convite pendente)" e "Gerenciar clientes". No Dialog de localidade, o seletor de cliente mostra "Convite pendente" ao lado do e-mail.
- **Pedir com IA (025, fase 1)** (`configuracoes/ia-do-cliente.jsx`): bloco com `Switch` na seção Geral do painel do cliente, fora
  do `<form>` (que agora só tem nome e e-mail; o Salvar usa `form=`). Grava na hora (`useDefinirIaDoCliente`, otimista); ligar pede
  confirmação com o nome do provedor (`me.ia.provedor`). Sem provedor: desabilitado, menos para desligar. Selo "IA" na lista de
  clientes. Chamados: `SeloIa` (`tarefas/components/selo-ia.jsx`, "Criada com IA") só no detalhe,
  acima do campo "Pedido original do cliente", sempre texto puro (a lista não mostra o selo).
- **Formulários em partes (025, fases 3 e 5):** cada pedido tem um estado puro e testado (`regras/regra-estado.js`,
  `objetos/objeto-estado.js`, `vpn/vpn-estado.js`), um hook com dados, conferências e envio (`use-regra-form.js`, `use-objeto-form.js`,
  `use-vpn-form.js`) e a tela (`RegraForm`, `ObjetoForm`, `VpnForm`: `cabecalho`, `comLocalidade`, `compacto`, `rotuloEnviar`).
  `/firewall`, `/objetos` e `/vpn` só juntam os três. O que a conversa põe no formulário passa por `src/lib/preencher-ia.js`
  (`criarPreenchedor`), igual nos três.
- **Página Pedir com IA (025, fases 3 e 5)** (`/pedir-com-ia`, `src/features/ia`): no menu só com `me.ia.ativa`. A página e a conversa
  não citam tipo nenhum: percorrem o registro `ia/tipos/` (contrato no topo do `index.js`; tipo novo: `docs/ia-novo-tipo.md`).
  - **Dois momentos:** a conversa ocupa a tela; quando o tipo é reconhecido, o formulário entra ao lado (40/60 a partir de 64rem de
    página), em 300 ms. Abaixo disso, entram as abas **Conversa** e **<tipo>**, sem trocar a aba ativa. `use-painel.js` cuida das fases
    (`fechado | abrindo | aberto | fechando`), com limite de 500 ms se o fim da animação não vier; com `prefers-reduced-motion`, direto.
    CSS em `globals.css` (`ia-painel`, `ia-abas`): o formulário já nasce na largura final e só é recortado durante o movimento.
  - **Rascunhos:** os hooks dos três formulários ficam vivos na página; só um aparece. Trocar de tipo não apaga o outro; criar a tarefa
    ou Recomeçar limpa todos.
  - **Outro tipo no meio** (`tipoSugerido`): Trocar, Continuar e, se for objeto numa regra ou VPN, Pedir sem sair (painel Novo objeto,
    `interpretarComo` com `modo: 'painel'`). Formulário vazio: troca sem perguntar. "Não é isso" relê como o tipo escolhido.
  - `ia/conversa-estado.js` (puro, testado): `prepararResposta`, `blocosDaResposta` (a ordem e os textos), `proximoPasso`,
    `naoUsadosDe`, `ehConfirmacao`, `apelidoParaLembrar`, `valoresDoObjeto` e o reducer da conversa.
  - **`aplicarIa`** guarda de qual termo veio cada nome: um termo removido tira só o que ele trouxe, nunca o que a pessoa pôs. Campo de um
    valor só que a pessoa preencheu não é trocado, e a conversa diz isso; clicar numa opção troca.
  - **`naoUsados`:** aviso âmbar nos três tipos, texto puro, na conversa e, nas abas, fixo no alto do formulário. Some quando o termo
    entra num campo (pelo nome, ou pelo endereço do objeto escolhido) ou com Dispensar. Fora das faltas: não impede Criar tarefa.
  - **`conferirInterface`** (só na regra): `form.ia.conferir` guarda o sinal enquanto o termo estiver no campo; `avisoDaInterface` dá o
    aviso no campo, com destaque se a interface estiver vazia ou em `any`. Também não impede o envio.
  - **Nome sugerido** (`nome-livre.js`: `_2`, `_3` se em uso) até a pessoa escrever: `LIBERA_…`/`BLOQUEIA_…`, `HOST_…`, `REDE_…`,
    `FQDN_…`, `TCP_8443`, `VIP_…`. Grupos e VPN: a conversa pergunta.
  - **IA fora do ar** (cota, limite, indisponível, ou duas mensagens seguidas não entendidas): a conversa oferece os três formulários, que
    funcionam sem ela.
  - Antes de enviar, `tirarSegredos` (`src/lib/segredos.js`) limpa a mensagem: a bolha já mostra `[SEGREDO]`.
  - Campo recém-preenchido (`FormField` `realce`): contorno e "Preenchido agora" por 4 s, contados depois da animação.
  - Sair: `beforeunload` e os links do app pedem confirmação. O botão voltar do navegador não é coberto (o `BrowserRouter` não bloqueia).
  - No toque, o foco não volta sozinho ao campo de mensagem (abriria o teclado do aparelho).
- **`/convite?token=`** (`src/components/Convite.jsx`, rota pública): o token sai da URL na hora (`replace`, guardado no state do
  histórico); válido: "Crie sua senha", "{Administradora} convidou {cliente} para o iSendIt.", e-mail só leitura e o formulário de senha
  (`components/auth/nova-senha-form.jsx`, o mesmo do reset), no idioma do convite; aceito: `entrarComSessao` (AuthContext) e
  `/firewall` com "Conta criada. Bem-vindo ao iSendIt!". Inválido: aviso e "Ir para o login". Já logado: aviso com "Sair".
- **Filha sem localidades:** o seletor mostra "Nenhuma localidade associada à sua empresa. Peça à empresa Pai ({nome}) …";
  Informações lista as localidades da Filha (do `me`).
- **Telas de rede:** os hooks mantêm a interface antiga (`data`, `loading`, `error` em texto, `reload`). Uma falha numa
  atualização em segundo plano mantém os dados na tela; o erro só aparece sem dados.
- **Marcador de auditoria (020)** (`src/lib/comentario.js`, espelho do servidor, testado em `comentario.test.js`): o campo de
  comentário da regra (`regra-desc`, máx. 1000) e do `ObjetoForm` (`obj-desc`, máx. 235; vale para Enviar objeto e o painel
  Novo objeto) tem `maxLength`, contador e a ajuda `AjudaDoComentario` (`components/forms/ajuda-do-comentario.jsx`): "O
  identificador ISendIt#<nº do chamado> é adicionado automaticamente ao final do comentário no script.". Texto com `ISendIt#`
  (qualquer caixa) ou acima do limite contado escapado: erro no campo enquanto digita e o envio fica no "Falta:".
- **NAT (023)** (lógica pura em `src/lib/nat.js`, espelho de `server/fortios/nat.js`; os dois são testados juntos em
  `server/fortios/nat.test.js`): seção NAT da regra (`regras/nat-secao.jsx`), no lugar do interruptor, só com Permitir: três
  opções em `RadioGroup` e, em IP pool, o Combobox dos pools com "Novo objeto". `situacaoDoNat(inventarioStatus)`: `ok`,
  `central_nat` (aviso no lugar das opções) ou `reimportar` (só o IP pool desabilitado). Destino: selo **VIP**
  (`components/forms/vip-badge.jsx`), a descrição de cada VIP escolhido abaixo do campo e, em vermelho, o que não serve para a
  origem (`vipsComInterfaceErrada`). Enviar objeto e o painel: grupo **NAT** com VIP e IP Pool (`objetos/nat-campos.jsx`,
  `problemasDoVip`, `problemasDoPool`); sem suporte na localidade, aviso e envio desabilitado. Detalhe do chamado: NAT da regra
  (interface, `IP pool X` ou "Não gerado (Central NAT)") e os campos do VIP ou do pool, de `natInfo`. Importação e painel da
  localidade: contagens novas e a linha do Central NAT.
- **Pedido de VPN (T2 fase 3)** (`/vpn`, só o cliente; `vpn/enviar-vpn-page.jsx`, `vpn/cripto-secao.jsx`): regras puras em
  `src/lib/vpn.js` (opções comparadas com `server/fortios/vpn.js` no teste, `problemasDaVpn`, `payloadDaVpn`, `wansDaLocalidade`) e
  `src/lib/redes.js` (espelho de `server/fortios/redes.js`; os dois rodam os casos de `server/fortios/__fixtures__/casos-redes.js`).
  `servicos: null` no estado = não mexido (vale `ALL`). Problemas `imediato` aparecem ao digitar, os outros depois de tentar enviar
  (o peer inválido, ao sair do campo); erro do servidor com `campos` vai para o campo (`camposDoErro`). `useCriarVpn` põe o túnel em
  cache com `pendente`. **Nenhum campo de PSK** no pedido.
- **Detalhe da VPN, chave e parâmetros (T2 fase 4):** `tarefas/vpn-detalhe.js` (`gruposDaVpn`, puro) monta os grupos de campos.
  `components/script-vpn.jsx` (`ScriptDaVpn`): o campo da PSK acima do `ScriptBlock`, que recebe `transformar` (o texto copiado),
  `impedimento` (motivo ao lado do Copiar desabilitado), `copiado` e `destacar`; sem essas props, ele é o de sempre. Regras em
  `src/lib/psk.js` (`problemaDaPsk`, `gerarPsk`, `inserirPsk`, `LINHA_PSK_PENDENTE`, comparada com a do servidor no teste).
  **A chave só existe no `useState` de `ScriptDaVpn`**: nunca em URL, armazenamento, cache do Query, contexto, `console`, toast ou
  requisição. O campo fica fora de `<form>` e é `type="text"` escondido com `-webkit-text-security`, porque os navegadores oferecem
  salvar o que está em `type="password"` mesmo com `autocomplete="off"`. A aba Detalhes da VPN usa `forceMount` (a chave não some
  ao abrir a Conversa); `key={taskId}` e o desmonte do painel a apagam. `components/parametros-peer.jsx`: quadro de
  `parametrosParaPeer(info, t)` e `textoDosParametros` (`src/lib/vpn.js`). As frases de dependência dizem "VPN" quando o chamado
  referido é de VPN (`tarefas.dependencias.vpn.*`, `mudarStatus.cascataVpn`). Ajuda: "Como pedir uma VPN IPsec".
- **`useCamposDoInventario`** (`regras/campos-do-inventario.jsx`): chips restritos ao inventário + botão e painel Novo objeto,
  usados pela regra e pela VPN. `NovoObjetoPainel` recebe `tela` (`regra | vpn`) para os textos.
- **VPN (024, T2 fase 1):** `removerPsk` (`src/lib/psk.js`, testada) tira as linhas `set psksecret…` do arquivo dentro do
  `useImportarConfig`, antes do envio. Selo **VPN** (`InterfaceBadge`, `LockKeyhole`, verde-azulado) no seletor de interface
  (`SelosDaInterface`), na interface externa do VIP (`tuneisPorNome`) e na seção Interfaces; túnel de chamado aberto mostra também o
  `PendenteBadge` e, na seção Interfaces, fica sem Editar e Excluir (`EditableList`, prop `isLocked`). Resumo da importação:
  Túneis de VPN e Nomes de VPN. Painel da localidade: linha "VPNs" (`vpnImportada`).

---

# Mapa antigo (antes da refatoração do front)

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
