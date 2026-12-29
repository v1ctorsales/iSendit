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
                   signup (013)
                   listClientes | createCliente | updateCliente | resendConvite | deleteCliente | validateConvite | acceptConvite
                   setClienteIa (025, Pedir com IA)
                   listUsuarios | createUsuario | updateUsuario | resendConviteUsuario | deleteUsuario | updateMeusDados | changePassword
                   encerrarOutrasSessoes | atividadeSeguranca (022)
                   loginMfa | mfaIniciar | mfaConfirmar | mfaDesativar | mfaNovosCodigos | mfaResetUsuario (022, duas etapas)
  tasks.js         list | get | createRegra | createObjeto | createVpn (T2) | updateStatus | delete | mensagens | enviarMensagem | marcarLida
                   responsaveis | setResponsavel (015) | verificarNome (T0 fase 2)
                   conversarIa | salvarApelidoIa | listarApelidosIa | excluirApelidoIa (025)
  localidades.js   list | create | update | rename | delete | import | inventarioStatus (T0)
  interfaces.js    list | create | rename | delete
  objetos.js       list (+ pendente, T1 fase 3)
server/
  env.js           variáveis de ambiente (validadas no carregamento; as CRIPTO_* via cripto-chaves.js)
  cripto.js        AES-256-GCM (cifrar/decifrar, CriptoError), índices cegos (indiceEmail, indiceObjeto), conferirImpressoes
  cripto-chaves.js leitura e validação das variáveis CRIPTO_* (só nomes nos erros)
  campos-cifrados.js  CAMPOS (o mapa único das colunas cifradas), cifrarLinha, decifrarLinha(s), paraGravar, garantirObjetosCifrados
  empresas-por-email.js  busca de empresa por e-mail (email_hash e, no legado sem hash, o texto puro)
  supabase.js      cliente único com a service role + falhaNoBanco()
  http.js          HttpError + defineEndpoint({ actions }) (lê X-Idioma)
  i18n.js          mensagens e e-mails em pt-BR e en: msg, bloco, m (marcador zod), traduzir
  auth.js          tokens de sessão (8h, por usuário desde a 012) e de reset (30 min, uso único)
  sessao.js        carregarSessao(token): o usuário da sessão do banco a cada requisição (RPC sessao_usuario, 012)
  convites.js      convite por usuário (012): senha aleatória, 60 s / 30 por hora, e-mails de convite de cliente e de usuário
  usuario-proprietario.js  linha do usuário proprietário de uma empresa (migrar-usuarios e testes)
  conta.js         estado da conta (013): DIAS_TESTE, estadoDaConta, exigirContaAtiva (403 conta_inativa)
  empresa.js       empresaDona(sessao)
  acesso.js        exigirLocalidade(sessao, nome): Filha só usa localidade dela (`filha_uuid = sub`; 404 se não)
  mailer.js        enviarEmail() pela API do Resend (fetch, devolve { id }), escapeHtml()
  segundo-plano.js emSegundoPlano(promessa): waitUntil da Vercel, ou await onde não houver
  validar.js       helpers zod (texto, textoOpcional com { linha }, chave, taskId, STATUS, CONTROLE)
  net.js           cidrToMask
  fortios/script.js   buildPolicyScript, buildObjetoScript (texto puro), escapeFortiValue, separarLista, cleanAlias
  fortios/redes.js    redes IPv4 dos pedidos de VPN (T2): sub-rede do `info`, expansão de grupos, sobreposição (puro)
  fortios/vpn.js      buildVpnScript, LINHA_PSK_PENDENTE, opções e leitura de `tasks.vpn_info` (T2)
  fortios/parser.js   parseFortigateConfig(texto) → { zonas, interfaces, objetos }
  fortios/__fixtures__/script-html-legado.js   gerador HTML antigo, congelado, só para o teste de equivalência
  actions/account.js, actions/tasks.js, actions/rede.js   as ações de cada endpoint
  actions/clientes.js   clientes da Administradora e convite (espalhadas em accountActions)
  actions/conta-comum.js   regra da senha, nome da pessoa, colunas e resposta do login, gravarSenha (login, convite, reset, troca)
  regra-senha.js   regra das senhas novas (022): SENHA_MIN 8, SENHA_MAX 200, SENHA_ESPECIAL (o script e o front usam a mesma)
  ia/provedor.js   Pedir com IA (025): o único arquivo que sabe o provedor em uso; ia/{groq,gemini,anthropic,comum}.js
  ia/{conversa,motor,interpretar,mascarar,casar,apelidos,termos,cripto-vpn}.js   da mensagem do cliente aos campos do pedido (025)
  ia/tipos/{index,regra,objeto,vpn,comum}.js   os tipos de pedido: um arquivo por tipo, sem o motor citar nenhum (fase 4)
  segredos.js      tira senhas e chaves de um texto; cópia de src/lib/segredos.js (um teste compara)
  validar-pedido.js   regras dos campos digitados de objeto e VPN (schemas de tasks.js e Pedir com IA)
  requisicao.js    IP, país e resumo do navegador dos headers (puro)
  tentativas.js    limite de tentativas (022): contarTentativa (429 muitas_tentativas), liberarTentativas
  eventos-seguranca.js  registrarEvento (atividade recente; em segundo plano, nunca lança)
  avisos-seguranca.js   e-mails de segurança: senha alterada e os da verificação em duas etapas (tag `seguranca`)
  totp.js          TOTP (RFC 6238) e base32, sem biblioteca
  mfa.js           duas etapas: normalizarCodigo, gastarCodigo (uso único), códigos de recuperação, limite e avisos
  actions/seguranca.js  changePassword, encerrarOutrasSessoes, atividadeSeguranca (022; espalhadas em accountActions)
  actions/mfa.js   mfaIniciar, mfaConfirmar, mfaDesativar, mfaNovosCodigos (espalhadas em accountActions)
  actions/cadastro.js   signup (013): cadastro de Administradora pelo site, honeypot, limites por IP e total
  actions/usuarios.js   usuários da empresa e dos clientes, os próprios dados e a troca de senha (012; espalhadas em accountActions)
  test/            Supabase falso em memória (com as funções SQL em JS), helper para chamar handlers e cripto-banco.js
