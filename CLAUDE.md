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
| Quem é | MSP / time que administra o firewall. **Na interface: "administradora" / "provider"** | Cliente / área solicitante. **Na interface: "cliente" / "client"** |
| Vê no menu | Ver Tarefas, Configurações, Ajuda | Enviar Regras, Enviar Objetos, Ver Tarefas, Configurações, Ajuda |
| Faz | Recebe as tarefas, copia o script, muda o status. **Cadastra os clientes (convite por e-mail, migration 009)**, cadastra localidades e interfaces, **importa o config do FortiGate** e **associa cada localidade a uma Filha**. | Abre tarefas de **regra** ou **objeto** (IP, FQDN, Address Group) para uma localidade **dela** (associada pela Pai) |
| Dono dos dados de rede | Sim (localidades, interfaces e objetos têm `empresa = uuid da pai`) | Lê via `empresaPai`, só das localidades dela: **cada localidade pertence a uma Filha** (`localidades.filha_uuid`, migration 008; sem Filha = ninguém vê) |

Login = **usuário** desde a migration 012 (`usuarios`: perfis Admin/Analista, um proprietário por empresa; a empresa continua sendo o tenant, `sessao.sub`). Antes da 012, login = empresa. Desde a 013 uma Pai pode se cadastrar em `/cadastro` (teste do Pro de 14 dias; no fim a conta fica desativada, 403 `conta_inativa`, `server/conta.js`; as antigas não têm limite). As outras Pais são
criadas à mão e as Filhas pela Pai (Configurações > Clientes), que recebem um convite e criam a senha em `/convite`.
No código, no banco e no token os nomes continuam Pai/Filha (`papel`, `destinataria`, `filha_uuid`); só o texto visível mudou (glossário em `docs/i18n.md`).

### Fluxo central
Pai importa o config → Filha escolhe localidade, interfaces e objetos (autocomplete) → API gera o script, grava em `tasks` (`aberto`) e manda e-mail para a pai → Pai copia, aplica e muda o status (o Admin do cliente também vê o script e muda o status dos chamados dele, menos `aguardando_cliente`, migration 014; `em_andamento`, `aguardando_cliente`, `concluido`, `cancelado`), com comentário opcional (obrigatório em `aguardando_cliente`) → os dois lados conversam no chamado (linha do tempo cifrada, `tarefa_mensagens`; o Cliente respondendo a um `aguardando_cliente` volta o status para `em_andamento`), com aviso por e-mail que cada empresa liga ou desliga. Cada chamado tem um número por Administradora (`tasks.numero`, `#12`). Os detalhes de cada passo estão em `docs/fluxos.md`.

## 2. Stack em uma linha
React 18 (Vite, JS) + React Router 6 + Tailwind 4 + shadcn/ui (Radix) + sonner + **TanStack Query 5** (dados do servidor, cache e mutations) no front; **Vercel Serverless Functions** em `/api` com `@supabase/supabase-js` (service role, só no servidor), `bcryptjs`, `jsonwebtoken`, e-mail pelo **Resend** (API HTTP via `fetch`, sem SDK; enviado depois da resposta com `waitUntil` de `@vercel/functions`) e `zod` no back (código compartilhado em `/server`, testes com Vitest); **Supabase Postgres** (migrations em `supabase/migrations/`, funções SQL para as operações transacionais). Sem TypeScript, sem CI. Detalhes em `docs/estilos-assets-deps.md`.

## 3. Mapa de arquivos (resumo; o detalhe função a função está em `docs/api.md` e `docs/frontend.md`)

