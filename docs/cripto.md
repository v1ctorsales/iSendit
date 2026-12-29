# Criptografia de campos

Campos sensíveis das tarefas, dos objetos e o e-mail das empresas são cifrados **no servidor** antes de ir para o banco
(migration `010_cripto_campos.sql`). As chaves vivem só nas variáveis de ambiente da Vercel e no backup. Roteiro de implantação:
`docs/deploy-cripto.md`.

> ## ⚠️ Perda da chave = perda dos dados
>
> - **Chave de cifra perdida:** tarefas, objetos e e-mails cifrados com ela viram **lixo irrecuperável**. O app dá 500 ao abrir esses
>   dados, e os e-mails das empresas somem (sem convite, reset de senha nem aviso de tarefa nova).
> - **Chave de índice perdida** (com a de cifra ainda guardada): dá para recalcular com uma nova (`reindexar`). **As duas perdidas:
>   ninguém entra mais.**
> - Não existe "recuperar pela Supabase" nem "pela Vercel". O backup abaixo é a única saída.

## Backup das chaves (obrigatório, antes de colar na Vercel)

1. Gere as chaves **localmente** e guarde as três (`CRIPTO_CHAVES`, `CRIPTO_CHAVE_ATIVA`, `CRIPTO_INDICE_CHAVE`) **antes** de colar na Vercel:
   - num gerenciador de senhas (Bitwarden, 1Password…) com 2FA, item "iSendIt – chaves de cripto v1", com a data;
   - numa segunda cópia fora dele: arquivo cifrado (ex. 7-Zip AES-256 com senha forte) num pendrive guardado, ou papel num lugar seguro;
   - de preferência, com acesso de uma segunda pessoa de confiança (sócio) ao item do gerenciador.
2. **Teste a restauração** antes do backfill: num terminal novo, com as chaves copiadas **do backup** (não da Vercel) no `.env.local`,
   `npm run cripto -- verificar` tem que decifrar tudo (0 falhas, impressões "confere").
3. Nunca apague uma versão antiga do backup enquanto existir dado ou **backup do banco** cifrado com ela (o Supabase guarda backups por um
   tempo; dumps manuais, para sempre). Na dúvida, guarde para sempre: é um texto curto.
4. Não cole as chaves em chat, issue, commit, print ou log. Se acontecer, trate como vazamento (rotação de emergência, abaixo).
5. A Vercel não é backup: uma variável apagada ou sobrescrita por engano some. No modo "Sensitive", a Vercel nem mostra o valor depois.