scripts/cripto.mjs registrar-chaves | verificar | backfill | rotacionar | reindexar | criar-administradora | decifrar-tudo | migrar-usuarios
```

## Contrato comum (`defineEndpoint`)

- Só `POST` (405 nos outros) com `Content-Type: application/json` (415). Toda resposta tem `Cache-Control: no-store`.
- Corpo: `{ "type": "<ação>", ...campos }`. `type` desconhecido: 400 `Ação desconhecida`.
- Ações autenticadas exigem `Authorization: Bearer <token de sessão>`. Sem token, token expirado, inválido ou de formato antigo (sem `purpose`): **401**.
- `papeis` da ação: papel da sessão fora da lista = **403** `papel`.
- `perfis` da ação (012): perfil do usuário fora da lista = **403** `perfil`. **Padrão `['admin']`**: toda ação autenticada é só
  de Admin, menos as que declaram `perfis: ['admin', 'analista']` (tabela em "Usuários e perfis"; um teste percorre todas as
  ações dos 5 endpoints contra ela).
- **Conta da Administradora (013):** a sessão traz `conta` (`server/conta.js`), lida do banco junto com o usuário. Conta
  **expirada** (`empresas.acesso_ate` vencido, da Administradora ou da Administradora do cliente) = **403** `conta_inativa`
  com `motivo` (`teste_encerrado` | `expirada` | `administradora_inativa`; nesse último, também `administradora`, o nome),
  menos nas ações com `contaInativa: true`: `me`, `updatePreferencias`, `updateMeusDados`, `changePassword`,
  `encerrarOutrasSessoes`, `atividadeSeguranca`, `mfaIniciar`, `mfaConfirmar`, `mfaDesativar` e `mfaNovosCodigos`. O login
  funciona. Um teste confere a lista.
- A cada requisição autenticada, o usuário é **lido do banco** (`server/sessao.js`, RPC `sessao_usuario`) e `papel`, `pai` e
  `perfil` do banco valem sobre os do token. **401** `sessao_invalida` se o usuário não existe (removido, cliente excluído),
  está com o convite pendente, a `sessao_versao` mudou (senha trocada) ou é de outra empresa.
- **Idioma:** header `X-Idioma: pt-BR | en` (o front sempre manda o idioma ativo). Ausente ou inválido: pt-BR. Todas as
  mensagens (`message`) saem nele; o `code` nunca muda. Os e-mails não seguem o header: vão no idioma salvo de cada
  **usuário** destinatário (012; antes, o da empresa); o de reset, no do usuário (senão o do header). Ver `docs/i18n.md`.
- Entrada validada com **zod**. Erro = 400 com a primeira mensagem (no idioma do `X-Idioma`). Só os campos do schema chegam à ação: `uuid`, `empresa`, `empresaPai`, `destinataria`, `empresa_destino_uuid`, `status` etc. **são descartados**. O tenant sempre vem do token.
- Erros esperados: `{ message, code }` com o status. Erro inesperado: 500 `{ message: 'Erro interno', code: 'interno', requestId }`, logado como `[api] <type> falhou (req <id>): <nome>: <mensagem interna>`. A mensagem do Supabase nunca vai para o cliente.
- Variável de ambiente faltando: 500 `Servidor sem configuração` (e o log `[env]` lista os nomes).

### Sessão (`server/auth.js`)

| | Token de sessão | Token de reset |
|---|---|---|
| Payload | `{ sub: uuid da empresa, usr: id do usuário, perfil: 'admin'\|'analista', v: sessao_versao, papel: 'pai'\|'filha', pai: uuid\|null, purpose: 'session' }` (012) | `{ sub: id do usuário, purpose: 'reset' }` |
| Segredo | `JWT_SECRET` | `JWT_SECRET + hash atual da senha do usuário` |
| Validade | 8h | 30 min, e morre quando a senha muda (uso único) |

Token sem `usr` (de antes da 012), com `v` não inteiro ou `perfil` desconhecido: 401. Os usuários migrados têm `id = empresas.uuid`
e a mesma senha, então os links de reset e de convite enviados antes do deploy continuam valendo.

**Token de convite** (009): `{ sub: uuid, purpose: 'convite' }`, segredo `JWT_SECRET + hash atual da senha`, **7 dias**. A conta
pendente tem uma senha aleatória que ninguém conhece; reenviar o convite troca essa senha (o link anterior morre) e aceitar grava
a senha escolhida (o link morre). Reset, sessão e convite nunca valem uns pelos outros (`purpose` e segredos diferentes).

**Desafio** (022, duas etapas): `{ sub: id do usuário, purpose: 'mfa' }`, segredo `JWT_SECRET + hash atual da senha`, **5 min**.
Só serve para o `loginMfa`; trocar a senha o mata.

Um token de um tipo nunca é aceito no lugar do outro (assinaturas e `purpose` diferentes). Corrige S6.

`empresaDona(sessao)`: `sub` para Pai, `pai` para Filha (dona de localidades, interfaces e objetos). Filha sem Pai = 403.

### Códigos (`code`) usados

`ia_indisponivel` 409 (ligar sem provedor) e 503 (conversa), `ia_desativada` 403, `ia_limite` 429 (com `segundos`), `ia_cota` 429, `ia_nao_entendeu` 422, `conversa_longa` 409, `conversa_conflito` 409, `limite_apelidos` 422 (025) · `wan_invalida`, `rede_invalida`, `redes_demais`, `redes_sobrepostas`, `peer_na_rede_remota`, `peer_igual_wan`, `seletor_unico`, `seletor_ikev1` 400 (T2, com `campos`) · `interface_de_chamado` 409 (024) · `nat_indisponivel` 400 (com `motivo`: `central_nat` | `reimportar`) · `vip_interface` 400 (com `campos`) · `mfa_codigo_invalido` 400 · `mfa_codigo_usado` 400 · `mfa_desafio_invalido` 400 · `mfa_a_si` 400 · `mfa_ja_ativa` 409 · `mfa_reinicie` 409 · `mfa_inativa` 409 · `muitas_tentativas` 429 (com `segundos`) · `sessoes_conflito` 409 · `dependencia_pendente` 409 · `tem_dependentes` 409 · `perfis_deny` 400 · `perfis_indisponiveis` 400 (com `motivo`: `policy_based` | `reimportar`) · `perfil_proxy` 400 (com `campos`) · `inventario_desatualizado` 409 · `nome_duplicado` 409 (com `motivo`; regra e, desde a T0 fase 3, objeto) · `objeto_inexistente` 400 (com `campos`; regra e membros de grupo) · `sem_responsavel` 422 · `responsavel_invalido` 400 · `status_nao_permitido` 422 · `conta_inativa` 403 (com `motivo`) · `limite_cadastros` 429 · `perfil` 403 · `limite_usuarios` 422 · `dono_imutavel` 400 · `proprio_perfil` 400 · `remover_a_si` 400 · `senha_atual_incorreta` 400 ·
`limite_mensagens` 429 · `email_em_uso` 409 · `email_bloqueado` 400 · `ja_ativo` 400 · `aguarde_reenvio` 429 (com `segundos`) · `limite_convites` 429 · `convite_invalido` 400 ·
`metodo` 405 · `content_type` 415 · `json_invalido` 400 · `acao_desconhecida` 400 · `validacao` 400 · `filha_invalida` 400 · `sem_token` 401 · `sessao_invalida` 401 · `papel` 403 · `sem_pai` 403 · `login_invalido` 401 · `reset_invalido` 400 · `nao_encontrada` 404 · `duplicado` 409 · `arquivo_grande` 413 · `vazio` 400 · `configuracao` 500 · `interno` 500.

Erros das funções SQL: o SQLSTATE `IS404` vira 404 `nao_encontrada`, `IS409` ou `23505` (UNIQUE) viram 409 `duplicado`, e
`IS422` (a Filha informada não é Filha da Pai da sessão, ou não foi informada) vira 400 `filha_invalida`.
Qualquer outro erro do banco vira 500 sem detalhe.

### Uma Filha por localidade (migration 008)

Cada localidade é da Pai (`localidades.empresa`) e **pertence a uma Filha** (`localidades.filha_uuid`, FK `on delete set null`).
Só essa Filha vê e usa a localidade. Sem Filha (`null`, por exemplo depois da conversão da 007 ou de apagar a Filha): ninguém vê,
e a Pai escolhe uma no painel. A Filha é obrigatória no servidor ao criar e ao salvar (não no banco). A tabela N:N da 007
(`localidades_filhas`) não é mais usada; sai depois do deploy (`supabase/sql/pos-deploy-localidades-filhas.sql`).
O servidor garante o acesso em todas as ações (`server/acesso.js`, `exigirLocalidade`, uma consulta `empresa = pai, nome, filha_uuid = sub`):
`localidades.list`, `interfaces.list`, `objetos.list`, `tasks.createRegra` e `tasks.createObjeto`. Sem acesso e "não existe"
dão a **mesma resposta** (404 `nao_encontrada`), inclusive no lugar do 409 de objeto duplicado: a Filha não descobre nomes de
localidades nem de objetos de outra Filha. A permissão é lida do banco a cada chamada (não vai no token): trocar a Filha de uma localidade
vale no próximo pedido da Filha anterior. As tarefas antigas continuam na lista de quem as enviou.

---

## `POST /api/account`

| `type` | Papéis | Entrada | Saída | Erros |
|---|---|---|---|---|
| `login` | público | `{ username, password }` (username = e-mail **do usuário**, 012) | `{ success: true, token, uuid, destinataria, empresaPai_uuid, nome, idioma, usuario: { id, nome, perfil, dono } }` (`uuid`/`nome` = a empresa; `idioma`: o do usuário, `'pt-BR' \| 'en' \| null`). Grava `ultimo_acesso_em` em segundo plano | 401 `Usuário ou senha incorretos` (mesma mensagem para e-mail e senha; compara com um hash falso quando o e-mail não existe). Desde a 010, o e-mail **não diferencia maiúsculas** nem espaços nas pontas (busca pelo `email_hash`); conta legada ainda sem hash: comparação exata, como antes |
| `loginMfa` (022) | público | `{ desafio, codigo }` | a mesma resposta do `login`. Ver "Verificação em duas etapas" | 400 `mfa_desafio_invalido`, `mfa_codigo_invalido`, `mfa_codigo_usado`; 429 `muitas_tentativas` |
| `forgotPassword` | público | `{ email }` | sempre 200 `{ message }` genérica, **mesmo se o e-mail falhar** (a falha só vai para o log) | 400 validação |
| `validateResetToken` / `validateToken` | público | `{ token }` | `{ valid: boolean }` | |
| `setNewPassword` | público | `{ token, newPassword }` (regra de senha nova, "Segurança da conta") | `{ message }`; grava `senha_redefinida` e manda o e-mail de aviso (022) | 400 `reset_invalido` (inválido, expirado, já usado ou token de login) |
| `regiao` | público | (nada) | `{ pais }`: o header `x-vercel-ip-country` da Vercel (ISO 3166-1, duas letras maiúsculas) ou `null` se ausente ou fora do formato (no `vercel dev` e nos testes o header não existe). Só serve para o site escolher a moeda (BR = BRL, resto = USD) e o idioma padrão; ver `docs/i18n.md`. | |
| `me` | pai, filha (admin, analista) | (nada) | `{ uuid, nome, email, papel, idioma, emailMensagens, usuario: { id, nome, email, perfil, dono, idioma, emailMensagens, emailTarefas }, pai: { nome, email } \| null, filhas }` (012: `idioma` e `emailMensagens` do topo são os do usuário; `filhas[]` ganha `usuarios`, a contagem; `status` e `email` = os do proprietário) (`emailMensagens`: avisos de conversa por e-mail, padrão `true`, migration 011). Pai: `filhas: [{ uuid, nome, email, localidades, status }]` (`status` como em `listClientes`) (`localidades` = quantas são de cada Filha, contadas pela coluna `filha_uuid` numa consulta só, sem N+1). Filha: `filhas: []` e `localidades: [nome]` (as dela). | **401 `sessao_invalida`** se a empresa não existe mais (cliente excluído): o front faz logout |
| `updatePreferencias` | pai, filha (admin, analista) | `{ idioma?: 'pt-BR' \| 'en' \| null, emailMensagens?: boolean, emailTarefas?: boolean }` (`null` = automático; ao menos um) | `{ idioma, emailMensagens, emailTarefas, message }` (message no idioma novo; com `null`, no da requisição). Só as chaves enviadas mudam | 400 `validacao` com outro valor ou sem nenhuma. Grava **só** no usuário da sessão (`usuarios.id = sessao.usuario`, 012): preferências pessoais |

O e-mail de recuperação leva `${NEXT_PUBLIC_BASE_URL}/reset-password?token=…`.

**Conta pendente (convite ainda não aceito):** `login` responde o mesmo 401 genérico (`login_invalido`), mesmo com a senha
"certa"; `forgotPassword` reenvia o **convite** (não o reset), respeitando os 60 s, com a mesma resposta genérica.

### Clientes da Administradora e convite (migration 009)

Na interface, a Pai é a **administradora** e a Filha é o **cliente**. Todo `uuid` de cliente no body é conferido no banco
contra a Administradora do token (`"empresaPai_uuid" = sub` e `destinataria` não true); de outra Administradora, uma Administradora
ou inexistente: 404 `nao_encontrada`. Status do cliente: `ativo` (criou a senha), `pendente` (convite enviado há menos de 7 dias),
`expirado` (7 dias ou mais) e `nao_enviado` (o envio falhou ou nunca houve).

| `type` | Papéis | Entrada | Saída / erros |
|---|---|---|---|
| `listClientes` | pai | (nada) | `[{ uuid, nome, email, status, conviteEnviadoEm, localidades: [nome] }]` por nome. Duas consultas em paralelo (empresas e localidades), sem N+1. |
| `createCliente` | pai | `{ nome (1..100), nomeResponsavel (1..100, 012), email, idioma: 'pt-BR'\|'en' }` (via `criar_cliente_com_usuario`: a empresa e o **proprietário** pendente, com `id = uuid` da empresa; o e-mail é o login dele) | `{ cliente, convite: { enviado }, message }`. E-mail em minúsculas; 409 `email_em_uso` se qualquer empresa já usa (sem diferenciar maiúsculas); 429 `limite_convites` (30 convites/hora por Administradora). Se o Resend falhar, o cliente **fica criado** com `convite.enviado = false` e `status: 'nao_enviado'`. |
| `updateCliente` | pai | `{ uuid, nome?, email? }` | `{ cliente, convite?, message }`. Nome sempre. E-mail só com o convite pendente (senão 400 `email_bloqueado`); e-mail novo reenvia o convite para ele (mesmas regras de 60 s e 30/hora; 409 `email_em_uso`). |
| `resendConvite` | pai | `{ uuid }` | `{ convite: { enviado }, message }`. 400 `ja_ativo`; 429 `aguarde_reenvio` com `segundos` (60 s desde o último envio); 429 `limite_convites`. |
| `deleteCliente` | pai | `{ uuid, excluirLocalidades?: boolean }` (padrão false) | `{ message, localidadesExcluidas, localidadesSemCliente, interfaces, objetos }` via `excluir_cliente`. Sem a caixa, as localidades ficam com a Administradora, sem cliente; com, saem com interfaces e objetos. As tarefas ficam. O token do cliente excluído passa a dar 401 no `me` e 404 nas localidades. |
| `validateConvite` | público | `{ token }` | `{ valid: true, nome, email, administradora, idioma, empresa, convidadoPor, perfil, precisaNome }` (012: o convite é de um **usuário**; `nome` = a empresa, `convidadoPor` = quem convidou, `precisaNome` = o usuário ainda não tem nome) ou `{ valid: false }` (inválido, expirado, já usado, conta ativa, token de reset/sessão). |
| `acceptConvite` | público | `{ token, newPassword, nome? }` (senha: regra nova, "Segurança da conta"; `nome` obrigatório quando `precisaNome`, senão 400 `validacao`) | resposta igual à do `login` (já entra). Update atômico no usuário (`convite_pendente = true` e o hash do token ainda vale); o proprietário também tira o pendente da empresa. 400 `convite_invalido` em qualquer outro caso. |

### Pedir com IA: ativação por cliente (migration 025, fase 1)

Desligado por padrão. Só funciona para um cliente com o provedor configurado **e** ligado pela Administradora.

- **`setClienteIa`** (pai, só Admin) `{ uuid, ativa: boolean }` → `{ cliente: { uuid, iaAtiva, iaAtivadaEm }, message }`. Ligar grava
  `ia_ativada_em` e `ia_ativada_por`; desligar só muda `ia_ativa`. Cliente de outra Administradora: 404. Ligar sem provedor: 409
  `ia_indisponivel`; desligar funciona sempre.
- `listClientes` (e as respostas de criar e salvar cliente) trazem `iaAtiva` e `iaAtivadaEm`.
- `me.ia`: Administradora `{ disponivel, provedor }` (nome para exibir ou null); cliente `{ ativa }`.
- `tasks.list` e `tasks.get` devolvem `criadaComIa`; só o `get` devolve `iaPedido` (o texto do cliente, cifrado em
  `tasks.ia_pedido`), para os dois lados.
- **Provedor** (`server/ia/provedor.js`): `IA_PROVEDOR` = `groq | gemini | anthropic`, a chave dele e, no Gemini,
  `GEMINI_FATURAMENTO_ATIVO=sim`. `provedorAtivo()` null = recurso indisponível, sem quebrar o resto. `interpretar()` lança
  `ErroDeIa` com `motivo` `cota | indisponivel | recusada | invalida | configuracao`; 20 s por tentativa, uma segunda só em rede
  ou 5xx, resposta conferida de novo com zod. O log nunca leva texto, resposta nem chave.

**Status do cliente (012):** o do usuário proprietário. Reenviar, trocar o e-mail pendente (muda o da empresa e o do proprietário)
e o "Esqueci a senha" de conta pendente agem no proprietário.

**E-mail do convite:** no idioma escolhido pela Administradora (gravado em `empresas.idioma` do cliente); assunto
"{Administradora} convidou você para o iSendIt" / "{Administradora} invited you to iSendIt"; `replyTo` = e-mail da Administradora;
HTML com `escapeHtml` e versão texto; tag `tipo: convite`; link `${NEXT_PUBLIC_BASE_URL}/convite?token=…`. É **esperado**
(não vai para o `waitUntil`): a resposta precisa dizer se o convite saiu. Logs com o e-mail mascarado e nunca o link.

### Usuários e perfis (migration 012)

Login = **usuário** (`usuarios`, com o e-mail cifrado e o índice cego `email_hash`, único no sistema todo). A empresa continua
sendo o tenant (`sessao.sub`). Cada empresa tem um **proprietário** (`dono`, sempre admin, não muda de perfil nem sai) e até
**50** usuários. Perfis:

| Perfil | Pode (ações com `perfis: ['admin', 'analista']`) |
|---|---|
| **Admin** | tudo (o padrão de toda ação) |
| **Analista** | `tasks`: list, get, mensagens, enviarMensagem, marcarLida, updateStatus (**só na Administradora**, 014), createRegra, createObjeto, createVpn, verificarNome (T0), conversarIa e os apelidos (025); `localidades`: list, inventarioStatus; `interfaces`/`objetos`: list; `account`: me, updatePreferencias, updateMeusDados, changePassword, encerrarOutrasSessoes, atividadeSeguranca, mfaIniciar, mfaConfirmar, mfaDesativar, mfaNovosCodigos |

`perfis` pode ser por papel (014): `{ pai: ['admin', 'analista'], filha: ['admin'] }` (`perfisDaAcao` em `server/http.js`;
papel ausente = só admin). Hoje só o `tasks.updateStatus` usa. No cliente, o script do chamado e a mudança de status são do
**Admin**; o Analista do cliente envia regras e objetos e conversa.

Gestão de acessos (admin): sem `clienteUuid`, os usuários da própria empresa; com `clienteUuid` (só a Administradora), os de um
cliente dela, conferido no banco (de outra Administradora, uma Administradora, ou um cliente mandando `clienteUuid`: 404). Um `id`
de usuário só vale se for da empresa alvo (senão 404).

| `type` | Perfis | Entrada | Saída / erros |
|---|---|---|---|
| `listUsuarios` | admin | `{ clienteUuid? }` | `[{ id, nome, email, perfil, dono, status, conviteEnviadoEm, ultimoAcessoEm, voce }]`, proprietário primeiro, depois por nome. `status` como o do cliente |
| `createUsuario` | admin | `{ clienteUuid?, nome (1..100, uma linha), email, perfil: admin\|analista, idioma }` | `{ usuario, convite: { enviado }, message }` via `criar_usuario` (pendente, senha aleatória, `convidado_por`). 409 `email_em_uso` (usuário ou empresa ainda sem usuário, sem diferenciar maiúsculas); 422 `limite_usuarios` (50); 429 `limite_convites` (**30 por hora somando a Administradora e os clientes dela**, `contar_convites_hora`). Resend falhando: criado com `enviado: false` |
| `updateUsuario` | admin | `{ clienteUuid?, id, perfil?, nome? }` (ao menos um) | `{ usuario, message }`. 400 `dono_imutavel` (perfil do proprietário), 400 `proprio_perfil` |
| `resendConviteUsuario` | admin | `{ clienteUuid?, id }` | `{ convite: { enviado }, message }`. 400 `ja_ativo`; 429 `aguarde_reenvio` (60 s, com `segundos`); 429 `limite_convites`. Senha aleatória nova: o link anterior morre |
| `deleteUsuario` | admin | `{ clienteUuid?, id }` | `{ message }`. 400 `dono_imutavel`, 400 `remover_a_si`. A sessão dele cai na próxima requisição; mensagens e chamados ficam com o nome gravado (`autor_usuario` vira null) |
| `updateMeusDados` | admin, analista | `{ nome }` | `{ usuario: { id, nome }, message }` (só o próprio usuário) |
| `changePassword` | admin, analista | `{ senhaAtual, novaSenha }` (`senhaAtual`: qualquer uma; `novaSenha`: regra nova) | `{ token, message }`: grava a senha, incrementa `sessao_versao` (as **outras** sessões da pessoa caem) e devolve um token novo. Senha atual errada = **400** `senha_atual_incorreta` (não 401: um 401 desloga o front). 022: 429 `muitas_tentativas` na 11ª em 15 min; evento `senha_alterada` e e-mail de aviso |
| `encerrarOutrasSessoes` (022) | admin, analista | (nada) | `{ token, message }`: incrementa `sessao_versao` (guarda otimista, duas tentativas; 409 `sessoes_conflito`), todas as outras sessões da pessoa caem e o token novo mantém esta. Evento `sessoes_encerradas` |
| `atividadeSeguranca` (022) | admin, analista | (nada) | `[{ id, tipo, navegador, pais, em }]`: os 10 últimos eventos do **próprio** usuário, do mais novo para o mais velho |

**Convite de usuário:** e-mail no idioma escolhido, bloco `email.conviteUsuario` ("{quem} convidou você para acessar {empresa} no
iSendIt"), tag `convite_usuario`, `replyTo` = e-mail de quem convidou; o do proprietário de cliente continua o `email.convite`
(tag `convite`, `replyTo` = a Administradora). Mesmo link `/convite?token=…` (o token é do usuário).

**Esqueci a senha / reset (012):** por usuário. Pendente = reenvia o convite **dele**; ativo = o reset dele (a senha dos outros
usuários da empresa não muda). Trocar a senha (reset, convite, `changePassword`) incrementa `sessao_versao`.

### Segurança da conta (migration 022)

- **Senha nova** (`novaSenha`: convite, redefinição, troca; `criar-administradora` no script): 8 a 200 caracteres e ao menos um
  especial (`/[^\p{L}\p{N}\s]/u`: letra com acento e espaço não contam). 400 `validacao`. O `login` e a `senhaAtual` aceitam
  qualquer senha: as antigas continuam valendo.
- **Limite de tentativas** (`server/tentativas.js`): `registrar_tentativas` conta **antes** do bcrypt; acertar chama
  `liberar_tentativas`. Estourou = **429 `muitas_tentativas`** com `segundos`, sem conferir a senha (mesmo certa), igual exista ou
  não a conta. Convite pendente conta como erro. Falha ao contar = 500; falha ao liberar só vai para o log.

  | Onde | Chave | Limite | Ao acertar |
  |---|---|---|---|
  | login | `login:<hash e-mail>:<hash ip \| sem-ip>` | 10 em 15 min | zera |
  | login | `login-email:<hash e-mail>` | 100 em 1 h | zera |
  | login | `login-ip:<hash ip>` (sem IP: não conta) | 60 em 15 min | devolve 1 |
  | `changePassword` | `senha-atual:<id do usuário>` | 10 em 15 min | zera |

- **Atividade recente** (`eventos_seguranca`, 90 dias): `login` (login e aceite do convite), `senha_alterada`,
  `senha_redefinida`, `sessoes_encerradas`, com o navegador resumido (`Chrome · Windows`) e o país. O IP **não** é gravado. Falha
  só vai para o log.
- **E-mail** "Sua senha do iSendIt foi alterada" na troca e na redefinição (não no aceite do convite): idioma do usuário, data e
  hora de Brasília, navegador, link só para `/login`. Não depende das preferências de aviso.
- Nunca logar senha, IP, e-mail sem máscara nem chave de tentativa.

### Verificação em duas etapas (TOTP, migration 022)

Opcional, por pessoa. `usuarios.mfa_ativado_em` null = desligada (com `mfa_segredo` = começou e não concluiu); preenchida =
ligada. `server/totp.js` (SHA-1, 6 dígitos, 30 s, aceita o intervalo anterior e o seguinte), sem biblioteca.

**Login:** senha certa com a verificação ligada → `{ mfa: true, desafio }`, sem token, nome nem empresa, sem contar como acesso
(as tentativas da senha são liberadas). `loginMfa` confere o desafio e o código e só então registra o acesso e o evento e
responde como o `login`. Desligada = o `login` de sempre. Aceitar o convite entra direto; **redefinir a senha não desliga**.

**`codigo`** (até 40 caracteres; espaços, hífens e maiúsculas não importam): 6 dígitos = app; 16 caracteres base32 =
recuperação; o resto = 400 `mfa_codigo_invalido`. Cada código vale uma vez: o do app pelo `mfa_ultimo_passo` (update
condicional; de novo = 400 `mfa_codigo_usado`), o de recuperação pelo `usado_em`.

| `type` (própria pessoa, qualquer papel e perfil, também com a conta inativa) | Entrada | Saída / erros |
|---|---|---|
| `mfaIniciar` | `{ senha }` | `{ segredo, otpauth }`: **a única resposta com o segredo**. Grava o segredo pendente (chamar de novo troca). 409 `mfa_ja_ativa` |
| `mfaConfirmar` | `{ codigo }` (só do app) | `{ codigos, token }`: liga (`mfa_ativar`), 10 códigos de recuperação, as outras sessões caem. 409 `mfa_reinicie` (sem segredo, ou trocado no meio), 409 `mfa_ja_ativa` |
| `mfaDesativar` | `{ senha, codigo }` | `{ token }`: apaga segredo e códigos (`mfa_desativar`), as outras sessões caem. 409 `mfa_inativa` |
| `mfaNovosCodigos` | `{ senha, codigo }` | `{ codigos }`: os antigos deixam de valer; as sessões continuam. 409 `mfa_inativa` |

A senha é conferida antes do código (limite `senha-atual`; errada = 400 `senha_atual_incorreta`, e não gasta código).

- **`mfaResetUsuario`** (só Admin) `{ id, clienteUuid? }` → `{ message }`: desliga a de quem perdeu o celular e os códigos. Na
  própria empresa: qualquer um menos o proprietário (400 `dono_imutavel`) e a si mesmo (400 `mfa_a_si`); num cliente da
  Administradora: qualquer um, inclusive o proprietário dele. Já desligada = 409 `mfa_inativa`. O proprietário de uma
  Administradora: só `npm run cripto -- desativar-mfa` (`docs/cripto.md`).
- **Limites**, comuns ao login e às ações: `mfa:<id>` 5 em 15 min e `mfa-dia:<id>` 20 em 24 h; acertar zera as duas. Estourou:
  429 `muitas_tentativas`, evento `mfa_bloqueio` e, só no `loginMfa`, um e-mail ("Alguém acertou a sua senha…").
- **Eventos:** `mfa_ativada`, `mfa_desativada`, `mfa_desativada_admin`, `mfa_codigos_novos`, `mfa_codigo_recuperacao`,
  `mfa_bloqueio`. **E-mails:** ativada, desativada, desligada por um Admin (com o nome dele), código de recuperação usado (com
  quantos restam) e o do bloqueio.
- `me.usuario.mfa = { ativa, ativadaEm, codigosRestantes }`; `listUsuarios` traz `mfaAtiva` (pela data).
- Nunca logar nem devolver segredo, código ou desafio.

### Cadastro e período de teste (migration 013)

Uma Administradora pode se cadastrar pelo site e testar o Pro por **14 dias** (`DIAS_TESTE` em `server/conta.js`, igual a
`DIAS_TESTE_PRO` de `src/config/planos.js`; um teste confere). No fim, a conta é **desativada, não apagada**.

| `type` | Papéis | Entrada | Saída / erros |
|---|---|---|---|
| `signup` | público | `{ empresa (2..100, uma linha), nome (1..100), email, idioma, site?, abertoHa? }` | **sempre** 200 `{ message }` ("Enviamos um link para {email}…"), exista o e-mail ou não. 429 `limite_cadastros`: 3 por hora por IP (HMAC do IP, `cadastro_ip_hash`; o IP nunca é gravado nem logado) ou 30 por hora no total. `site` preenchido (honeypot) ou `abertoHa` < 3000 ms: descartado com o mesmo 200 |

Casos do `signup` (só no log, com o e-mail mascarado): e-mail novo → `cadastrar_administradora` (Administradora `origem =
'cadastro'`, `plano = 'teste'`, `acesso_ate` null + proprietário pendente) e o e-mail "Confirme seu e-mail para começar no
iSendIt" (tag `cadastro`, sem `replyTo`, link `/convite?token=…`, o token de convite da 012); proprietário de cadastro ainda
não confirmado → reenvia (60 s; o link anterior morre; nomes não mudam); outro usuário pendente → reenvia o convite dele;
usuário ativo → "você já tem uma conta" (tag `ja_tem_conta`, 1 por hora, `usuarios.aviso_conta_em`). E-mails com `waitUntil`.

- `validateConvite` devolve também `tipo: 'cadastro' | 'convite'`.
- `acceptConvite` usa `aceitar_convite` (uma transação): no proprietário de um cadastro, **começa o teste** (`acesso_ate =
  now() + 14 dias`) e a resposta traz `iniciouTeste: true`.
- `login`, `acceptConvite` e `me` trazem `conta: { estado: 'ativa' | 'teste' | 'expirada', plano, acessoAte, diasRestantes,
  administradora, motivo }` (sempre da Administradora; `diasRestantes` só em teste).
- Contas antigas: `acesso_ate` null = sem limite (`estado: 'ativa'`). Liberar depois de assinar: `npm run cripto --
  liberar-conta` (`liberar_conta`); vale na próxima requisição.

## `POST /api/tasks`

| `type` | Papéis | Entrada | Saída |
|---|---|---|---|
| `list` | pai, filha | `{ status?, busca?, cursor?, limite? }` | `{ tasks, nextCursor, counts? }` (detalhes abaixo). Sem tarefas: `tasks: []` (B3). Cada item tem `bloqueado` (T1 fase 2; duas consultas para a página, sem N+1). |
| `get` | pai, filha | `{ taskId }` | `{ task }` com as colunas do detalhe (T0 fase 3: também `protocolo`, decifrado) e `autorNome` (012: quem abriu, `null` nas antigas). Recebem também `script` e `script_formato`: a Pai (Admin e Analista) e, desde a 014, o **Admin do cliente** (`veScript`, `colunasDoDetalhe(sessao)`); o Analista do cliente não recebe nenhum dos dois. O cliente nunca recebe `autor` nem os uuids. De outra empresa (inclusive outro cliente da mesma Pai): 404. T1 fase 2: `bloqueado`, `dependencias: [{ id, numero, nome, type, status }]` (para todos) e, num chamado de objeto, `dependentes` (mesmo formato); **bloqueado = sem `script` e sem `script_formato` para nenhum papel ou perfil**. 021: `cascata: [{ id, numero, nome, type }]` (para todos): quem seria cancelado junto (`dependentes_em_cascata`, a cadeia inteira, sem repetição); `[]` em chamado concluído ou cancelado e em regra. |
| `createRegra` | filha | (404 se a localidade não for da Filha; nada é gravado nem enviado) `{ nomeRegra, porta, interfaceOrigem, interfaceDestino, objetoorigem, objetodestino, objetouser?, objetogrupo?, desc?, obs?, action: accept\|deny, localidade, nat?: enable\|disable, perfis?, logTodo?: boolean (false), habilitada?: boolean (true) }` (`perfis`: T1, abaixo) (listas como `"a,b"`; `porta` = nomes de serviço) | `{ message, taskId, numero, bloqueado, dependencias }` (`dependencias`: `[{ id, numero }]` dos chamados de que a regra depende, T1 fase 3, para o toast "fica bloqueada até o chamado #N ser concluído"). T0 fase 2 (abaixo): 409 `inventario_desatualizado`, 409 `nome_duplicado` (`motivo`), 400 `objeto_inexistente` (`campos`) |
| `verificarNome` (T0) | filha (admin, analista) | `{ localidade, espaco: 'regra' \| 'endereco' \| 'servico', nome }` (`endereco`/`servico` desde a fase 3) | `{ livre: true }` ou `{ livre: false, motivo: 'firewall' \| 'chamado' }` (nunca nomes). Localidade de outra Filha ou inexistente: 404 |
| `createObjeto` | filha | (404 se a localidade não for da Filha, antes do 409) `{ formType: ip\|fqdn\|mac\|addressGroup\|servico\|grupoServico, nomeObj, localidade, ip?, masc?, fqdn?, membros?, macs?, protocolo?, portas?, portaOrigem?, icmpTipo?, protocoloNumero?, desc?, obs? }`. Campos de cada tipo em "Objetos (T0 fase 3)" abaixo. | `{ message, taskId, numero, bloqueado, dependencias }` (`dependencias` como no `createRegra`); 409 `nome_duplicado` (`motivo`); 400 `objeto_inexistente` (membros de grupo) |
| `updateStatus` | pai (admin, analista), filha (**só admin**, 014) | `{ taskId, status: aberto\|em_andamento\|aguardando_cliente\|concluido\|cancelado, comentario? }` (`comentario` até 4000, várias linhas; **obrigatório** para a Pai em `aguardando_cliente`) | `{ message, task: { id, status }, mudou, evento, canceladosEmCascata: [{ id, numero, statusAnterior }] }` via `mudar_status_chamado` (014; uma transação: status, evento na linha do tempo com o comentário cifrado e `autor_papel` de quem mudou e, em `cancelado`, a remoção dos objetos da tarefa, que estão na empresa da Pai). Mesmo status + comentário = só o comentário entra (`mudou: false`). Pai: 404 se o chamado não for dela (S2). Cliente: só os chamados que a empresa dele abriu (senão 404), nunca `aguardando_cliente` (**422** `status_nao_permitido`, nada muda), comentário opcional; Analista do cliente = 403 `perfil`. Aviso: Pai mudou → o cliente (como antes); cliente mudou ou comentou → os usuários da Pai com `email_mensagens` ("{cliente} mudou o chamado #N para {status}", sem o comentário), 1 a cada 10 min por chamado, **cancelar força**. |
| `delete` | pai | `{ taskId }` | `{ message }`; 404 se não for da Pai. O front não usa. As mensagens saem junto (`on delete cascade`). T1 fase 2: 409 `tem_dependentes` se outro chamado depende deste (FK `restrict`, `23503`); apagar o dependente leva as dependências dele. |
| `mensagens` | pai, filha | `{ taskId, antesDe? }` | `{ eventos, maisAntigos }`: os 100 eventos mais recentes (antes do id `antesDe`), em ordem crescente. Evento: `{ id, created_at, tipo: 'mensagem'\|'status', autorPapel, autorNome, texto, statusAnterior, statusNovo, automatico, meu, meuUsuario }` (nunca o uuid do autor nem o id do usuário; `meu` = minha empresa, `meuUsuario` = fui eu; `autorNome` = o nome gravado na hora, 012). 404 se o chamado não for da empresa (Pai: destino; Filha: origem). |
| `enviarMensagem` | pai, filha | `{ taskId, texto }` (1 a 4000, várias linhas, sem caracteres de controle) | `{ evento, status, statusMudou, message }` via `enviar_mensagem_tarefa`. A Filha respondendo um chamado em `aguardando_cliente` volta o status para `em_andamento` (evento automático). 429 `limite_mensagens` acima de 30 por minuto por empresa; 404 como acima. |
| `marcarLida` | pai, filha | `{ taskId }` | `{ ok: true }`: grava `lida_<papel>_em` (o ponto de "mensagem nova" some). |
| `responsaveis` (015) | pai (admin, analista), filha (**só admin**) | (nada) | `[{ id, nome, perfil, voce }]`: quem **eu** posso escolher. Administradora: os usuários **ativos** dela, de qualquer perfil; cliente: os **Admins ativos** dele. "Você" primeiro, depois por nome. Nunca o e-mail. |
| `setResponsavel` (015) | pai (admin, analista), filha (**só admin**) | `{ taskId, responsavelId: uuid \| null }` | `{ mudou, responsavel: { id, nome, lado, voce } \| null, evento, message }` via `definir_responsavel_chamado` (uma transação: `tasks.responsavel_usuario` + evento `tipo: 'responsavel'` com o nome da hora). Cada lado escolhe **só entre os seus** (Administradora: usuário ativo dela; cliente: Admin ativo dele); outro = **400** `responsavel_invalido`. Qualquer lado troca ou tira o atual, mesmo que seja do outro lado. `null` = sem responsável. O mesmo de antes = `mudou: false`, sem evento. Chamado de outra empresa (ou de outro cliente) = 404; Analista do cliente = 403 `perfil`. E-mail para quem foi definido (abaixo). |

### Pedir com IA: conversa, apelidos e selo (migration 025, fase 2)

Só `filha` (Admin e Analista). A IA só separa a frase em campos; quem acha o objeto é o servidor, no inventário.

**`conversarIa`** `{ localidade, conversaId?, mensagem (1..1000), formularioIntocado?: boolean }` ou `{ localidade, conversaId,
interpretarComo: { tipo, modo: trocar|painel } }` → `{ conversaId, restantes, tipo: regra|objeto|vpn|null, tipoDetectado: (os
três)|indefinido|duvida|fora, tipoSugerido, assuntoFora: nenhum|vpn_outro_tipo|nat|alterar_ou_excluir|outro, pergunta, variasRegras,
mudancas, removidos, naoUsados, aviso?, motivo? }`. Os tipos de pedido e as situações deles: "Pedir com IA: tipos de pedido", abaixo.

- Ordem: 404 localidade → 403 `ia_desativada` (lido do banco a cada mensagem) → 503 `ia_indisponivel` → 409
  `inventario_desatualizado` → 404 da conversa (de outro usuário, cliente ou localidade, encerrada, sem texto) → 409
  `conversa_longa` (12) → limites → IA. Falha não conta como mensagem e não apaga nada. Duas mensagens ao mesmo tempo: 409
  `conversa_conflito` na segunda.
- **Limites** (`contarUsoDaIa`): 5 por minuto por usuário e `IA_LIMITE_DIA_CLIENTE` (20) por dia por cliente = `ia_limite`; depois,
  `IA_LIMITE_DIA` por dia no total (60 no Groq, 1000 nos outros) = `ia_cota`, que também é a cota do provedor.
- **`mudancas`**: `{ campo, termo, situacao, via?, nomes?, valor?, opcoes?, total?, novoObjeto? }`, só dos termos que mudaram desde a
  mensagem anterior. `campo`: `origem | destino | portas | users | grupos | interfaceOrigem | interfaceDestino | action | logTodo |
  desc`. `removidos`: `{ campo, termo }`.
  - `preenchido`: achado exato e único. `via`: `nome | apelido | ip | dominio | mac | porta | qualquer` (`all`, `ALL`, `any`: a tela
    destaca). `action`, `logTodo` e `desc` vêm sem `via`, com `valor` (`accept`/`deny`, booleano, texto).
  - `escolher`: vários exatos ou só parecidos, mesmo um só. Até 8 `opcoes` `{ nome, info }` (`info` como em `objetos.list`) e `total`.
  - `nao_encontrado`. `novoObjeto` (também em `escolher` de IP, domínio, MAC e porta): `{ tipo: 'ip', ip, masc }`, `{ tipo: 'fqdn', fqdn }`, `{ tipo:
    'mac', macs }` ou `{ tipo: 'servico', linhas }` (`protocolo: ''` = a pessoa não disse).
  - **"internet"** na origem ou no destino: apelido ou objeto com esse nome preenche, como qualquer termo. Senão, `escolher` só com
    `all` (`opcoes: []` e `total: 0` se ele não existe), nunca preenchido.
  - **`conferirInterface`**: `'interfaceOrigem' | 'interfaceDestino'`, na mudança de "internet" que pode virar `all` (a opção acima ou um
    apelido que aponta para `all`). A tela pede para conferir a interface desse lado, **mesmo já preenchida**: `all` sem ela inclui a
    rede interna. Vem uma vez, com o termo: vale enquanto o termo estiver no campo. Não informada, a interface continua `escolher`.
  - A tela guarda esse sinal e mostra o aviso (`avisoDaInterface`, `docs/frontend.md`); ele nunca impede o envio.
  - Interface não informada: `escolher` com `termo: ''` a cada resposta; `opcoes: []` se a localidade tem mais de 8.
- **`naoUsados`** (nos três tipos; sempre presente, `[]` sem nenhum): `[{ termo, tipo }]`, o que a **mensagem nova** citou e a IA não pôs em
  campo nenhum, com o texto original. Só avisa: não preenche nada e nunca impede o envio. A tela mostra os `termo` como texto puro
  (`ia.naoUsados`). Sem o grupo citado, a regra vale para todos: por isso o aviso fica
  visível também no formulário (`docs/frontend.md`).
  - `tipo`: a categoria do inventário (`endereco | grupo_endereco | vip | grupo_vip | servico | grupo_servico | usuario | grupo_usuario |
    interface`); sem uma categoria só, `ip | mac | dominio | nome`.
  - Estar só no motivo (que vira a descrição) ou na `pergunta` conta como não usado.
  - Não entram: segredos, nomes das empresas, e-mails que não são do inventário, o que saiu em `removidos` e aquilo de que a pessoa
    desistiu ("não é o A, é o B", "tira o A", "troca o A pelo B", "A, não, B"). "Todos menos o A" entra: ali o A faz parte do pedido.
  - `[]` quando nada foi interpretado: `duvida`, `fora`, `indefinido`, `tipoSugerido` ou tipo sem a segunda chamada. Com
    `interpretarComo`, vale a última mensagem, sem o que já está em outro pedido da conversa.
  - Só vê o que é mascarado: um nome fora do inventário, um genérico (`HTTPS`) ou uma porta não aparecem (`server/ia/nao-usados.js`).
- **Marcador copiado errado pela IA** (`corrigirMarcadores`): o que tem formato de marcador, não está no mapa e não foi escrito pela pessoa
  vira o do mapa com o mesmo número e até uma letra de diferença (`NOMA_1` → `NOME_1`), se for um só; senão, é descartado.
- Origem ou destino com um só marcador, de IP, MAC ou domínio, e outras palavras ("notebook MAC_1"): vale só o endereço
  (`soOMarcador`), menos com exclusão ("todos menos IP_1").
- `tipoDetectado` `duvida`, `fora` ou `indefinido`: a interpretação anterior fica como está e não há mudanças.
- **O que sai do servidor:** IPs, MACs, domínios, e-mails, nomes do inventário e das duas empresas viram marcadores (`IP_1`,
  `NOME_1`), que vão só com o tipo; senhas e chaves viram `[SEGREDO]`, no navegador e de novo aqui (`docs/cripto.md`), e não são guardadas nem cifradas. Os genéricos
  (`lan`, `wan`, `HTTPS`…, `server/ia/termos.js`) não são mascarados. ⚠ Um nome que não está no inventário vai como foi escrito.

**Apelidos:** `salvarApelidoIa` `{ localidade, tipo: endereco|servico|interface|usuario|grupo_usuario, termo, alvo }` (o mesmo termo troca o
alvo; alvo fora do inventário = 400 `objeto_inexistente`; 200 por localidade), `listarApelidosIa` `{ localidade }` → `[{ id, tipo, termo,
alvo, existe }]`, `excluirApelidoIa` `{ localidade, id }`. Nunca vão para a IA.

**Selo:** `createRegra`, `createObjeto` e `createVpn` aceitam `conversaIa`. Conversa válida: grava `criada_com_ia` e `ia_pedido` (as mensagens, uma por
linha, até 4000), e o e-mail ganha a linha "Criada com IA". Qualquer outro valor: chamado normal, nunca um erro. O chamado encerra a
conversa (`conteudo` null), menos o `createObjeto` com `conversaContinua: true`: é o painel Novo objeto, no meio de outro pedido.

As mensagens de erro já vêm prontas para a conversa, nos dois idiomas. Tela, textos e próximo passo: `docs/frontend.md` (fases 3 e 5).

**Avaliar com o provedor de verdade:** `npm run ia:avaliar` roda tudo, e `npm run ia:avaliar -- deteccao|regra|objeto|vpn`, uma parte
(frases inventadas em `scripts/avaliar-ia-casos.mjs`, sem banco; diz antes quantas chamadas gasta da cota do dia: 52 a 60 com tudo).
`GRAVE` = tipo trocado, ação trocada, origem e destino (ou redes local e remota, ou IPs do VIP) invertidos, `*` não pedido ou
criptografia não suportada preenchida, ou um grupo ou usuário que sumiu sem aparecer em `naoUsados`. Nenhuma frase da avaliação entra no prompt.

### Pedir com IA: tipos de pedido (025, fase 4)

`regra`, `objeto` (os 8 de Enviar objeto) e `vpn`. Tipo novo (`docs/ia-novo-tipo.md`) = um arquivo em `server/ia/tipos/` (o `index.js` descreve o contrato e
`tipos.test.js` confere), um no front e os casos da avaliação. O motor (`server/ia/motor.js`) não cita nenhum. **Sem migration**: o
tipo vai em `ia_conversas.conteudo`; conversa gravada sem ele é uma regra.

**Descobrir o tipo.** Cada chamada leva a parte comum, uma linha por tipo e **um bloco só**: o do tipo ativo ou, sem tipo, o do palpite
(`pistas`). O palpite só escolhe o bloco: quem diz o tipo é a IA. Veio outro tipo: **uma** segunda chamada, com o bloco certo; se ela
discordar, `indefinido`. A segunda conta só em `IA_LIMITE_DIA`; sem cota, ou com erro do provedor, vêm o tipo e `mudancas` vazio.

**Mudar de tipo no meio.** O detectado só vale na hora sem tipo ativo ou com `formularioIntocado: true`. Senão vem em `tipoSugerido`, sem
mudanças, sem segunda chamada e sem alterar a interpretação. `interpretarComo` relê as mensagens guardadas: `trocar` torna o tipo ativo e
guarda a interpretação do anterior; `painel` só devolve as mudanças. Conta nos limites e nas 12 como uma mensagem.

**Situações novas** (`objeto` e `vpn`), além de `preenchido`, `escolher` e `nao_encontrado`:

| Situação | Leva |
|---|---|
| `valor` | `valor`, no formato do formulário e aprovado pelas regras do envio. Pode levar `via` (`sem_mascara`, `porta_externa`, ou como o servidor do VIP foi achado) e `jaExiste: '<nome>'` (só aviso) |
| `valor_invalido` | `termo` e `motivo`. Não preenche |
| `nao_suportado` | `opcoes` (pode ser vazia). Nunca é trocado pelo mais próximo |

Em `escolher` e `nao_suportado` sobre valores fixos, cada opção leva `valor`. `motivo`: `ip`, `dominio`, `mac`, `max`, `numero`, `tamanho`,
`membro_proprio`, `porta`, `quantidade`, `faixa`, os de `problemasDasLinhas` (serviço), `peer`, `nome_vpn`, `tempo`, `proposta`, `dh`, `ike`.

- **`objeto`** (`campo` = as chaves do `ObjetoForm`; VIP e IP pool com `vip.` e `ippool.`): `tipo` é conferido com os dados; em dúvida,
  `escolher`. Porta sem protocolo: `escolher` TCP, UDP ou os dois. Vários IPs: o primeiro, com `variasRegras`. Central NAT ligado ou não
  lido num VIP ou IP pool: `aviso: 'nat_indisponivel'` e `motivo` (`central_nat` | `reimportar`).
- **`vpn`** (`campo` = as chaves de `VPN_INICIAL`): redes só entre as que servem para VPN; WAN só de `wansDaLocalidade` e sempre
  `escolher` quando não dita; sem WAN, `aviso: 'sem_wan'`; interface local nunca `any`. Criptografia convertida por
  `server/ia/cripto-vpn.js`: SHA1, 3DES, DH 2 e 5 e GCM com IKEv1 = `nao_suportado`. Nada dito = nenhuma mudança. Sem campo de chave.

### Regra só com o que existe no firewall (T0 fase 2)

`server/regra-inventario.js`. Antes de gravar, `createRegra` carrega de uma vez as interfaces e os objetos da localidade (decifrados) e
o nome, em paralelo com o acesso (o 404 de localidade vem primeiro). Nesta ordem:

1. **409 `inventario_desatualizado`**: a localidade não tem nenhum serviço (`servico`/`grupo_servico`): foi importada antes da 016.
   Decidido pelo Victor em 06/12: bloquear até reimportar, sem transição.
2. **409 `nome_duplicado`** com `motivo`, sem diferenciar maiúsculas (`trim` + minúsculas):
   - `firewall` ("Já existe uma regra com este nome neste firewall."): está em `localidades.regras_nomes` (decifrada e comparada em
     memória) ou é o `nome` de um chamado `regrafw` **concluído depois da última importação** da mesma localidade e Administradora
     (`created_at > importado_em`; sem importação, qualquer concluído): já aplicado, mas ainda fora da lista importada.
     Concluídos anteriores à importação valem pela lista. Decisão do Victor em 06/12;
   - `chamado` ("Já existe um chamado em aberto pedindo uma regra com este nome."): chamado `regrafw` `aberto`, `em_andamento` ou
     `aguardando_cliente`. Cancelados não contam. A consulta a `tasks` é no banco (`ilike` com `%`, `_` e `\` escapados).
3. **400 `objeto_inexistente`** com `campos: [{ campo, nomes }]` (só nomes que o próprio usuário enviou) e a mensagem
   "Não encontrado no inventário desta localidade: {itens}.". Comparação **exata** (o FortiOS diferencia maiúsculas):

| Campo | Aceita |
|---|---|
| `interfaceOrigem`/`interfaceDestino` | interfaces da localidade (`interface`, `zona`, `sdwan`), comparadas sem o alias, + `any` (`virtual-wan-link` só se cadastrada/importada) |
| `objetoorigem` | `endereco` e `grupo_endereco` (MAC permitido) |
| `objetodestino` | idem, **sem MAC** (`set macaddr`) |
| `porta` | `servico` e `grupo_servico` (obrigatório) |
| `objetouser` | `usuario` |
| `objetogrupo` | `grupo_usuario` |

Objetos de chamados ainda abertos (`origem = 'tarefa'`) já estão no inventário e valem. O formato do payload e do script não muda
(o campo `porta` carrega nomes de serviço, exatamente como importados: `set service "Web-8443"`). Corrida entre dois envios simultâneos
com o mesmo nome: aceita nesta entrega (`docs/problemas-e-plano.md`).

### Log e status da regra (migration 019)

`createRegra` aceita `logTodo` (padrão `false`) e `habilitada` (padrão `true`), booleanos (outro tipo = 400 `validacao`).
O script **sempre** traz as duas linhas, depois de `set nat` (accept) ou dos perfis/`set users` (deny) e antes de
`set comment`: `set logtraffic all` (ligado, todas as sessões) ou `set logtraffic utm` (desligado, só eventos de
segurança) e `set status enable` ou `set status disable` (regra pedida desabilitada). As outras opções de log do FortiOS
(application health metrics, log ao iniciar a sessão) ficam com o padrão do firewall e não aparecem. Gravados em
`tasks.log_trafego` (`all | utm`) e `tasks.habilitada` (boolean), em texto como `nat`/`acao`; null nos chamados antigos e
nos de objeto. `list` devolve `habilitada` (o front mostra o selo "Criada desabilitada" quando é `false`); `get` devolve
os dois. O e-mail de chamado novo traz "Log" e "Status da regra". Snapshots: as regras antigas ganharam só as duas linhas
(`set logtraffic utm`, `set status enable`); a equivalência com o gerador HTML legado compara sem elas.

### Marcador de auditoria no comentário (migration 020)

Todo script novo (regra e os 6 tipos de objeto) sai **sempre** com `set comment`, o último `set` antes do `next`, terminando
no marcador `ISendIt#<número do chamado>` (`comentarioComMarcador`, `MARCADOR` em `server/fortios/script.js`). O texto do
usuário (`desc`) vem antes, separado por `" | "`; sem texto, só o marcador. Texto e marcador passam por `escapeFortiValue`
uma vez só:

```
set comment "Liberar acesso ao ERP | ISendIt#123"
set comment "ISendIt#124"
```

- O número existe antes do script: `createRegra`/`createObjeto` validam tudo (schema, acesso, inventário, nome) →
  `reservar_numero_chamado(pai)` → script com o número → `paraGravar` com `numero` → `criar_chamado` (grava o número
  reservado; o servidor confere que o devolvido é o mesmo, senão 500). Um 400/409 não gasta número; uma falha depois da reserva
  deixa um buraco na sequência (aceito, como chamados apagados).
- `buildPolicyScript`/`buildObjetoScript` exigem `numeroChamado` (inteiro positivo; sem ele, erro: não existe script sem marcador).
- `desc` não pode conter `ISendIt#` em nenhuma caixa (`/isendit#/i`): 400 `validacao`, "O comentário não pode conter
  ISendIt#." (en: "The comment cannot contain ISendIt#."). Limites: regra 1000, objeto **235** (antes 255), contados
  escapados (mesma mensagem de tamanho de antes). Espelho no front: `src/lib/comentario.js` (testado contra o servidor).
- `tasks.descricao` guarda só o texto do usuário; o e-mail de chamado novo leva o script com o marcador. Chamados antigos não
  mudam (o script deles não é gerado de novo). Os únicos geradores são `createRegra`, `createObjeto` e `createVpn`.