```
api/                            5 funções (backend fase 1), uma por recurso, POST { type, ... }
  account.js                    login | forgotPassword | validateResetToken | setNewPassword | me | regiao | updatePreferencias (idioma, emailMensagens) | signup (013)
                                listClientes | createCliente | updateCliente | resendConvite | deleteCliente | validateConvite | acceptConvite
                                listUsuarios | createUsuario | updateUsuario | resendConviteUsuario | deleteUsuario | updateMeusDados | changePassword
                                encerrarOutrasSessoes | atividadeSeguranca (022)
                                loginMfa | mfaIniciar | mfaConfirmar | mfaDesativar | mfaNovosCodigos | mfaResetUsuario (022, verificação em duas etapas)
  tasks.js                      list (+ bloqueado) | get (script: Pai e Admin do cliente, nunca com dependência pendente; dependencias/dependentes) | createRegra (só inventário, T0; perfis de segurança, T1) | createObjeto (T0: + mac, servico, grupoServico; nome único por espaço) | verificarNome (T0: regra, endereco, servico) | updateStatus (+ comentario; Pai e, desde a 014, Admin do cliente) | delete | mensagens | enviarMensagem | marcarLida | responsaveis | setResponsavel (015)
  localidades.js                list | create | update (nome + Filha) | rename | delete | import (config FortiGate em JSON; T0: categorias, zonas, SD-WAN, serviços, usuários sem senha, nomes de regras; T1: ngfw-mode e nomes dos perfis de segurança) | inventarioStatus
  interfaces.js                 list | create | rename | delete
  objetos.js                    list (+ pendente: chamado não concluído do objeto, T1 fase 3)
server/                         código compartilhado (fora de /api: não vira função)
  http.js (defineEndpoint), auth.js (sessão 8h / reset), env.js, supabase.js (service role),
  mailer.js, segundo-plano.js (waitUntil), empresa.js, acesso.js (exigirLocalidade), validar.js (zod), net.js,
  totp.js (RFC 6238, sem biblioteca), mfa.js (códigos de duas etapas), tentativas.js (limites), eventos-seguranca.js, avisos-seguranca.js,
  fortios/{script,parser,inventario}.js (script em texto puro e escapado; parser e categorias/espaços de nomes da T0),
  fortios/{vpn,redes}.js (T2: script de VPN; contas de rede IPv4),
  fortios/nat.js (023: o único lugar que monta e lê o JSON de NAT), actions/*.js
  cripto.js (AES-256-GCM, índices cegos, impressões), cripto-chaves.js (env CRIPTO_*), campos-cifrados.js (CAMPOS,
  cifrarLinha/decifrarLinha/paraGravar), empresas-por-email.js (busca por email_hash + legado)
scripts/cripto.mjs              npm run cripto -- registrar-chaves | verificar | backfill | rotacionar | reindexar | criar-administradora | decifrar-tudo | migrar-usuarios | liberar-conta | listar-contas | limpar-cadastros | dependencias (T1 fase 2) | desativar-mfa (022)
supabase/migrations/            001 índices, 002 integridade, 003 colunas, 004 funções (aplicadas em 02/12/2026), 005 idioma, 007 localidades_filhas (aplicada), 008 uma Filha por localidade, 009 clientes e convite (as duas aplicadas), 010 criptografia de campos (antes do deploy dela: `docs/deploy-cripto.md`), 011 chamados: número, conversa, aguardando_cliente (depois da 010, antes do deploy: `docs/deploy-chamados.md`), 012 usuários por empresa (depois da 011, antes do script `migrar-usuarios` e do deploy: `docs/deploy-usuarios.md`), 013 cadastro pelo site e teste do Pro (depois da 012 e do `migrar-usuarios`, antes do deploy: mesmo roteiro), 014 status pelo Admin do cliente (`mudar_status_chamado`, antes do deploy: `docs/deploy-cliente-status.md`), 015 responsável pelo chamado (`tasks.responsavel_usuario`, `definir_responsavel_chamado`, antes do deploy: `docs/deploy-responsavel.md`), 016 T0 inventário do FortiGate (`objetos.categoria`/`espaco`, `interfaces.tipo`/`membros`, `localidades.regras_nomes`/`importado_em`, `tasks.protocolo`, `importar_config_t0`; antes do deploy da T0: `docs/deploy-t0.md`), 017 T1 (categorias de perfil, `localidades.ngfw_modo`, `tasks.perfis`, `importar_config_t1`; para a fase 2, `tarefa_dependencias` e eventos `dependencia`; antes do deploy da T1: `docs/deploy-t1.md`), 018 T1 fase 2 (`criar_chamado`: chamado + dependências + objeto + religação numa transação; `mudar_status_chamado` recriada com o bloqueio, o desbloqueio e o cancelamento; depois da 017, antes do deploy da fase 2, e o `npm run cripto -- dependencias` logo depois do deploy: `docs/deploy-t1.md`), 019 log e status da regra (`tasks.log_trafego`/`habilitada`, `criar_chamado` recriada; depois da 018, antes do deploy: `docs/deploy-regra-log-status.md`), 020 marcador de auditoria (`reservar_numero_chamado`, `criar_chamado` recriada gravando o `numero` reservado; depois da 019, antes do deploy: `docs/deploy-auditoria.md`), 021 cancelamento em cascata (`dependentes_em_cascata`, `mudar_status_chamado` recriada cancelando os dependentes não concluídos, evento `cancelada_cascata`; depois da 020, logo antes do deploy: mesmo roteiro), 022 segurança (`tentativas_acesso`, `eventos_seguranca`, colunas `mfa_*` e funções; antes de qualquer teste e do deploy, sem ela o login dá 500: `docs/deploy-seguranca.md`), 023 NAT (categorias `vip`/`grupo_vip`/`ippool`, `localidades.central_nat`, `tasks.nat_info`, `importar_config_nat`, `criar_chamado` recriada; antes do teste e do deploy: `docs/deploy-nat.md`), 024 VPN (`interfaces.tipo = 'vpn'`/`origem`/`tarefa_id`/`detalhes`, `localidades.vpn_nomes`, `tasks.vpn_info`, `importar_config_vpn`, `criar_chamado` e `mudar_status_chamado` recriadas; depois da 023, antes do teste e do deploy da T2: `docs/deploy-t2.md`), 025 Pedir com IA (`empresas.ia_*`, `tasks.criada_com_ia`/`ia_pedido`, `ia_conversas`, `ia_apelidos`, `criar_chamado` recriada; depois da 024, antes do teste e do deploy: `docs/deploy-ia.md`)
supabase/sql/pos-deploy-rls.sql liga o RLS: só depois do deploy; pos-deploy-localidades-filhas.sql apaga a tabela N:N da 007;
                                pos-backfill-cripto.sql (CHECKs de valor cifrado): só depois do backfill conferido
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

> O mapa de `src/` acima é de antes da refatoração do front; o atual está no próprio código (`src/features`, `src/components`).
> Configurações (Pai) tem Informações, Preferências e Clientes (`clientes-tab.jsx`, painel `cliente-painel.jsx`). **Não há mais aba Localidades:** cada localidade é configurada a partir do cliente dono (painel do cliente > Localidades > Configurar abre `localidade-painel.jsx`, seções Geral, Interfaces e Importar config, com "Voltar" para o cliente; URL `?aba=clientes&cliente=&secao=localidades&localidade=&lsecao=`). Localidades sem cliente aparecem num aviso âmbar acima da lista de clientes. Links antigos (`?aba=localidades|interfaces|importar`) são traduzidos por `links-antigos.js` (testado).
> Tarefas: o painel do chamado tem as abas Detalhes e Conversa (`components/conversa.jsx`) e abre pela URL (`/tarefas?chamado=<id>&aba=conversa`, o link dos e-mails); mudar o status abre um diálogo com comentário.
> Camada de dados do front (TanStack Query: `src/lib/query-client.js`, `src/lib/query-keys.js`, `queries.js`/`mutations.js` em `src/features/{conta,rede,tarefas}`): `docs/frontend.md`, "Camada de dados". Deploy: `docs/deploy-backend.md`.

## 4. Contratos que a refatoração NÃO pode quebrar sem migração
- **Formato dos scripts FortiOS**: texto puro gerado por `server/fortios/script.js`, igual linha a linha ao que o admin copiava antes (teste de equivalência contra o gerador HTML legado congelado em `server/fortios/__fixtures__/`), com os valores escapados. MAC, serviço e grupo de serviços (T0 fase 3) seguem o mesmo formato; o contrato deles são os snapshots `buildObjetoScript (T0 fase 3)`. Ao mudar o gerador, rode os testes e explique cada snapshot que mudar.
- **Parser de import** (zonas, interfaces com alias, `firewall address`, `firewall addrgrp` e, desde a T0, SD-WAN, `service custom`/`group`, `user local`/`group` sem nenhuma credencial (do usuário só o `type`, que o `objetos.list` devolve como `type: password`) e os nomes de regras; desde a T1, o `ngfw-mode` de `system settings` (sem a linha = `profile-based`) e só o nome dos `edit` de primeiro nível dos 7 tipos de perfil) e a regra "membros de zona (comum ou SD-WAN) não viram interface".
- **Inventário por categoria** (T0, 016): `objetos.categoria` = `endereco | grupo_endereco | servico | grupo_servico | usuario | grupo_usuario` (linhas antigas = `endereco`) e, desde a T1 (017), `grupo_perfis | perfil_ssl | perfil_av | perfil_web | perfil_dns | perfil_app | perfil_ips` (`info` = `flow`/`proxy` em AV e Web Filter) e, desde a 023, `vip | grupo_vip | ippool` (VIPs no espaço dos endereços; `ippool` no dele); espaços de nomes do FortiOS (`server/fortios/inventario.js`): endereço (address + addrgrp), serviço (custom + group), usuário, grupo de usuário e cada categoria de perfil. `interfaces.tipo` = `interface | zona | sdwan` e, desde a 024, `vpn`.
- **VPN na importação** (024, T2 fase 1): `set type tunnel` = `tipo: 'vpn'` (inclusive `ssl.root`); nomes de phase1 e phase2 em
  `localidades.vpn_nomes` (cifrado; sempre preenchido pela importação, `[]` inclusive; null = importada antes da T2);
  `interfaces.detalhes` (cifrado) só nas zonas SD-WAN. **A chave pré-compartilhada (PSK) nunca chega ao servidor**: não existe
  campo, coluna, log nem e-mail com ela, o parser não lê nenhum `set` de `vpn ipsec` e o front apaga as linhas `psksecret` do
  arquivo antes do envio (`src/lib/psk.js`). Túnel de chamado não concluído (`origem = 'tarefa'`): não se renomeia nem exclui
  (409 `interface_de_chamado`).
- **Pedido de VPN** (T2 fase 2, `tasks.createVpn`, `docs/api.md`): o formato de `buildVpnScript` (`server/fortios/vpn.js`, snapshots) e
  a linha exata `LINHA_PSK_PENDENTE`, sem aspas, que o front troca ao copiar. Redes só de sub-redes (`server/fortios/redes.js`).
  Formulário em `/vpn` (fase 3), sem campo de chave. **No detalhe do chamado (fase 4), a PSK vive só no `useState` de
  `ScriptDaVpn`** e entra só no texto copiado (`inserirPsk`): nunca em URL, armazenamento, cache, contexto, `console` ou requisição.
  "Parâmetros para o peer" (`parametrosParaPeer`) sai para terceiros: sem nomes internos e sem a chave. `vpn` não está em `TIPOS_OBJETO`, mas tem dependentes (`TIPOS_COM_DEPENDENTES`).
- **Perfis de segurança na regra** (T1 fase 1): `perfis` opcional em `createRegra` (`individual`: `inspecao` flow|proxy, `ssl` obrigatório e ao menos um de av/web/dns/app/ips; `grupo`: só `grupo`); só com `accept` (400 `perfis_deny`), só em localidade `profile-based` (400 `perfis_indisponiveis`, `motivo` `policy_based` | `reimportar`), nomes do inventário da categoria (400 `objeto_inexistente`, campo `perfis.<chave>`), AV/Web `proxy` só com inspeção proxy (400 `perfil_proxy`). Linhas no script depois de `set users`/`set groups` e antes de `set nat`; regra sem perfis = script de antes (snapshots `buildPolicyScript (T1, perfis de segurança)`). `tasks.perfis` cifrado.
- **NAT** (023, `docs/api.md`): `natPool` em `createRegra` (com `nat: enable` e `accept`) gera `set ippool enable` e `set poolname`
  depois de `set nat "enable"`; regra sem pool, sem VIP e sem Central NAT = script de antes. VIP e grupo de VIP só no destino, e a
  interface do VIP tem que casar com a de origem (400 `vip_interface`). `localidades.central_nat`: `true` = regra sem nenhuma linha
  de NAT, `tasks.nat` null, e NAT, IP pool e VIP recusados (400 `nat_indisponivel`); null = só IP pool, VIP e os pedidos deles
  esperam a reimportação. Tipos de chamado `vip` e `ippool`; o IP pool usa `set comments` (plural). O JSON de `tasks.nat_info` e do
  `info` desses objetos é cifrado e só `server/fortios/nat.js` o interpreta (front: `src/lib/nat.js`, só regras de formulário).
- **Pedir com IA** (025; `docs/api.md`, fluxos 37 e 38, `docs/deploy-ia.md`; tela `/pedir-com-ia`, `src/features/ia`): só `server/ia/provedor.js` sabe o provedor em uso (nenhum outro arquivo fora de
  `server/ia/` cita provedor, modelo ou SDK); sem provedor configurado o recurso some e o resto segue. Desligado por padrão, a
  Administradora liga por cliente (`setClienteIa`). Nunca logar o texto da pessoa, a resposta da IA, nomes do inventário nem
  chaves; nenhuma chave com prefixo `VITE_`. **A IA só separa a frase em campos** (`conversarIa`): tudo o que sai passa por
  `server/segredos.js` e `server/ia/mascarar.js`, quem acha o objeto é `server/ia/casar.js`, e só o achado exato preenche; parecido é opção.
  Tipos de pedido (`regra`, `objeto`, `vpn`): um arquivo cada em `server/ia/tipos/` e em `src/features/ia/tipos/`, com os mesmos ids; o motor, a página e a conversa não citam
  nenhum (passo a passo de um tipo novo: `docs/ia-novo-tipo.md`). O que o iSendIt não
  oferece (3DES, DH 2) é `nao_suportado`, nunca o mais próximo. **A chave da VPN sai no navegador**, antes do envio
  (`src/lib/segredos.js`, igual ao do servidor); não pega tudo (`docs/cripto.md`). O selo
  (`conversaIa`) nunca impede nem afrouxa um pedido. Na tela, quem cria é sempre o botão do formulário (os mesmos `RegraForm`,
  `ObjetoForm` e `VpnForm` das outras páginas); o aviso `naoUsados` nunca impede o envio; os textos são do dicionário, e só `pergunta` é texto livre da IA, sempre como texto puro.
- **Dependência de objeto pendente** (T1 fase 2, 018): regra (endereços de origem/destino e serviços) e grupos (membros) que usam
  objeto de chamado ainda não concluído (`objetos.origem = 'tarefa'`) gravam `tarefa_dependencias` na mesma transação do chamado
  (`criar_chamado`). **Bloqueado** = alguma dependência não `concluido` (cancelada inclusive): `get` sem `script`/`script_formato`
  para todos (`bloqueado`, `dependencias`), e-mail de chamado novo sem o script, `concluido` = 409 `dependencia_pendente` (na
  função SQL). Concluir o objeto desbloqueia (evento `desbloqueada` + e-mail ao responsável ou à Administradora); cancelar punha os
  dependentes em `aguardando_cliente` (evento `cancelada`, até a 021); pedir de novo o mesmo nome/espaço religa (`religada`). Apagar objeto
  com dependentes = 409 `tem_dependentes`. Nenhum caminho da API entrega o script de um chamado bloqueado.
  **Desde a 021, cancelar cancela em cascata** (no banco, `mudar_status_chamado`) todo dependente direto ou indireto ainda
  aberto (evento `cancelada_cascata`, objetos dele fora do inventário, e-mail sem script ao cliente e ao responsável); nenhum
  chamado novo vai para `aguardando_cliente` por objeto cancelado. `get` devolve `cascata` (o que o diálogo mostra).
- **Novo objeto sem sair da regra** (T1 fase 3, sem migration): o painel do formulário de regra usa o `ObjetoForm` e o
  `createObjeto` de Enviar objeto (um formulário só). `objetos.list` devolve `pendente: { tarefaId, numero, status }` nos objetos
  de chamado não concluído (selo "Pendente – chamado #N"; uma consulta, sem N+1) e `createRegra`/`createObjeto` devolvem
  `dependencias: [{ id, numero }]`. O vínculo objeto → regra é a dependência gravada no envio da regra (`docs/fluxos.md`, 27).
- **Log e status da regra** (019): `createRegra` aceita `logTodo` (padrão false) e `habilitada` (padrão true), booleanos; o script
  **sempre** traz `set logtraffic all|utm` e `set status enable|disable`, nessa ordem, depois de `set nat` (ou de `set service`/perfis
  no deny) e antes de `set comment` (as outras opções de log do FortiOS não aparecem). Gravados em `tasks.log_trafego`
  (`all | utm`) e `tasks.habilitada` (texto, não cifrados; null nos antigos e nos de objeto); `list` devolve `habilitada` (selo
  "Criada desabilitada"), `get` os dois. O teste de equivalência com o gerador legado tira só essas duas linhas.
- **Marcador de auditoria** (020): todo script novo sai **sempre** com `set comment`, terminando em `ISendIt#<nº do chamado>`
  (`Texto | ISendIt#123` ou só `ISendIt#124`; `comentarioComMarcador`, escapado uma vez). O número é reservado
  (`reservar_numero_chamado`) depois de toda validação e antes do script; `buildPolicyScript`/`buildObjetoScript` exigem
  `numeroChamado`. O comentário do usuário não pode conter `ISendIt#` (qualquer caixa) e vai até 1000 (regra) / 235 (objeto),
  contados escapados; `tasks.descricao` guarda só o texto. O teste de equivalência compara com o legado + o marcador.