Gerar uma chave (PowerShell ou bash): `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.

## O que protege e o que não protege

- **Protege** contra quem tem só o banco: um dump, um backup vazado, a anon/service key do Supabase sem as variáveis da Vercel, o painel
  do Supabase. Lá os campos da lista abaixo aparecem como `enc:v1:…`.
- **Não protege** contra quem tem as variáveis da Vercel ou o servidor (o servidor decifra para trabalhar). **Não é ponta a ponta**: o
  servidor vê tudo, e o e-mail de tarefa nova leva o script em texto para a Administradora.
- **Metadados legíveis:** quais tarefas existem, de quem para quem, quando, status, tipo, nome da tarefa, localidade, quantos objetos
  cada localidade tem e se um campo está vazio.

### Cifrado

| Tabela | Colunas | Observação |
|---|---|---|
| `tasks` | `ip`, `mascara` (em `mascara_cifrada`), `membros`, `fqdn`, `porta`, `interface_origem`, `interface_destino`, `objeto_origem`, `objeto_destino`, `descricao`, `observacao`, `user`, `grupo`, `script`, `autor`, `protocolo` (016), `perfis` (017), `nat_info` (023), `vpn_info` (024) | `mascara` é smallint: o valor vai para `mascara_cifrada` (texto) e `mascara` fica null. `protocolo` (pedido de serviço, fase 3 da T0) nasce cifrada: CHECK `tasks_protocolo_cifrado_check` na 016. `perfis` (T1: JSON com os perfis de segurança da regra, AAD `isendit:tasks.perfis`) nasce cifrada: CHECK `tasks_perfis_cifrado_check` na 017. `nat_info` (JSON com o IP pool da regra ou os dados do VIP/IP pool pedido, AAD `isendit:tasks.nat_info`) nasce cifrada: CHECK `tasks_nat_info_cifrado_check` na 023. `vpn_info` (JSON com o pedido de VPN, **nunca a chave pré-compartilhada**, AAD `isendit:tasks.vpn_info`): CHECK `tasks_vpn_info_cifrado_check` na 024 |
| `objetos` | `nome`, `info` | índice cego `nome_hash` (por espaço de nomes desde a 016, abaixo). Desde a 016 guarda também serviços e usuários do FortiGate (só nome, tipo e membros; **nunca senha**) e, desde a 017, os nomes dos perfis de segurança (`info` = `flow`/`proxy` em AV e Web Filter). Desde a 023, VIPs, grupos de VIP e IP pools (`info` = JSON com IPs, interface e portas, só lido por `server/fortios/nat.js`) |
| `empresas` | `email` | índice cego `email_hash` |
| `tarefa_mensagens` (011) | `texto` | mensagens e comentários de status da conversa. Nasce cifrada: CHECK `tarefa_mensagens_texto_cifrado_check` (`texto like 'enc:v%'`) já na 011 |
| `interfaces` (016) | `membros` | JSON de array com as interfaces membro de uma zona ou zona SD-WAN (o arquivo importado não é guardado). AAD `isendit:interfaces.membros`. Nasce cifrada: CHECK `interfaces_membros_cifrado_check`. O `nome` da interface continua legível |
| `localidades` (016) | `regras_nomes` | JSON de array com os nomes das regras do firewall (`show firewall policy \| grep "set name"`). AAD `isendit:localidades.regras_nomes`. Nasce cifrada: CHECK `localidades_regras_nomes_cifrado_check`. `null` = o arquivo não trouxe nomes |
| `interfaces` (024) | `detalhes` | só nas zonas SD-WAN: JSON com alias, IP e se é túnel, por membro. AAD `isendit:interfaces.detalhes`. CHECK `interfaces_detalhes_cifrado_check` |
| `localidades` (024) | `vpn_nomes` | JSON de array com os nomes de phase1 e phase2. AAD `isendit:localidades.vpn_nomes`. CHECK `localidades_vpn_nomes_cifrado_check`. `[]` cifrado = importada, sem VPN; `null` = ainda não importada desde a T2 |
| `tasks`, `ia_conversas`, `ia_apelidos` (025) | `ia_pedido`; `conteudo`; `termo`, `alvo` | Pedir com IA: o texto do cliente, a conversa em andamento (JSON) e os apelidos por localidade. AAD `isendit:<tabela>.<coluna>`. Nascem cifradas (CHECK); as duas tabelas ficam de fora do `decifrar-tudo`. No navegador, a conversa só existe na memória da página. Senhas e chaves saem antes do envio (abaixo) |
| `usuarios` (012) | `email` | o login de cada pessoa. Nasce cifrada (CHECK `email like 'enc:v%'`), AAD `isendit:usuarios.email`; índice cego `email_hash` (o mesmo HMAC do e-mail de `empresas`: não depende da tabela), **único** no sistema todo |
| `usuarios` (022) | `mfa_segredo` | o segredo do app autenticador (duas etapas). Nasce cifrado (CHECK `like 'enc:v%'`), AAD `isendit:usuarios.mfa_segredo`, sem índice; `verificar` e `rotacionar` cobrem. Só entra num `select` de quem confere o código. **Chave perdida = ninguém com a verificação ligada passa pelo código do app** (sobram os de recuperação, que são só hash, e o `desativar-mfa`) |

**Senhas e chaves no Pedir com IA.** A mensagem é limpa no navegador, antes do envio (`src/lib/segredos.js`), e de novo no servidor
(`server/segredos.js`, cópia conferida por teste): o valor vira `[SEGREDO]`, que é o que vai para a IA, para o banco e para o pedido
original do chamado. Sai o que está ao lado de um rótulo (senha, psk, chave da vpn, pre-shared key, `set psksecret`…), antes ou depois
dele, e, sem rótulo, trechos de 12 ou mais caracteres com letra, número e símbolo que não sejam endereço, proposta de criptografia nem
nome do inventário. ⚠ **Não pega tudo**: uma chave curta e sem rótulo ("usa Abc123") passa, e um trecho que pareça chave sai mesmo sem
ser. Por isso a tela pede para não escrever senhas, e a chave da VPN continua sem campo nenhum no pedido.

### Fica legível (de propósito)

Nomes de localidade e toda coluna `localidade`, `interfaces.nome`, `tasks.nome` (a busca da lista usa), `empresa_origem`/`empresa_destino`,
`empresas.nome`, `usuarios.nome` e `autor_nome` (012: aparecem na conversa e nos e-mails), `usuarios.perfil`, `status`, `type`, `nat`, `acao`, `script_formato`, `objetos.tipo`/`origem`/`tarefa_id`/`categoria`/`espaco`,
`interfaces.tipo`/`origem`/`tarefa_id` (024), `localidades.importado_em`, `localidades.ngfw_modo` (017), `localidades.central_nat` (023), `tasks.criada_com_ia`, `empresas.ia_*`, `ia_apelidos.tipo` e os números de uso de `ia_conversas` (025), `tarefa_mensagens.evento`/`dependencia_tarefa_id` (017), `tarefa_dependencias`, datas, ids e uuids (a 016 revela quantos serviços e usuários cada localidade tem, não quais; a 017, quantos perfis de cada categoria; a 023, quantos VIPs e IP pools).
A busca de tarefas (`nome`, `localidade`, `empresa_origem`) continua no banco porque não toca campo cifrado.

O mapa é **um só**: `CAMPOS` em `server/campos-cifrados.js`. Servidor, script e testes usam esse mapa. **Nenhuma escrita numa coluna de
`CAMPOS` sem `cifrarLinha`** (ou `paraGravar`, que confere as impressões e cifra).

## Formato

- AES-256-GCM (`node:crypto`), IV aleatório de 12 bytes por valor, tag de 16 bytes.
- Valor gravado: `enc:<kid>:<iv>:<tag>:<dados>` (base64url; `kid` = `v1`, `v2`…). Cabe nas colunas `text` atuais.
- **AAD** = `isendit:<tabela>.<coluna>`: um valor copiado para outra coluna não decifra.
- `null`, `undefined` e `''` não são cifrados (revela só que o campo está vazio, o que o `type` já diz).
- Valor sem o prefixo (legado em texto puro) é lido como está: leitura compatível durante a transição.
- Falha ao decifrar (tag inválida, `kid` desconhecido, formato quebrado) **nunca** devolve lixo nem o texto cifrado: `CriptoError` →
  500 `interno` com `requestId`, e o log `[cripto] falha ao decifrar <tabela>.<coluna> id=<id> kid=<kid>` (sem valor).

## Índices cegos

Com o valor cifrado (IV aleatório) não dá para procurar por igualdade. Os índices cegos são HMAC-SHA256 (hex) com uma chave **separada**
da de cifra (`CRIPTO_INDICE_CHAVE`, sem `kid`):

- `empresas.email_hash` = HMAC(`email:` + e-mail normalizado). Normalização: `String(v).normalize('NFC').trim().toLowerCase()`. Por isso o
  **login não diferencia mais maiúsculas** nem espaços nas pontas. Único (parcial) depois do pós-backfill.
- `objetos.nome_hash` = HMAC(`objeto:` + uuid da Administradora + `:` + nome **exato**). Sem minúsculas (o FortiOS diferencia) e sem a
  localidade (que fica na coluna própria do índice único), para o renomear de localidade não estragar os hashes.
- **Por espaço de nomes (016)**: `indiceObjetoNoEspaco(cripto, empresa, categoria, nome)` (`server/campos-cifrados.js`). No espaço
  `endereco` (address e addrgrp, o padrão e o de todas as linhas anteriores à 016) é exatamente o hash acima: nada muda nos hashes
  existentes. Nos outros, o nome ganha o prefixo do espaço: HMAC(`objeto:` + uuid + `:` + `servico:DNS`), `usuario:joao`,
  `grupo_usuario:VPN`. Espaços: `endereco` (endereco + grupo_endereco), `servico` (servico + grupo_servico), `usuario`, `grupo_usuario`
  e, desde a 017, cada categoria de perfil (`perfil_av:default`, `grupo_perfis:PG`…) (`server/fortios/inventario.js`). Desde a 023, `vip` e `grupo_vip` usam o espaço `endereco` (o mesmo hash, sem prefixo) e `ippool` tem o dele (`ippool:POOL`). O índice único passa a ser `(empresa, localidade, espaco, nome_hash)` (`espaco` é coluna gerada da
  `categoria`), então um address e um service com o mesmo nome convivem. `cifrarLinha('objetos', …)` calcula o hash do espaço da
  `categoria` da linha (sem `categoria` = `endereco`); `backfill`, `verificar` e `reindexar` leem a `categoria`.
- `ia_apelidos.termo_hash` (025) = `indiceApelido` (`server/campos-cifrados.js`): Administradora + `apelido:<tipo>:<termo normalizado>`
  (`normalizarTermo`: sem acento, caixa, espaço, `_` e `-`). Mudar a normalização exige reindexar. A tabela não tem a empresa: o script a
  lê da localidade.

O HMAC revela igualdade (dois objetos com o mesmo nome na mesma Administradora têm o mesmo hash), nunca o valor.

## Variáveis

| Variável | Conteúdo |
|---|---|
| `CRIPTO_CHAVES` | `v1:<base64>,v2:<base64>`. Cada chave = 32 bytes aleatórios em base64. Todas servem para ler |
| `CRIPTO_CHAVE_ATIVA` | o `kid` usado para cifrar (ex. `v1`); tem que existir em `CRIPTO_CHAVES` |
| `CRIPTO_INDICE_CHAVE` | 32 bytes em base64 para os HMAC |
| `CRIPTO_INDICE_CHAVE_ANTERIOR` | opcional, só durante a troca da chave de índice (o login procura pela nova e pela anterior) |

Validação no carregamento (`server/cripto-chaves.js`): base64 com exatamente 32 bytes, `kid` válido e sem repetição, ativa presente na
lista. Erro = o **nome** da variável (e o motivo) em `variaveisFaltando`, nunca o valor, e toda a API responde 500 `configuracao`.

**O banco é um só para Production, Preview e Development** (o `vercel dev` grava em produção): os três ambientes e o `.env.local`
precisam das **mesmas** chaves.

## Impressão digital das chaves

Tabela `cripto_chaves (kid, impressao, criada_em)`; `impressao` = HMAC(chave, `isendit:impressao`) em hex (não revela a chave). A chave de
índice tem a linha `kid = 'indice'`. RLS ligado, sem policies.

- `npm run cripto -- registrar-chaves --aplicar` grava a da chave ativa e a do índice; uma impressão existente diferente aborta (nunca
  sobrescreve), menos a do índice com `--trocar-indice`.
- O servidor confere, uma vez por instância, antes da **primeira escrita** cifrada: impressão da ativa e do índice batem com a tabela?
  Se não batem ou não existem: 500 `configuracao` e o log `[cripto] chave ativa v1 não confere com o banco`, e nada é gravado. Assim uma
  chave errada num ambiente não grava dados que o resto não lê. Leituras não dependem disso (a tag do GCM já recusa chave errada).

## Rotação

**Chave de cifra** (rotina, ex. anual, ou suspeita de vazamento):

1. Gere `v2` e faça o backup (passo 1 do backup).
2. Vercel (3 ambientes): `CRIPTO_CHAVES=v1:...,v2:...`, **ativa ainda `v1`**; redeploy (todas as instâncias passam a ler v2).
3. `npm run cripto -- registrar-chaves --aplicar` com a ativa `v2` no `.env.local`.
4. Vercel: `CRIPTO_CHAVE_ATIVA=v2`; redeploy.
5. `npm run cripto -- rotacionar --aplicar` e `verificar` (0 valores em v1).
6. Só então tire `v1` da Vercel. **No backup, `v1` fica** (backups antigos do banco).

Em vazamento: faça os passos no mesmo dia, troque também a `SUPABASE_SERVICE_ROLE_KEY` (ou a secret key nova) e o `JWT_SECRET`, e lembre
que os dados de um backup antigo continuam legíveis para quem tem esse backup e a `v1`.

**Chave de índice:** gere a nova; Vercel: `CRIPTO_INDICE_CHAVE=<nova>` e `CRIPTO_INDICE_CHAVE_ANTERIOR=<antiga>`; redeploy;
`registrar-chaves --aplicar --trocar-indice` (atualiza a linha `indice`); `reindexar --aplicar`; `verificar`; remova a `ANTERIOR`; redeploy.

## Script (`npm run cripto -- <comando>`)

`scripts/cripto.mjs`, com a service role e as chaves do `.env.local`. Sem `--aplicar`, todo comando que escreve só mostra o que faria.
Com `--aplicar`, mostra o `kid` ativo e o host do Supabase e pede **SIM**. Nunca imprime valores, chaves nem hashes: só tabelas, colunas,
ids e contagens.

| Comando | Faz |
|---|---|
| `registrar-chaves [--aplicar] [--trocar-indice]` | grava a impressão da chave ativa e do índice em `cripto_chaves` |
| `verificar` | por tabela/coluna: total, vazios, texto puro, cifrados por `kid`, falhas ao decifrar (decifra tudo), hashes faltando ou diferentes, impressões. Sai com código 1 se houver falha de decifração ou impressão que não confere |
| `backfill [--aplicar] [--lote 200]` | confere as impressões e cifra o legado: texto puro → `enc`, hashes faltando, `mascara` → `mascara_cifrada`. Guarda otimista em cada update (se a linha mudou no meio, pula e conta: rode de novo). **Idempotente** |
| `rotacionar [--aplicar]` | re-cifra com a chave ativa todo valor de outro `kid` |
| `reindexar [--aplicar]` | recalcula `email_hash`, `nome_hash` e, desde a 025, `ia_apelidos.termo_hash` com a `CRIPTO_INDICE_CHAVE` atual |
| `criar-administradora --nome "X" --email y --nome-usuario "Ana" [--aplicar]` | cria uma Administradora (Pai) com o e-mail cifrado + hash **e o usuário proprietário** dela (012: admin, `dono`, `id = uuid` da empresa, a mesma senha); pede a senha no terminal (oculta, duas vezes, 8 a 200 com ao menos um caractere especial). Recusa e-mail usado por empresa ou usuário. **Depois do pós-backfill, é o único jeito**: um INSERT manual com e-mail em texto é recusado pelo CHECK |
| `migrar-usuarios [--aplicar] [--lote 200]` | (012) cria o usuário **proprietário** de cada empresa sem usuário com `id = empresas.uuid`: decifra `empresas.email` (AAD de empresas), cifra para `usuarios.email` (AAD de usuarios), o mesmo `email_hash` e a mesma senha. Em lotes, `on conflict (id) do nothing` (**idempotente**, nunca altera um usuário existente). Empresa sem e-mail, sem hash (rode o `backfill` antes) ou sem senha é pulada e listada (uuid, nome e motivo). Sai com código 1 se, aplicado, sobrar empresa sem proprietário. Roteiro: `docs/deploy-usuarios.md` |
| `desativar-mfa --email x@y.com [--aplicar]` | (022) desliga a verificação em duas etapas de quem perdeu o celular e os códigos: o caminho do **proprietário de uma Administradora** (os outros, um Admin desliga pela tela). **Confirme antes que é a pessoa.** Apaga segredo e códigos, derruba as sessões e registra `mfa_desativada_admin`. Não envia e-mail. Nunca lê nem imprime o segredo |
| `dependencias [--aplicar] [--lote 200]` | (T1 fase 2, 018) grava em `tarefa_dependencias` as dependências dos chamados de antes do deploy: regra e grupos abertos que usam objeto de chamado não concluído (mesma regra do servidor). Decifra só os nomes necessários; imprime só números de chamado e contagens. **Idempotente** (23505 ignorado). Roteiro: `docs/deploy-t1.md` |
| `decifrar-tudo --aplicar` | reversão (não mexe em `usuarios`, que nasce cifrada; a reversão da 012 apaga a tabela): decifra tudo de volta para texto puro (e a máscara para `tasks.mascara`). **Só** com o código novo fora do ar e os CHECKs do pós-backfill removidos (bloco "Reversão" de `supabase/sql/pos-backfill-cripto.sql`) e também `tarefa_mensagens_texto_cifrado_check` (`alter table public.tarefa_mensagens drop constraint tarefa_mensagens_texto_cifrado_check;`) e, com a 016, `interfaces_membros_cifrado_check`, `localidades_regras_nomes_cifrado_check` e `tasks_protocolo_cifrado_check` e, com a 017, `tasks_perfis_cifrado_check` |

## Para quem mexe no código

- Escrita numa coluna de `CAMPOS`: sempre `paraGravar(supabase, tabela, linha)` (confere as impressões e cifra) ou `cifrarLinha`.
- Leitura: `decifrarLinha`/`decifrarLinhas` antes de usar ou devolver. Todo `select` de `empresas` com `email` passa por eles.
- Busca por e-mail: `empresasPorEmail` (`server/empresas-por-email.js`: hash e, nas linhas legadas sem hash, o texto puro).
- Duplicidade de objeto: `nome_hash = indiceObjeto(pai, nome)` (espaço `endereco`; nos outros, `indiceObjetoNoEspaco`) ou (legado)
  `nome = x and nome_hash is null`.
- A chave pré-compartilhada das VPNs (T2) não é cifrada porque não é guardada: não chega ao servidor. `tasks.script` tem a linha
  pendente, e a chave entra só no texto copiado, no navegador (`src/lib/psk.js`).
- Nunca logar valor decifrado, chave, IV nem hash. `mascararEmail` recebe o e-mail decifrado.
- Coluna nova sensível: entra em `CAMPOS`, no CHECK do `pos-backfill-cripto.sql` (ou numa migration nova) e o `backfill` cuida do legado.