### Perfis de segurança na regra (T1 fase 1)

`createRegra` aceita `perfis` opcional (null ou ausente = regra como antes, script igual), discriminado por `tipo`:

| `tipo` | Campos | Gravado em `tasks.perfis` (cifrado, JSON) |
|---|---|---|
| `individual` | `inspecao` (`flow` padrão \| `proxy`), `ssl` **obrigatório** e **ao menos um** de `av`, `web`, `dns`, `app`, `ips` (só SSL = 400 `validacao`). Nomes até 200, uma linha | `{ tipo, inspecao, ssl, ... }` só com os escolhidos |
| `grupo` | `grupo` obrigatório (outras chaves são descartadas) | `{ tipo: 'grupo', grupo }` |

Ordem dos erros (nada gravado, nenhum e-mail): 400 `validacao` → **400 `perfis_deny`** (perfis com `action: deny`, antes de ler a
localidade) → 404 de acesso → 409 `inventario_desatualizado` → 409 `nome_duplicado` → **400 `perfis_indisponiveis`** (`motivo`:
`policy_based` = "Este firewall está em modo NGFW policy-based…", fora do escopo da T1; `reimportar` = `ngfw_modo` null) → 400
`objeto_inexistente` (cada perfil tem que existir **na categoria dele** no inventário da localidade, comparação exata; campo
`perfis.ssl|av|web|dns|app|ips|grupo`) → **400 `perfil_proxy`** (AV ou Web Filter com `info = 'proxy'` e `inspecao: 'flow'`;
`campos: [{ campo: 'perfis.av'|'perfis.web', nomes }]`).