- **Verificação em duas etapas** (022, opcional por pessoa, `docs/api.md`): com ela ligada, o `login` devolve **só** `{ mfa: true,
  desafio }` (5 min, morre com a troca da senha) e a sessão só sai no `loginMfa`; nenhum outro caminho dá token só com a senha
  (menos aceitar o convite). Segredo cifrado e só na resposta de `mfaIniciar`; código do app e de recuperação valem uma vez;
  redefinir a senha não desliga. TOTP SHA-1/6 dígitos/30 s e o formato do hash dos códigos (`sha256("<id>:<código>")`) não
  mudam sem derrubar quem já ativou. O QR é desenhado no navegador.
- Interface extra sempre oferecida: `any` (desde a T0 fase 2, `virtual-wan-link` só aparece se veio da importação ou foi cadastrada). Objetos com `set macaddr` não aparecem como destino.
- **Regra só com o que existe no firewall** (T0 fase 2): interfaces, endereços, serviços, usuários e grupos do inventário da localidade, conferidos no servidor (`server/regra-inventario.js`, 400 `objeto_inexistente`); nome da regra único (lista importada e chamados, 409 `nome_duplicado`); localidade sem serviços = 409 `inventario_desatualizado`.
- **Objeto com nome único no espaço** (T0 fase 3, 7b): sem diferenciar maiúsculas, contra o inventário (importado e de chamados não concluídos) e os chamados abertos do mesmo espaço (409 `nome_duplicado`; antes era `duplicado`, exato pelo hash). Membros de grupo de endereços e de serviços só do inventário (400 `objeto_inexistente`).
- Serviços com o nome **exato** do inventário (o contrato antigo de MAIÚSCULAS acabou na T0 fase 2; tarefas antigas não mudam). `set nat` só quando a ação é `accept`. `edit 0` na policy.
- Valores gravados: status `aberto | em_andamento | aguardando_cliente | concluido | cancelado` (`aguardando_cliente` desde a 011); tipos `regrafw | ip | fqdn | addressGroup | mac | servico | grupoServico | vip | ippool | vpn` (`vpn` desde a 024, com o pedido em `vpn_info`; `vip` e `ippool` desde a 023; os três anteriores desde a T0 fase 3: MAC em `membros`; serviço em `protocolo` + `porta`, que guarda as faixas `destino[:origem]`, o tipo ICMP ou o número do protocolo; desde o ajuste de vários protocolos (`linhas`), `protocolo` = `TCP/UDP` e `porta` = `TCP 2222 · UDP 53` quando há mais de um protocolo (com um só, o formato de antes); grupo de serviços em `membros`). `tasks.script_formato`: `'html'` nas tarefas antigas (e nas que o código antigo ainda grava), `'texto'` nas novas; o front só passa por `scriptToText` as `'html'`.
- **Campos cifrados** (migration 010, `docs/cripto.md`): as colunas de `CAMPOS` (`server/campos-cifrados.js`: `tasks` ip, máscara em
  `mascara_cifrada`, membros, fqdn, porta, interfaces, objetos, user, grupo, descricao, observacao, script, autor e, desde a 016, protocolo e, desde a 017, perfis e, desde a 023, nat_info e, desde a 024, vpn_info;
  `objetos` nome e info; `empresas.email`; `usuarios` email e, desde a 022, mfa_segredo; `tarefa_mensagens.texto`, desde a 011; `interfaces.membros` e `localidades.regras_nomes`,
  desde a 016; `interfaces.detalhes` e `localidades.vpn_nomes`, desde a 024; `tasks.ia_pedido`, `ia_conversas.conteudo` e
  `ia_apelidos.termo`/`alvo`, desde a 025) são gravadas como `enc:<kid>:<iv>:<tag>:<dados>` (AES-256-GCM, AAD `isendit:<tabela>.<coluna>`); `email_hash` e
  `nome_hash` são HMAC com a chave de índice (`nome_hash` por espaço de nomes desde a 016: `indiceObjetoNoEspaco`). A API devolve tudo decifrado, igual a antes. Mudar o formato, a AAD, a normalização dos
  índices ou o mapa exige backfill/reindexação (script) e, no mapa, CHECK novo. **Login não diferencia maiúsculas** (pelo hash).
- UI em **pt-BR e inglês**, via `src/i18n` (`docs/i18n.md`); todo texto novo entra nos dois dicionários. Mensagens do servidor ainda em pt-BR (fase 2 da i18n).

## 5. Top 10 do que está errado (lista completa com arquivo:linha em `docs/problemas-e-plano.md`)
1. ~~**APIs sem autenticação**~~ (resolvido no backend fase 1: token verificado, tenant do token).
2. ~~`updateOrDeleteTask` altera ou apaga qualquer tarefa; o import sobrescreve qualquer empresa~~ (resolvido no backend fase 1).
3. ~~Token de login aceito como token de reset; logs de hash de senha e JWT~~ (resolvido no backend fase 1).
4. ~~**XSS e injeção de comandos FortiOS**~~ (resolvido no backend fase 2: script em texto, `escapeFortiValue`, quebra de linha recusada).
5. **Logout não existe**; refresh numa rota protegida manda para /login.
6. **Zero responsividade** (media query vazia, larguras fixas de 490-600px, sidebar fixa de 20%).
7. Relações por nome em texto (ainda sem FK). ~~Renomear ou apagar uma localidade deixa órfãos~~ (resolvido no backend fase 2: `renomear_localidade`/`excluir_localidade` numa transação).
8. Componentes gigantes e copiados (Form com 3 forms iguais, duas páginas de tarefas duplicadas, 5 cópias de "buscar localidades").
9. `ImportarDados` chama uma rota inexistente; NAT sempre exibido como "Desabilitar"; o copiar script perde a indentação; o modal de status perde os listeners.
10. Código, assets e deps mortos; dados fixos no código (`autor: 'victor@teste.com'`, preços, contatos, lorem ipsum).