Script (`buildPolicyScript`, `linhasDePerfis`): depois de `set groups`/`set users` e antes de `set nat`, com `escapeFortiValue`:
individual = `set utm-status enable`, `set inspection-mode flow|proxy`, `set ssl-ssh-profile "…"` e só os escolhidos (`av-profile`,
`webfilter-profile`, `dnsfilter-profile`, `application-list`, `ips-sensor`, nessa ordem); grupo = `set utm-status enable`,
`set profile-type group`, `set profile-group "…"` (sem `inspection-mode` nem `ssl-ssh-profile`, como na especificação: o grupo
já tem o SSL dele). Snapshots `buildPolicyScript (T1, perfis de segurança)`; os anteriores não mudaram.

`get` devolve `perfis` (objeto ou null) para todos que veem o chamado. O e-mail de chamado novo traz os perfis nos detalhes.
`objetos.list` aceita as categorias de perfil no filtro `categorias`.

### NAT na regra e pedidos de VIP e IP pool (migration 023)

Só `server/fortios/nat.js` monta e lê o JSON de NAT (`tasks.nat_info` e o `info` dos objetos `vip`, `grupo_vip` e `ippool`).

**Regra.** `createRegra` aceita `natPool` (um nome só, nunca uma lista: nome com vírgula é um nome). `natPool` com `nat: disable`
ou com `deny` = 400 `validacao`. VIP e grupo de VIP valem em `objetodestino`, sozinhos ou junto com endereços, também com `deny`.

| Localidade (`central_nat`) | IP da interface (`nat: enable`) | IP pool | VIP no destino |
|---|---|---|---|
| `false` | sim | sim | sim |
| `null` (não reimportada com os comandos novos) | sim | 400 `nat_indisponivel`, `motivo: reimportar` | não há VIP no inventário |
| `true` (Central NAT) | 400 `nat_indisponivel`, `motivo: central_nat` | idem | idem |

Num firewall com Central NAT a regra sem NAT é aceita: `tasks.nat` fica **null**, o script sai sem nenhuma linha de NAT e o
e-mail diz que o NAT não foi gerado.

Ordem dos erros: 404 → 409 `inventario_desatualizado` → 409 `nome_duplicado` → 400 `perfis_indisponiveis` → **400
`nat_indisponivel`** → 400 `objeto_inexistente` (o pool no campo `natPool`) → **400 `vip_interface`** → 400 `perfil_proxy`.

`vip_interface` (`campos: [{ campo: 'objetodestino', nomes }]`): a `extintf` do VIP tem que casar com a interface de origem. Casa
quando a `extintf` é `any`, a origem é `any`, as duas são iguais (sem o alias) ou a origem é uma zona (comum ou SD-WAN) que tem
a `extintf` entre os membros. No grupo de VIP vale a interface do grupo. VIP `access-proxy` (ZTNA) é importado, mas não é aceito.

Script: `set nat "enable"` como antes (com aspas) e, com pool, `set ippool enable` e `set poolname "<nome>"` logo depois. Regra
sem pool e sem Central NAT sai idêntica à de antes. O VIP entra no `set dstaddr` como qualquer endereço.

**Pedidos** (`createObjeto`), só com `central_nat = false` (senão 400 `nat_indisponivel`):

| `formType` | Campos | Script |
|---|---|---|
| `vip` | `vip: { extip, mappedip, extintf?, portForward, protocolo?, extport?, mappedport? }`. Um IPv4 cada (nunca `0.0.0.0`); `extintf` padrão `any`, senão uma interface do inventário, inclusive membro de zona, nunca a própria zona (400 `objeto_inexistente`, campo `vip.extintf`). Com `portForward`: `TCP`/`UDP`, porta ou faixa, as duas com a mesma quantidade de portas. Sem: protocolo e portas são descartados | `config firewall vip` |
| `ippool` | `ippool: { tipo: overload \| one-to-one, inicio, fim }` (`overload` por padrão; a faixa é comparada como número) | `config firewall ippool`, com `set comments` (**plural**: é o nome do campo no FortiOS) |

- Nome: o VIP divide o espaço `endereco` com address e addrgrp; o IP pool tem o espaço dele (`verificarNome` aceita `ippool`).
- Gravado: `tasks.nat_info` (cifrado) e o objeto no inventário. `get` devolve `natInfo` decifrado, nunca `nat_info`.
- Dependências (018/021): o VIP do destino e o IP pool da regra bloqueiam, desbloqueiam, cancelam em cascata e religam como
  qualquer objeto pedido.

**Importação e listas:** `import` grava com `importar_config_nat` e devolve também `centralNat` (`true`, `false` ou `null` = o
arquivo não veio com os comandos novos) e as contagens `vips`, `gruposVip`, `ippools`. `inventarioStatus` devolve `centralNat`.
`objetos.list` devolve o `info` já em texto (`203.0.113.11 → 10.0.0.6 · TCP 443 → 8443`) e `nat` (`{ tipo, extintf }`, com
`membros` no grupo de VIP; `{ tipo }` no pool).

### VPN na importação (T2 fase 1, migration 024)

- **`import`** grava com `importar_config_vpn`. `contagem` ganha `tuneis` (interfaces `tipo: 'vpn'`: `set type tunnel`, inclusive
  as que o FortiOS cria, como `ssl.root`; antes contavam em `interfaces`) e `nomesVpn` (phase1 + phase2, sem repetição). Grava
  `localidades.vpn_nomes` (JSON cifrado, **sempre**, `[]` sem nenhum) e, nas zonas SD-WAN, `interfaces.detalhes`
  (`{ "<membro>": { alias, ip, tunel } }`, cifrado; `ip` só no modo estático e diferente de `0.0.0.0`). O túnel de chamado ainda
  aberto fica, menos quando o arquivo já o traz (sem o alias e sem diferenciar maiúsculas): aí vale o do firewall.
- **PSK:** nunca chega ao servidor. O parser não lê nenhum `set` de `vpn ipsec phase1-interface`/`phase2-interface`, só os `edit`.
- **`inventarioStatus`** devolve `vpnImportada` (`vpn_nomes` não é null).
- **`interfaces.list`** devolve `tipo: 'vpn'`, `detalhes` (só zonas SD-WAN) e `pendente: { tarefaId, numero, status }` (só o
  túnel de chamado não concluído; a mesma consulta única de `objetos.list`).