## 6. Como trabalhar neste repo
- Rodar: `npm install`, depois `vercel dev` (o `npm run dev` sozinho não serve `/api`). Env vars em `.env.example`: `NEXT_PUBLIC_SUPABASE_URL` (ou `SUPABASE_URL`), `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO` (as três de e-mail são opcionais), `NEXT_PUBLIC_BASE_URL` e as de criptografia, **obrigatórias e iguais nos 3 ambientes**
  (o banco é um só): `CRIPTO_CHAVES`, `CRIPTO_CHAVE_ATIVA`, `CRIPTO_INDICE_CHAVE` (`CRIPTO_INDICE_CHAVE_ANTERIOR` só na troca do índice). O `vercel dev` lê as variáveis do ambiente Development do projeto na Vercel, não do `.env.local`.
- Testes: `npm test` (Vitest, `server/**/*.test.js`, `src/**/*.test.js`, `scripts/**/*.test.mjs`). Os snapshots de `server/fortios` são o contrato do formato dos scripts e do parser.
- Schema real do banco: `docs/schema-atual.md` (use-o, não o inferido de `docs/dados.md`).
- **Banco = produção.** Migrations novas em `supabase/migrations/NNN_nome.sql`, compatíveis com o código no ar (só índices, colunas nullable ou com default, funções novas, constraints `NOT VALID`), com a consulta que confere os dados antes de cada constraint/índice único. Quem aplica é o Victor, no SQL Editor; não dependa de uma migration antes da confirmação. Funções SQL: `security invoker`, `set search_path = public`, `execute` só para `service_role`; erros de negócio com SQLSTATE próprio (`IS404`, `IS409`) traduzidos no servidor.
- **API:** no máximo 12 arquivos em `/api` (Vercel Hobby). Um endpoint por recurso com `type` no body, sempre via `defineEndpoint` (`server/http.js`); código compartilhado em `/server`. Toda ação declara `papeis` e um schema zod. Detalhes em `docs/api.md`.
- O tenant **sempre** vem do token (`sessao.sub`, `empresaDona(sessao)`), nunca do body. O servidor usa a service role (ignora RLS): o isolamento é responsabilidade do código.
- **Criptografia:** nenhuma escrita numa coluna de `CAMPOS` sem `paraGravar`/`cifrarLinha`, e toda leitura delas (inclusive todo `select`
  de `empresas` com `email`) passa por `decifrarLinha` antes de usar ou devolver. Busca por e-mail só por `empresasPorEmail`; duplicidade
  de objeto pelo `nome_hash` (+ legado). Nunca logar valor decifrado, chave, IV ou hash. Coluna sensível nova = entra em `CAMPOS`.
  Administradora nova só pelo `npm run cripto -- criar-administradora` (INSERT manual com e-mail em texto é barrado depois do pós-backfill).
  Chave perdida = dados perdidos: backup em `docs/cripto.md`.