- **`interfaces.rename`/`delete`** desse túnel: 409 `interface_de_chamado` ("Este túnel é do chamado #N. Conclua ou cancele o
  chamado."). `create` e `rename` para o nome de um túnel de chamado: 409 `duplicado`, sem diferenciar maiúsculas nem o alias.
- A interface externa do VIP continua aceitando túneis.

### Pedido de VPN IPsec (T2 fase 2, `createVpn`)

Só `filha` (Admin e Analista). Listas = nomes separados por vírgula. **Não existe campo de PSK**: chaves desconhecidas do body são
descartadas pelo schema (teste com varredura de banco, e-mail, resposta e console).

| Campo | Aceita (padrão) |
|---|---|
| `localidade`, `obs`, `desc` | como nos objetos (`desc` até 235, contado escapado, sem o marcador) |
| `nome` | `^[A-Za-z0-9_-]{1,15}$` |
| `wan` | interface física de uma zona SD-WAN, nunca um túnel (400 `wan_invalida`) |
| `redesLocais`, `redesRemotas` | sub-redes e grupos só de sub-redes, até 100 redes por lado depois de expandir |
| `peer` | IPv4 fora de `0.0.0.0/8`, `127.0.0.0/8` e de `224.0.0.0` em diante |
| `ike` | `2` (padrão), `1` |
| `fase1Proposta`, `fase2Proposta` | `aes256-sha256` (padrão), `aes128-sha256`, `aes256gcm` (só IKEv2) |
| `fase1Dh`, `fase2Dh` | `14` (padrão), `19`, `20`, `21` |
| `fase1Keylife`, `fase2Keylife` | 120 a 172800 (86400 / 43200) |
| `pfs` | `true` (padrão); `false` descarta `fase2Dh` |
| `seletores` | `todos` (padrão), `especificos` |
| `dpd` | `on-idle` (padrão), `on-demand` |
| `gerarRegras` | `true` (padrão); `false` descarta `interfaceLocal` e `servicos` |
| `interfaceLocal` | obrigatória com `gerarRegras`: interface, zona ou túnel; `any` recusada |
| `servicos` | serviços do inventário (`ALL`) |

**Ordem dos erros** (nada gravado e nenhum número gasto): 400 `validacao` → 404 → 409 `inventario_desatualizado` → 409
`nome_duplicado` → 400 `wan_invalida` → `objeto_inexistente` → `rede_invalida` (FQDN, MAC, faixa, VIP, `/0`, grupo com algum desses)
→ `redes_demais` → `redes_sobrepostas` → `peer_igual_wan` → `peer_na_rede_remota` → `seletor_unico` (um objeto ou grupo por lado) →
`seletor_ikev1` (uma rede por lado). Localidade sem `vpn_nomes` (importada antes da T2) não é bloqueada.

**Nome** (`situacaoDoNomeVpn`, também em `verificarNome` com `espaco: 'vpn'` e `gerarRegras?`), sem diferenciar maiúsculas:
`motivo` = `firewall` (interface, zona, túnel, membro de zona, `vpn_nomes`, inclusive `<nome>_P2`, ou VPN concluída depois da
importação), `chamado` (VPN em aberto) ou `regra` (`<nome>_OUT`/`<nome>_IN` já existe). Ao contrário, `createRegra` recusa
`X_OUT`/`X_IN` se o chamado da VPN `X` gera as regras.

**Script** (`buildVpnScript`, snapshots em `vpn.test.js.snap`): phase1, phase2 (`<nome>_P2`), uma rota e uma blackhole por rede remota
expandida e, com `gerarRegras`, as regras `_OUT` e `_IN` sem linha de NAT. Todo `edit` leva o marcador (`set comments`; nas rotas,
`set comment`). A PSK sai como `LINHA_PSK_PENDENTE`, sem aspas de propósito: colada como está, o FortiGate recusa a linha.

**Gravação:** `criar_chamado` (024) grava `tasks.vpn_info` (cifrado) e o túnel no inventário. `get` devolve `vpnInfo` para todos que
veem o chamado; `vpn_info` não sai. O e-mail leva o script com a linha pendente e o aviso de que a chave não está nele.
A fase 4 (chave na hora de copiar e parâmetros para o peer) é só do front, a partir de `script` e `vpnInfo`: nenhuma ação nova.

**Dependências:** a VPN depende das redes, dos serviços e do túnel pendente usado como interface local. Dependem dela a regra
(origem ou destino) e o VIP (`extintf`) que usam o túnel dela. Bloqueio, desbloqueio e cascata são os mesmos dos objetos.

### Objetos (T0 fase 3): MAC, serviço e grupo de serviços

`createObjeto` aceita seis tipos (`formType` = `tasks.type`). Todo campo que vai para o script passa por `texto(..., { linha:
true })` (quebra de linha ou caractere de controle = 400) e todo valor entre aspas por `escapeFortiValue`. O schema normaliza
(MACs, portas, membros sem repetição) e o script, a tarefa e o inventário usam os mesmos valores. Ordem dos erros: 400 de
validação → 404 de acesso → 409 `nome_duplicado` → 400 `objeto_inexistente`.

| `formType` | Campos | Gravado na tarefa | Script |
|---|---|---|---|
| `ip`, `fqdn` | como antes | como antes | como antes |
| `mac` | `macs` (`"a, b"`; `aa:bb:cc:dd:ee:ff` ou `AA-BB-CC-DD-EE-FF`, normalizado para minúsculas com `:`; 1 a **50**, sem repetição) | `membros` = os MACs (`, `) | `config firewall address` / `set type mac` / `set macaddr "a" "b"` |
| `addressGroup` | `membros` (endereços e grupos de endereço **do inventário**, comparação exata; 400 `objeto_inexistente` com `campos: [{ campo: 'membros', nomes }]`, conferência nova na fase 3) | `membros` | `config firewall addrgrp` |
| `servico` | TCP/UDP/SCTP (ajuste da T0, vários protocolos): `linhas: [{ protocolo: TCP\|UDP\|SCTP, portas, portaOrigem? }]` (1 a 48 linhas; várias do mesmo protocolo valem; `portas` = porta ou faixa `1000-2000`, 1 a 65535, início ≤ fim, separadas por espaço ou vírgula; `portaOrigem` opcional, 0 a 65535, vale só para as portas da linha). Até **16** entradas `destino[:origem]` **por protocolo**; a mesma entrada duas vezes no mesmo protocolo = 400 "Porta repetida no protocolo TCP: 443." (outra origem ou outro protocolo não é repetida). O formato antigo (`protocolo` TCP/UDP/SCTP + `portas` + `portaOrigem`) continua aceito e vira uma linha. ICMP: `protocolo: 'ICMP'` + `icmpTipo` opcional (0 a 255). IP: `protocolo: 'IP'` + `protocoloNumero` obrigatório (0 a 255). Regras puras em `server/fortios/servico.js` (espelho no front: `src/lib/servico.js`) | `protocolo` e `porta` (cifrados). Com portas: `protocolo` = os protocolos usados (`TCP`, `TCP/UDP`, `TCP/UDP/SCTP`); `porta` com **um** protocolo = as entradas como antes (`8443:1024-2000 9000-9100:1024-2000`), com **vários** = o formato do resumo do import (`TCP 2222 8443:1024-65535 · UDP 2222`). ICMP: o tipo (pode ser vazio); IP: o número | `config firewall service custom` / um `set tcp-portrange`/`udp-portrange`/`sctp-portrange` por protocolo, nessa ordem, com as entradas das linhas daquele protocolo juntas (`set tcp-portrange 2222 8443:1024-65535` + `set udp-portrange 2222`), sem `set protocol`; ICMP: `set protocol ICMP` + `set icmptype N`; IP: `set protocol IP` + `set protocol-number N`. Portas sem aspas (números validados). Inventário: `info` = `TCP 2222 8443:1024-65535 · UDP 2222` |
| `grupoServico` | `membros` (serviços e grupos de serviço do inventário, exato; 400 `objeto_inexistente`) | `membros` | `config firewall service group` / `set member "a" "b"` |

Um grupo não pode conter a si mesmo (400 `validacao`, "Um grupo não pode conter a si mesmo."). `set comment` sempre, com o
marcador da auditoria (abaixo).
O formato das linhas é o dos tipos antigos (`edit`/`set` com 4 espaços, `next`/`end` na coluna 0); snapshots em
`server/fortios/__snapshots__/script.test.js.snap` (`buildObjetoScript (T0 fase 3)`).

**Nome de objeto único (7b)** (`situacaoDoNomeObjeto`, `server/regra-inventario.js`): espaço `endereco` (`ip`, `fqdn`, `mac`,
`addressGroup`) ou `servico` (`servico`, `grupoServico`). Duplicado, **sem diferenciar maiúsculas** (`trim` + minúsculas), se o
nome está no inventário da localidade no mesmo espaço (decifrado e comparado em memória: o `nome_hash` é exato) ou é o `nome` de
um chamado do mesmo espaço na localidade com status `aberto`, `em_andamento` ou `aguardando_cliente`. 409 `nome_duplicado`,
"Já existe um objeto com este nome neste firewall.", com `motivo`: `firewall` (importado) ou `chamado` (objeto de chamado não
concluído). Cancelados não contam. Antes da fase 3, o código era `duplicado` e a comparação era exata pelo hash.

### Dependência de objeto pendente (T1 fase 2, migration 018)

Um objeto pedido pelo iSendIt entra no inventário na abertura, antes de existir no firewall. Quem o usa antes de ele ser aplicado
fica **bloqueado** (`server/regra-inventario.js`: `dependenciasCandidatas`, `dependenciasDos`, `dependentesDo`, `estaBloqueado`).

- **Criação** (`createRegra`, `createObjeto`): os nomes usados (regra: `objetoorigem`, `objetodestino`, `porta`; `addressGroup` e
  `grupoServico`: `membros`; comparação exata, como a conferência do inventário) que estão no inventário com `origem = 'tarefa'`
  são candidatos. A função `criar_chamado(p_empresa, p_tarefa jsonb, p_depende_de bigint[], p_objeto jsonb)` grava numa
  transação a linha do chamado (já cifrada), as dependências que o banco confirma (mesma Administradora e localidade, chamado
  aberto, em andamento ou aguardando), o objeto no inventário (antes era um insert separado) e a **religação**. Usuários, grupos
  de usuário, interfaces e perfis nunca geram dependência. Nada transitivo: a regra que usa um grupo depende só do grupo.
  Resposta ganha `bloqueado`. 23505 do objeto = 409 `nome_duplicado` (`motivo: chamado`).
- **Bloqueado** = alguma dependência cujo chamado não está `concluido` (aberto, em andamento, aguardando **ou cancelado**).
- **`get`**: sem `script`/`script_formato` enquanto bloqueado, para todos; `dependencias` com o status de cada uma;
  `dependentes` no chamado de objeto. **`list`**: `bloqueado` por item.
- **E-mail de chamado novo** bloqueado: sem o script (nem `<pre>`), com "Este chamado depende do chamado #N (criação do objeto
  X), ainda não concluído. Conclua-o antes de aplicar esta regra / este grupo." por dependência, `#N` com link
  `/tarefas?chamado=<id>`.
- **`updateStatus` para `concluido`** bloqueado: **409** `dependencia_pendente`, nada muda (checagem na `mudar_status_chamado`,
  `IS409`; vale para a Administradora e o Admin do cliente). Os outros status continuam livres.
- **Concluir o objeto**: na mesma transação, os dependentes abertos que ficaram sem dependência pendente ganham o evento
  `tipo 'dependencia'`, `evento 'desbloqueada'` (`dependencia_tarefa_id` = o objeto). Aviso por e-mail (`waitUntil`, tag
  `desbloqueio`, `email.desbloqueio`, sem o script): o **responsável** (ativo, `email_mensagens`) ou, sem responsável, os
  usuários da Administradora com `email_tarefas`. Respeita o limite de 10 min por chamado (`reservar_aviso_tarefa`).
- **Reabrir** um objeto concluído volta a bloquear os dependentes não concluídos (o bloqueio é calculado).
- **Cancelar (021, cancelamento em cascata):** além de tirar o objeto do inventário, todo chamado que depende do cancelado,
  **direta ou indiretamente** (objeto → grupo → regra), e está `aberto`, `em_andamento` ou `aguardando_cliente` é
  **cancelado na mesma transação** (dentro da `mudar_status_chamado`: vale para a tela e para a API chamada direto).
  Concluídos e já cancelados não mudam e não propagam. Cada cascateado perde os objetos que criou no inventário e ganha **um**
  evento `tipo 'dependencia'`, `evento 'cancelada_cascata'` (`automatico`, `dependencia_tarefa_id` = o chamado da cadeia do
  qual ele dependia direto, `via`), com a conversa nova para o outro lado. Não exige responsável nem comentário no
  cascateado (a 015 vale só para o chamado que a pessoa cancelou). Reabrir o cancelado não reabre nada. A lista vem de
  `dependentes_em_cascata(p_tarefa)` (a mesma do `get`, `cascata`). Antes (018) os dependentes iam para
  `aguardando_cliente` (evento `cancelada`); esses eventos antigos continuam válidos.
  - Resposta do `updateStatus`: `canceladosEmCascata: [{ id, numero, statusAnterior }]` (o front marca como cancelados).
  - **E-mail** (`waitUntil`, tag `cancelamento_cascata`, `email.cancelamentoCascata`, `emailDeCancelamentoEmCascata`), um por
    chamado cascateado e pessoa, **sem o script**: assunto "Chamado #12 cancelado" / "Ticket #12 canceled"; corpo "Cancelado
    automaticamente porque o chamado #10 (objeto X), do qual este dependia, foi cancelado." e o botão para o chamado.
    Destinatários: os usuários ativos do **cliente** com `email_mensagens` + o **responsável** do chamado (ativo, com
    `email_mensagens`, de qualquer lado) ou, sem responsável, os usuários da Administradora com `email_tarefas`; sem repetir
    endereço. Forçado: não passa pelo limite de 10 min. Logs sem e-mail nem nome.
  - O aviso antigo de conversa `motivo: dependencia` saiu (com as chaves `assuntoDependencia`/`introDependencia` do i18n).
- **Religação** (decisão do Victor, 06/12; desde a 021 só atua nos chamados que **já estavam** em `aguardando_cliente` por um
  objeto cancelado antes da migration): um objeto novo com o mesmo nome (sem diferenciar maiúsculas), do mesmo espaço e na
  mesma localidade de um chamado cancelado passa a ser a dependência dos chamados ainda não concluídos nem cancelados que apontavam
  para o cancelado (evento `religada`); o dependente em `aguardando_cliente` volta para `em_andamento` (evento automático).
- **`mensagens`**: eventos `tipo: 'dependencia'` com `evento` (`cancelada | cancelada_cascata | religada | desbloqueada`) e `dependencia: { id, numero, nome, type } | null` (uma consulta
  para a página); o texto não é gravado, o front monta a frase.
- **Novo objeto sem sair da regra (T1 fase 3):** o painel do formulário de regra usa o mesmo `createObjeto` de Enviar objeto
  (nenhuma ação nova). O chamado do objeto nasce sozinho; o vínculo com a regra é a dependência gravada quando a regra é
  enviada (a regra ainda não existe no envio do objeto). Se a pessoa desistir da regra, o chamado do objeto fica como qualquer
  outro. `objetos.list` marca os objetos pendentes (`pendente`) e `createRegra` devolve as `dependencias`.
- **Backfill** dos chamados de antes da 018: `npm run cripto -- dependencias [--aplicar]` (idempotente; só números e contagens).

### Responsável pelo chamado (migration 015)

- `tasks.responsavel_usuario` (uuid null, FK `usuarios` `on delete set null`). Todo chamado nasce sem responsável.
- `list` e `get` devolvem `responsavel: { id, nome, lado: 'administradora' | 'cliente', voce } | null` (para os dois lados e
  todos os perfis), com o **nome atual** do usuário (`null` = sem nome: o front mostra "Usuário sem nome", nunca o e-mail).
  Uma consulta só a `usuarios` por página (`in('id', ids)`), sem N+1. `responsavel_usuario` não sai.
- `list` aceita `responsavel: 'meus' | 'sem'` (combinável com `status` e `busca`; outro valor = 400). `counts` ganha `meus`
  (os do usuário logado) e `semResponsavel`, sem considerar `status`/`busca` (duas contagens `head` em paralelo).
- Evento `tipo: 'responsavel'` na linha do tempo: `responsavelNome` = o nome gravado na hora (`null` = removeu; `''` =
  usuário sem nome), `texto` null. **Não** marca a conversa como nova (não mexe em `ultima_msg_*`).
- **Status só com responsável:** `updateStatus` que **muda** o status de um chamado sem responsável = **422**
  `sem_responsavel` ("Defina um responsável antes de mudar o status do chamado."), nada muda e nenhum e-mail sai. Vale para
  a Administradora e o Admin do cliente. Só comentar (mesmo status) continua livre; a volta automática para `em_andamento`
  quando o cliente responde um `aguardando_cliente` também. Conferido no servidor antes da função SQL (chamado de outra
  empresa continua 404).
- Rebaixar um Admin do **cliente** para Analista tira ele de responsável dos chamados daquele cliente (`updateUsuario`, log
  com a contagem). Remover o usuário: a FK limpa; os eventos antigos mantêm o nome.
- **E-mail** para a pessoa definida (não quando ela mesma se definiu, nem ao tirar), em segundo plano, no idioma dela, só com
  `email_mensagens` ligado e o convite aceito: "Você é o responsável pelo chamado #N" / "You were assigned ticket #N", link
  `/tarefas?chamado=<id>`, tag `tipo: responsavel`.

### `list`: paginação, filtros e contagens (B19)

- Ordem `created_at desc, id desc`. Pai: `empresa_destino_uuid = sub`; Filha: `empresa_origem_uuid = sub`.
- Colunas: Pai `id, numero, created_at, type, nome, localidade, status, empresa_origem, naoLida`; Filha sem `empresa_origem`. **Nunca `script`.**
  `numero` (011) é o número do chamado na Administradora (`#12`; `null` nos legados sem destino). `naoLida` = a última mensagem
  do outro lado é mais nova que a última leitura deste lado (calculado no servidor; as colunas `ultima_msg_*`/`lida_*` não saem).
- `limite`: padrão 20, de 1 a 50 (400 fora disso).
- `status`: um dos 4 status (400 se outro).
- `busca`: até 100 caracteres, sem quebra de linha. `ilike` em `nome`, `localidade` e, só para a Pai, `empresa_origem`; se o
  termo for `#123` ou só dígitos (até 9), também `numero = 123`.
  `%`, `_` e `\` são escapados (a busca é literal). O valor vai entre aspas no filtro do PostgREST, então aspas,
  vírgulas e parênteses não quebram a consulta. Exceção conhecida: o PostgREST trata `*` como curinga no `ilike`.
- **Keyset**: `nextCursor` é o base64url de `created_at|id` da última tarefa da página, ou `null` na última página.
  A página seguinte manda o mesmo `status`/`busca`/`limite` + `cursor`. Cursor malformado: 400. Empates de
  `created_at` são desempatados pelo `id` (nenhuma tarefa é pulada ou repetida).
- `counts` (`{ aberto, em_andamento, aguardando_cliente, concluido, cancelado, total }`, via `contar_tarefas`) vem **só na primeira página**
  (sem `cursor`) e ignora `status`/`busca`: é para os chips de filtro. Página e contagem rodam em paralelo.

### Conversa do chamado (migration 011)

- **Número:** o trigger `tasks_atribuir_numero` dá o próximo número da Administradora (`tarefas_numeracao`, contador por
  `empresa_destino_uuid`) em todo insert, inclusive os do código antigo; `createRegra`/`createObjeto` devolvem `numero` e o assunto
  do e-mail de chamado novo começa com `#N`. O número nunca muda (trigger `tasks_manter_numero`).
- **Linha do tempo** (`tarefa_mensagens`): mensagens e mudanças de status, `texto` cifrado (`CAMPOS`, AAD
  `isendit:tarefa_mensagens.texto`). Chamados antigos não têm eventos; o front mostra "Chamado aberto por …" com o `created_at`.
- **Quem fez (012):** `mudar_status_tarefa_usuario` e `enviar_mensagem_tarefa_usuario` gravam `autor_usuario` e `autor_nome`; as
  tarefas novas, `tasks.autor_usuario`/`autor_nome` e `autor` = o e-mail do usuário.
- **Avisos por e-mail por usuário (012):** cada usuário **ativo** da empresa destinatária com o aviso ligado
  (`usuarios.email_mensagens`; no chamado novo, `usuarios.email_tarefas`), menos quem escreveu, no idioma de cada um, numa
  chamada de lote do Resend (`enviarEmails`, `/emails/batch`). A reserva de 10 minutos continua por chamado e empresa.
- **Avisos por e-mail** (`waitUntil`, nunca falham a ação): mensagem nova → o outro lado; comentário de status → o Cliente;
  `aguardando_cliente` → o Cliente, sempre (forçado). No máximo **um aviso a cada 10 minutos por chamado e destinatário**
  (`reservar_aviso_tarefa`, `aviso_<papel>_em`), menos o forçado. Quem desligou (`usuarios.email_mensagens = false`, 012) não recebe;
  ninguém com o aviso ligado = log `aviso não enviado (preferência desligada)`. No idioma salvo do destinatário; `escapeHtml`; o **texto da mensagem não vai
  no e-mail** (só "nova mensagem no chamado #N" e o link `${NEXT_PUBLIC_BASE_URL}/tarefas?chamado=<id>&aba=conversa`); `tipo: conversa`.
- `aguardando_cliente` conta como aberto no import (objetos de tarefa mantidos), como `aberto`/`em_andamento`.

### Criação (regra e objeto)

- Filha e Pai lidas **do banco numa consulta só** (`in('uuid', [sub, pai])`); o destino nunca vem do body (S4). Filha sem
  Pai: 403. Se a Pai do banco não for a do token (o vínculo mudou depois do login): 401 `sessao_invalida`, e o front pede login de novo.