- **Duas etapas:** nunca logar nem devolver segredo, código ou desafio; `mfa_segredo` só no `select` de quem confere o código. Senha ou
  código errado em ação autenticada é 400, nunca 401 (um 401 desloga o front).
- Nunca devolver `error.message` do Supabase ao cliente (use `falhaNoBanco`); logs só com `console.error` resumido.
- Siga a ordem de `docs/problemas-e-plano.md`: **Fase 0** (extrair gerador e parser e testar) → **Fase 1** (auth e RLS) → Fase 2 (backend e dados) → Fase 3 (frontend responsivo) → Fase 4 (limpeza).
- Nunca confiar em `uuid`/`empresa`/`empresaPai`/`destinataria` vindos do cliente. Nunca logar token, senha, hash ou conteúdo de arquivo importado. Sempre escapar os valores no HTML (`escapeHtml` nos e-mails) e no script FortiOS (`escapeFortiValue`; campos de script validados com `texto(..., { linha: true })`).
- **Front: dados do servidor só via TanStack Query.** Nada de `fetch`/`api()` em componente nem dado de servidor em contexto (o `AuthContext` é só sessão). Leituras em `queries.js` e escritas em `mutations.js` da feature, chaves sempre de `chaves` (`src/lib/query-keys.js`, começando por `['empresa', uuid]`), e toda mutation invalida exatamente o que mudou no servidor (tabela em `docs/frontend.md`). O único `fetch` é o de `src/lib/api.js`.
- Commits em pt-BR no estilo existente (`feat: …`, `fix: …`).