- `createObjeto` carrega o inventário da localidade e confere o nome (7b) em paralelo com a busca das empresas.
- `status = 'aberto'`, `autor` = e-mail do **usuário** logado (012), `autor_usuario`/`autor_nome` = ele.
- **Script em texto puro** (`server/fortios/script.js`), gravado com `script_formato = 'texto'`. É o mesmo texto que o admin
  copiava antes (teste de equivalência contra o gerador HTML legado), com estas diferenças de propósito:
  - todo valor entre aspas passa por `escapeFortiValue` (`\` → `\\`, `"` → `\"`): um nome `a"b` gera `set name "a\"b"` (S8);
  - itens vazios de lista são descartados;
  - o script de addrgrp não começa mais com uma linha em branco.
- **Validação dos campos que vão para o script** (400 com mensagem): sem quebra de linha nem caractere de controle
  (`"O nome da regra não pode ter quebra de linha nem caracteres de controle."`). A observação pode ter várias linhas (só vai para o e-mail e a tarefa).
- Limites do FortiOS 7.x: nome de policy até **35** caracteres; nome de address/addrgrp/service/service group até **79**; comentário (texto do usuário) de
  objeto até **235** e de policy até **1000**, contados **depois do escape** (`"` e `\` dobram), porque o marcador ` | ISendIt#<nº>`
  (até 20) entra no mesmo `set comment` (FortiOS 7.4: objetos 255, policy 1023). O front limita os campos (`maxLength`).
- Regra: `nat` e `acao` gravados como 1/0; `desc` opcional (B8); interfaces sem o sufixo de alias.
- Objeto: `mascara` (smallint) só para IP, `null` nos outros tipos (B9). `membros` gravado normalizado (`a, b`).
- **Objeto no inventário (B14):** entra em `objetos` da Pai já na abertura (para aparecer no autocomplete), com
  `origem = 'tarefa'`, `tarefa_id` e a `categoria` do tipo (T0 fase 3: `ip`/`fqdn`/`mac` = `endereco`, `addressGroup` =
  `grupo_endereco`, `servico` = `servico`, `grupoServico` = `grupo_servico`; o `nome_hash` usa o espaço da categoria). O
  `info` segue o formato do import (`set member a, b`, `set fqdn "x"`, `set subnet ip máscara`, `set macaddr "a" "b"`,
  `TCP 8443 9000-9100`, `ICMP tipo 8`, `IP 47`).
  - `updateStatus` para `cancelado` apaga os objetos com aquele `tarefa_id` (da mesma Pai) e, desde a 021, os dos chamados
    cancelados em cascata.
  - Voltar de `cancelado` para outro status **não recria** o objeto. Ele volta com o próximo import (se foi aplicado no firewall) ou com uma nova tarefa.
  - O import mantém os objetos de tarefas `aberto`/`em_andamento` e apaga os de tarefas concluídas ou canceladas (o import é a verdade do firewall).
- **E-mail fora do caminho crítico (B11):** a tarefa é gravada, a resposta sai e o e-mail é enviado com `waitUntil` de `@vercel/functions`
  (`server/segundo-plano.js`; onde não há `waitUntil`, como testes e Node puro, a função espera o envio). Falha no e-mail só vai para o log
  (`[tasks] createRegra: tarefa gravada, mas o e-mail falhou (validation_error, status 403)`); o usuário sempre vê sucesso. O e-mail leva o script num `<pre>` com `escapeHtml`.

## `POST /api/localidades`

| `type` | Papéis | Entrada | Saída |
|---|---|---|---|
| `list` | pai, filha | (nada) | Pai: `[{ nome, filha: { uuid, nome } \| null }]` (todas as localidades dela, por nome; o nome das Filhas vem de uma consulta só, em paralelo). Filha: `[{ nome }]` só das dela (nunca ids nem a Filha). |
| `create` | pai | `{ nome, filha: uuid }` (**obrigatória**) | `{ success, message }`; 400 `validacao` "Escolha a empresa Filha da localidade." sem `filha` ou com formato inválido; 400 `filha_invalida` se não for Filha da Pai (de outra Pai, uma Pai, inexistente) e nada é criado; 409 se o nome já existe. Via `criar_localidade`. Filha: 403. |
| `update` | pai | `{ nome, novoNome, filha: uuid }` (`novoNome` = `nome` para trocar só a Filha) | `{ message, nome, filha, filhaAnterior, interfaces, objetos, tarefas }`. Nome e Filha numa transação (`atualizar_localidade`); se o nome muda, interfaces, objetos e tarefas acompanham (como o `rename`). 404 se a localidade não é da Pai; 409 se `novoNome` existe; 400 `filha_invalida`. Em qualquer erro **nada muda** (nem o nome, nem a Filha). Filha: 403. |
| `rename` | pai | `{ oldName, newName }` | `{ message, interfaces, objetos, tarefas }` (quantas linhas mudaram); 409 se `newName` existe; 404 se `oldName` não existe |
| `delete` | pai | `{ nome }` | `{ success, message, localidades, interfaces, objetos }` |
| `import` | pai | `{ localidade, conteudo }` (texto do arquivo, até 4 MB) | `{ success, message, contagem: { interfaces, zonas, sdwan, enderecos, gruposEndereco, servicos, gruposServico, usuarios, gruposUsuario, regras, gruposPerfis, perfisSsl, perfisAv, perfisWeb, perfisDns, perfisApp, perfisIps }, ngfwModo, settingsPresente, importadoEm, objetosDeTarefaMantidos }` (T1: `ngfwModo` lido de `system settings`, `profile-based` sem a linha ou sem a seção; `settingsPresente` = a seção veio no arquivo) (T0: **só números**; nomes, inclusive de usuário, não voltam) |
| `inventarioStatus` (T0) | pai, filha (admin, analista) | `{ localidade }` | `{ importadoEm, temServicos, temRegrasNomes, ngfwModo, temPerfis }` (T1: `ngfwModo` = `profile-based` \| `policy-based` \| null, null = ainda não importada com o TXT da T1; `temPerfis` = algum perfil de segurança importado) (para o aviso da fase 2 no formulário de regra). Filha: só a localidade dela (`exigirLocalidade`); de outra Filha, de outra Pai ou inexistente: 404 |

- `rename` chama `renomear_localidade` (uma transação): a localidade, as interfaces, os objetos e as tarefas recebidas pela Pai
  passam para o nome novo (B7). Interfaces/objetos órfãos que já tinham o nome novo (de renomes do código antigo) são apagados antes.
- `delete` chama `excluir_localidade` (uma transação): interfaces, **objetos** e a localidade. As tarefas ficam (histórico com o nome).
  A Filha deixa de vê-la junto. `rename` e `import` não mexem na Filha da localidade.

`import`:
- 413 acima de 4 MB (o corpo de uma função na Vercel aceita 4,5 MB). O front confere antes de enviar.
- `parseFortigateConfig` (ver abaixo). Nada reconhecível (sem interface, objeto nem nome de regra): 400 `vazio`, e nada é apagado.
- **Uma ida ao banco, numa transação** (`importar_config_t1` desde a T1, migration 017, que grava também `localidades.ngfw_modo`; `importar_config_t0` na T0, migration 016; antes `importar_config_cifrado` (010) e
  `importar_config`, B12): confere que a localidade é da empresa logada (404 se não: S3), apaga interfaces e objetos de import, mantém
  os objetos de tarefas ainda não concluídas (`aberto`, `em_andamento`, `aguardando_cliente`), insere tudo com `jsonb_array_elements`
  e grava `regras_nomes` e `importado_em` na localidade. Se qualquer passo falhar, nada muda.
- O que é gravado (T0): interfaces com `tipo` (`interface | zona | sdwan`) e, nas zonas, `membros` (JSON cifrado: o arquivo não é
  guardado, então a relação zona → membros fica gravada aqui); objetos com `categoria` (`endereco | grupo_endereco | servico |
  grupo_servico | usuario | grupo_usuario`), nome e info cifrados e o `nome_hash` **por espaço de nomes** (`docs/cripto.md`);
  `localidades.regras_nomes` (JSON cifrado; null sem nomes) e `importado_em`. O conteúdo do arquivo nunca vai para log.

### Parser (`server/fortios/parser.js`, B13 e T0)

Lê (T0) `config system zone`, `config system interface`, `config system sdwan`, `config firewall address`/`addrgrp`,
`config firewall service custom`/`group`, `config user local`/`group` e as linhas `set name "..."` soltas (saída de
`show firewall policy | grep "set name"`). Retorno: `{ interfaces: [{ nome, tipo, membros }], objetos: [{ nome, categoria, info }],
regras, zonas, sdwan: { habilitado, zonas }, contagem }`.

- **SD-WAN:** só com `set status enable` no nível da seção. Do sub-bloco `config members`, `set interface` e `set zone` (sem `set zone`
  = `virtual-wan-link`, que o `show` omite). Cada zona SD-WAN vira `{ tipo: 'sdwan', membros }`; o resto do SD-WAN (`config zone`,
  `health-check`, `service`) é ignorado. Membros de zona comum ou SD-WAN não entram como interface. Ordem: zonas, zonas SD-WAN,
  interfaces.
- **Endereços:** MAC (`set type mac`, um ou vários `set macaddr`) → `info = set macaddr "…" "…"`.
- **Serviços:** `info` curto (`TCP 443`, `TCP 8443 9000-9100 · UDP 53`, `ICMP tipo 8`, `IP 47`, ou null). Os padrão (ALL, HTTPS…)
  vêm do próprio `show`: nenhuma lista fixa no código. Grupo: `set member a, b`.
- **Usuários:** lista de **permissão**: só `type` (usuário) e `member` (grupo; grupo sem membros entra). `passwd`, tokens, e-mail,
  telefone e qualquer outro campo nunca chegam ao retorno. O `type` é gravado como veio (`password`, `ldap`…) e o `objetos.list`
  o devolve como `type: password` (deixa claro que é o tipo de autenticação, não a senha).
- **VPN (024):** as linhas que são **exatamente** `edit "<nome>"` fora de toda seção (saída de
  `show vpn ipsec phase1-interface | grep edit`; `edit 1`, `edit NOME` e comentários ou segredos com "edit" são ignorados) ou, com
  a seção inteira, os `edit` de primeiro nível. phase1 e phase2 numa lista (`vpnNomes`). Fora das seções, cada linha é lida
  sozinha: uma aspa sem par (comentário cortado pelo grep) não engole as seguintes.
- **Nomes de regras:** só `set name` de profundidade zero (fora de toda seção); linha do prompt, `--More--` e backspaces ignorados;
  sem repetição exata.
- Unicidade por **espaço de nomes**: address + addrgrp, service + service group, user, user group (um address e um service `DNS`
  entram os dois; dois address iguais: vale o primeiro).

Um método só para todas as seções:
a seção começa na linha que é exatamente o cabeçalho e termina no `end` do mesmo nível (sub-blocos aninhados são contados).
Só `edit`/`next`/`end`/`config` em linha própria contam como estrutura, e uma string entre aspas que atravessa linhas é uma linha só:
"end"/"next" em nomes (`backend-srv`) ou comentários não cortam nada. Nomes aceitam `\"` e `\\`. Interfaces e objetos são
deduplicados por nome (vale o primeiro). Diferenças em relação à fase 1, todas de propósito e testadas:
- zone e addrgrp não são mais cortados no primeiro "end" do texto. Antes, um addrgrp com membro `backend-srv` fazia a seção inteira sumir,
  e uma zona `backend` sumia e os membros viravam interfaces;
- `config firewall address6`/`addrgrp6` não se confundem com `address`/`addrgrp`;
- `edit` dentro de sub-blocos de uma interface não vira interface, e só os `set` do próprio item contam;
- seções repetidas (vários VDOMs) são todas lidas.

O snapshot do config de exemplo da fase 1 mudou na T0 só pelo formato do retorno (interfaces como objetos, `categoria` no lugar de
`tipo`, `regras`/`sdwan`/`contagem`) e pelo serviço `HTTPS` que o arquivo já tinha e antes era descartado; os nomes e os `info` são os
mesmos. Fixture da T0: `server/fortios/__fixtures__/config-t0.txt`.

## `POST /api/interfaces`

| `type` | Papéis | Entrada | Saída |
|---|---|---|---|
| `list` | pai, filha | `{ localidade }` | `[{ nome, tipo: 'interface' \| 'zona' \| 'sdwan', membros: string[] }]` de `empresaDona`, na ordem gravada (zonas primeiro), `membros` decifrados (`[]` nas interfaces comuns; T0) (sem `any`; o front acrescenta). Filha: 404 se a localidade não for dela. |
| `create` | pai | `{ localidade, nome }` | `{ success, message }` (`tipo` `interface`, o padrão da 016); 409 se já existe na localidade |
| `rename` | pai | `{ localidade, oldName, newName }` | `{ message }`; 409 duplicado, 404 se não existe |
| `delete` | pai | `{ localidade, nome }` | `{ success, message }` |

## `POST /api/objetos`

| `type` | Papéis | Entrada | Saída |
|---|---|---|---|
| `list` | pai, filha | `{ localidade, categorias? }` (`categorias`: lista de `endereco \| grupo_endereco \| servico \| grupo_servico \| usuario \| grupo_usuario`, 1 a 6; outro valor = 400) | `[{ nome, info, categoria, pendente? }]` de `empresaDona` (autocomplete; linhas anteriores à 016 = `endereco`). T1 fase 3: `pendente: { tarefaId, numero, status }` só nos objetos de `origem = 'tarefa'` cujo chamado **não está concluído** (selo "Pendente – chamado #N"); uma consulta a `tasks` para a lista inteira (`in('id', …)`, só `id, numero, status` dos chamados da empresa dona), nenhuma quando não há objeto de chamado; nada cifrado novo. Filha: 404 se a localidade não for dela. |

---

## Validação de nomes

- Nomes **novos** (`create`, `newName`, campos de tarefa) passam por `trim`.
- Nomes usados para **achar** um registro (`localidade`, `oldName`, `nome` no delete) não passam por `trim` (`chave()` em `server/validar.js`): precisam bater com o banco mesmo com espaços legados.
- Campos que vão para o script FortiOS: `texto(..., { linha: true })` recusa quebra de linha e caracteres de controle.
- Tamanhos máximos: nome de policy 35, nome de objeto 79, outros nomes 200, listas 4000, descrição 1000 (regra) ou 235 (objeto; 020, contados escapados), observação 4000, e-mail 254, senha 200, FQDN 255, busca 100.

## Front

`src/lib/api.js`: `api(endpoint, type, payload, { fallback, auth = true, signal })`, o único `fetch` do front. Manda o `Bearer` do `localStorage.authToken`; em 401 de chamada autenticada dispara `auth:expired`, e o `AuthContext` faz logout e mostra "Sua sessão expirou. Entre novamente.". Chamada autenticada sem token no storage (sessão já encerrada) nem vai ao servidor: lança 401 `sem_token` local, sem disparar o evento de novo. Erros lançam `Error` com `message`, `status` e `code`.

As telas não chamam `api()` direto: tudo passa pelo TanStack Query (`queries.js`/`mutations.js` de cada feature; ver `docs/frontend.md`, "Camada de dados").
A backend fase 3 não mudou nenhum contrato da API.

`ScriptBlock` recebe `formato` (`tasks.script_formato`): `'html'` passa por `scriptToText` (tarefas antigas), `'texto'` é exibido e copiado como está.
A lista de tarefas usa `tasks.list` paginada (`useInfiniteQuery` sobre `nextCursor`), com filtro de status e busca no servidor e os chips pelas `counts`.

## Campos cifrados (migration 010)

Contrato **inalterado**: as respostas trazem os valores decifrados, como antes (inclusive `mascara` numérica em `tasks.get`; `mascara_cifrada`
nunca aparece). No banco, as colunas de `CAMPOS` (`server/campos-cifrados.js`) ficam como `enc:<kid>:<iv>:<tag>:<dados>`. Detalhes,
o que fica legível, chaves e script: `docs/cripto.md`.

- Toda escrita cifrada confere antes (uma vez por instância) a impressão das chaves em `cripto_chaves`: não confere ou não existe =
  500 `configuracao` e nada é gravado. Leituras não dependem disso.
- Valor que não decifra: 500 `interno` com `requestId` (log `[cripto] falha ao decifrar <tabela>.<coluna> id=<id> kid=<kid>`, sem valor).
- O upsert do import é pelo `nome_hash`; a duplicidade de objeto (`createObjeto`, T0 fase 3) decifra os nomes da localidade e compara
  sem diferenciar maiúsculas. O e-mail (login, esqueci a senha, e-mail em uso) pelo
  `email_hash`. Linhas legadas (antes do backfill) continuam legíveis e são achadas pelo texto puro.
- `createCliente` chama `criar_cliente_cifrado` (o servidor confere antes as linhas legadas sem diferenciar maiúsculas); `localidades.import`
  dá hash aos objetos legados da localidade (`garantirObjetosCifrados`) e chama `importar_config_cifrado`.
- `tasks.list` e a busca não mudam (não tocam campo cifrado).

## Testes (`npm test`)

Vitest, ambiente `node`, `server/**/*.test.js`, `src/**/*.test.js` e `scripts/**/*.test.mjs`, variáveis falsas (e chaves de cripto **só de
teste**) em `vitest.config.mjs`:
- `cripto.test.js`: ida e volta, IV aleatório, tag/IV/dados adulterados, `kid` desconhecido, AAD de outra coluna e formato quebrado =
  `CriptoError` sem vazar valor no log, legado passa direto, vazios não cifram, leitura com a chave antiga depois de trocar a ativa, índices
  cegos (normalização do e-mail, maiúsculas e empresa no do objeto), validação das variáveis sem vazar valores.
- `actions/endpoints.test.js` e `actions/clientes.test.js`, bloco "campos cifrados (010)": varredura do banco depois de regra, objetos,
  cliente e import (nenhum texto puro em `CAMPOS`, os valores enviados não aparecem), `tasks.get` de ida e volta (máscara numérica,
  script igual ao gerado), legado legível, login sem diferenciar maiúsculas, conta pendente = mesmo 401, 409 com nome cifrado e legado
  (404 de acesso antes), import mantendo objeto de tarefa cifrado e legado (o do config vence), impressão diferente (escrita 500
  `configuracao`, leitura ok), `CriptoError` = 500 sem detalhe.
- `scripts/cripto.test.mjs`: `backfill` idempotente e sem escrita sem `--aplicar`, linha que mudou no meio é pulada, `verificar` acusa
  texto puro, hash faltando, valor que não decifra e impressão diferente, `rotacionar` v1 → v2, `reindexar`, `decifrar-tudo`,
  `registrar-chaves` (nunca sobrescreve), `criar-administradora`.
- `totp.test.js`: vetores da RFC 6238, janela de ±1 e base32. `actions/mfa.test.js`: ativação, login em duas etapas, desafio x
  sessão/reset/convite, código usado duas vezes e em pedidos simultâneos, recuperação, limites e `mfaResetUsuario`.
- `fortios/script.test.js`: snapshots do gerador HTML legado (congelado), **equivalência** `buildPolicyScript(dto) === scriptToText(HTML legado)` em todos os casos, escape (S8).
- `fortios/parser.test.js`: snapshot do config de exemplo e do `config-t0.txt` (T0: serviços, usuários sem nenhuma credencial no
  retorno, MAC, SD-WAN ligado/desligado/sem `set zone`, nomes de regras, espaços de nomes) e os casos do B13 (`backend-srv`, "end"/"next" em nomes e comentários de várias linhas, aspas escapadas, `set member` em várias linhas, iprange, seções ausentes, address6, sub-blocos, VDOMs, CRLF).
- `actions/importacao-t0.test.js` (T0): import grava categorias, tipos e membros cifrados (varredura: nada sensível em texto puro,
  nenhuma credencial nem decifrando), objetos de tarefa mantidos, `regras_nomes` cifrado, Filha 403, outra empresa 404,
  `interfaces.list`/`objetos.list` (filtro de categorias) e `inventarioStatus`.
- `actions/regra-inventario.test.js` (T0 fase 2): regra só com o inventário, nome de regra único, `verificarNome` (`regra`).
- `actions/objetos-t0.test.js` (T0 fase 3): MAC (normalização, `membros` cifrado, inventário `endereco`, ciclo com a importação do
  mesmo MAC), serviço (TCP com origem, UDP, SCTP, ICMP com e sem tipo, IP; `protocolo`/`porta` cifrados; `get` decifra; cancelar
  tira do inventário; usado numa regra), grupos com membro inexistente ou de outra categoria (400), grupo contendo a si mesmo,
  nome repetido por espaço (caixa diferente = 409, outro espaço aceita, chamado aberto 409 e cancelado libera), validação (MAC,
  portas, faixas, protocolo, ICMP, IP, quebra de linha em cada campo) e mensagens em inglês.
- `fortios/script.test.js`, bloco `buildObjetoScript (T0 fase 3)`: snapshots de MAC (um e vários), serviço TCP/UDP com origem/SCTP/
  ICMP com e sem tipo/IP, grupo de serviços e o escape de `"` e `\` em nome, membros e comentário.
- `src/lib/net.test.js`: MAC e portas, com o front e o servidor dando o mesmo resultado.
- `auth.test.js`: sessão x reset, expiração, reset morre após troca de senha.
- `http.test.js`: 405, 415, 400, 401, 403, 409, 500 sem vazar detalhe, `no-store`.
- `segundo-plano.test.js`: com `waitUntil` a resposta não espera o e-mail; sem ele, espera.
- `actions/endpoints.test.js`: os 5 endpoints com Supabase falso: isolamento entre duas Pais, papéis, S2-S8, B3, B7-B9, B12, B14, B19 (paginação sem pular nem repetir, busca literal, contagens), uma consulta de empresas, e-mail escapado,
  e uma Filha por localidade (008): cada Filha só vê as dela, sem Filha ninguém vê, 404 (e não 409) na localidade de outra Filha sem gravar nem enviar e-mail,
  `create` sem Filha / com Filha de outra Pai / com uuid de Pai, `update` (só Filha, só nome, os dois, 409 e 400 sem mudar nada, outra Pai = 404),
  troca de Filha valendo na hora com as tarefas antigas na lista, import sem mexer na Filha, Filha apagada = `filha_uuid` null, `me`.

As funções SQL são reimplementadas em JS no Supabase falso. As de verdade foram testadas ao vivo (conta Pai, localidade de teste
apagada no fim): paginação com timestamps reais, busca com aspas e vírgulas, UNIQUE, `renomear_localidade`, `excluir_localidade`,
`importar_config` (inclusive a falha no meio sem perder dados). Roteiro manual no fim da fase 2 (`docs/problemas-e-plano.md`).
