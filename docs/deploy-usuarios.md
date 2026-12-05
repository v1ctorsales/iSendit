# Deploy: vários usuários por empresa (fase 1) e cadastro com teste do Pro (fase 2)

As duas fases vão **num deploy só**, da branch `feat/usuarios`. Fase 1: migration `supabase/migrations/012_usuarios.sql` e o
script `npm run cripto -- migrar-usuarios`. Fase 2: migration `supabase/migrations/013_cadastro_teste.sql` (cadastro de
Administradora em `/cadastro`, teste de 14 dias do Pro, conta desativada no fim) e os comandos `liberar-conta`,
`listar-contas` e `limpar-cadastros`. **Nenhuma variável de ambiente nova** (as `CRIPTO_*` de sempre, iguais nos 3 ambientes). O que mudou:
`docs/api.md` (sessão por usuário, `perfis`, ações de usuários), `docs/fluxos.md` (fluxos 15 a 17), `docs/frontend.md`,
`docs/schema-atual.md`, `docs/cripto.md` e `docs/i18n.md`; na fase 2 também `docs/fluxos.md` (fluxos 18 e 19) e `docs/dados.md`.
As contas que já existem **não ganham limite** (`acesso_ate` null).

Status pelo Admin do cliente (migration 014): roteiro próprio em `docs/deploy-cliente-status.md` (se subir junto com
estas fases, rode a 014 logo depois da 013).

**Depois do deploy, todo mundo entra de novo**: o token novo leva o usuário (`usr`), e os tokens antigos dão 401.

## Ordem

1. **Prévia da 012** (o bloco PRÉVIA do topo do arquivo, sozinho, descomentado):
   - empresas com e-mail e **sem** `email_hash`: rode `npm run cripto -- backfill --aplicar` antes (esperado: 0 linhas);
   - `email_hash` **repetido** entre empresas: **pare** e resolva à mão (quebraria o unique de `usuarios.email_hash`);
   - as contagens (para conferir o resumo do script no passo 3) e as FKs que apontam para `empresas`.
2. **A 012 inteira** (`begin` … `commit`) e a **conferência** do fim: tabela `usuarios` com RLS ligado, os índices
   `usuarios_email_hash_key` e `usuarios_um_dono_key`, as colunas `autor_usuario`/`autor_nome` em `tasks` e `tarefa_mensagens`
   e as 6 funções novas com `security_definer = false`, `anon_executa = false`, `service_role_executa = true`.
   O código no ar continua funcionando (só aditiva: ele não cita nada disto e segue entrando por `empresas`).
3. **`npm run cripto -- migrar-usuarios`** (só o plano: quantas empresas, quantas a migrar, as puladas com o motivo e quantas
   ficariam sem proprietário) e depois **`npm run cripto -- migrar-usuarios --aplicar`**. Cria um usuário **proprietário**
   (admin, `dono`) por empresa, com `usuarios.id = empresas.uuid`, o mesmo e-mail (recifrado com o AAD de `usuarios`), o mesmo
   `email_hash`, a mesma senha, o convite pendente e o idioma. Idempotente (`on conflict (id) do nothing`). Termina com
   código 1 se sobrar empresa sem proprietário (as puladas: sem e-mail, sem hash ou sem senha).
4. **Prévia da 013** (o bloco PRÉVIA comentado no topo do arquivo): nenhuma empresa com `plano`/`acesso_ate`/`origem` ainda
   (a 013 nunca rodou) e a contagem de clientes (`destinataria` não true), que viram `origem = 'convite'`.
5. **A 013 inteira** e a conferência do fim: as 4 colunas novas em `empresas` (todas as contas com `acesso_ate` null e `origem`
   `manual` ou `convite`), `usuarios.aviso_conta_em`, os 2 índices, o trigger `empresas_origem_cliente` e as funções
   (`sessao_usuario` recriada, `cadastrar_administradora`, `contar_cadastros`, `iniciar_teste`, `aceitar_convite`,
   `liberar_conta`) com `security_definer = false`, `anon_executa = false`, `service_role_executa = true`. O código no ar
   continua funcionando (o `sessao_usuario` só ganhou o campo `conta`, que o código da 012 ignora).
6. **Logo em seguida, o deploy.** Entre o passo 3 e o deploy, o código antigo ainda grava em `empresas`: uma troca de senha
   feita nessa janela não chega ao usuário (a pessoa usa "Esqueci a senha"), e um cliente criado nessa janela fica sem
   usuário até o passo 7. Deploy **sem** o passo 3 = ninguém entra (o login novo procura em `usuarios`); **sem** a 013 = o
   cadastro e o aceite de convite dão 500 (as funções não existem).
7. **`npm run cripto -- migrar-usuarios --aplicar` de novo**: só acrescenta o que faltar (os clientes criados na janela).
   Esperado no fim: "Empresas sem proprietário: 0".
8. **Teste manual da fase 1** (todos entram de novo):
   - entrar com uma Administradora antiga: pede o nome ("Como devemos chamar você?"); **não** aparece faixa de teste e
     Informações mostra "Plano: Ativo, sem data de término";
   - Configurações > Usuários > Adicionar usuário (Analista); aceitar o convite numa janela anônima;
   - com o Analista: não aparecem as abas Usuários e Clientes; Informações e Preferências sim; não há como excluir chamado;
   - o Analista manda uma mensagem num chamado: do lado do cliente, a bolha mostra o nome dele e a empresa;
   - remover o Analista (Usuários > ⋯ > Remover acesso): a próxima ação dele cai no login;
   - abrir um cliente > Acesso: aparece o e-mail do proprietário; adicionar um usuário para o cliente e conferir o convite;
   - Preferências > Minha conta: trocar a senha (a outra sessão aberta da mesma pessoa cai) e o nome.
9. **Teste manual da fase 2** (com um e-mail de teste seu):
   - janela anônima > site > "Testar o Pro" (landing, /precos, menu): abre `/cadastro`; `/signup` também;
   - preencher e enviar **depois de 3 s**: "Confira seu e-mail"; o botão "Não chegou? Reenviar" libera depois de 60 s e
     manda outro link (o primeiro morre);
   - o e-mail "Confirme seu e-mail para começar no iSendIt" chega; o link abre "Confirme seu e-mail e crie sua senha" com
     "Seu teste de 14 dias do Pro começa agora."; criar a senha entra nas Tarefas com o cartão "Primeiros passos" e a faixa
     "Teste do Pro: faltam 14 dias."; Informações > Plano: "Teste do Pro até <data>";
   - cadastrar de novo com o mesmo e-mail (já ativo): a tela é a mesma, e chega o e-mail "você já tem uma conta";
   - cadastrar um cliente pela conta de teste e entrar com ele: o cliente **não** vê a faixa;
   - `npm run cripto -- listar-contas --testes`: a conta aparece com os dias restantes;
   - **simular o fim do teste, só na conta de teste** (pegue o uuid no `listar-contas`):
     `update empresas set acesso_ate = now() - interval '1 minute' where uuid = '…';`
     recarregar: a Administradora vê "Seu período de teste terminou" com "Falar com a gente" e Sair, e o menu só com
     Preferências e Sair (Preferências funciona); o cliente vê "Acesso suspenso" com o nome da Administradora;
   - `npm run cripto -- liberar-conta --email <o de teste> --plano pro --ate <daqui a 30 dias>` (plano) e depois com
     `--aplicar`: recarregar volta ao normal, sem faixa, e Informações mostra "Ativo até <data>";
   - apagar a conta de teste à mão (ou deixá-la com `liberar-conta --sem-limite`).
10. **`supabase/sql/pos-deploy-usuarios.sql`**: confere que nada depende das funções antigas e que toda empresa tem exatamente
   um proprietário, e remove `criar_cliente_cifrado`, `mudar_status_tarefa` e `enviar_mensagem_tarefa` (o código novo usa
   `criar_cliente_com_usuario` e as versões `_usuario`). Depois disto, voltar ao código antigo exige recriar as três.

## Operação das contas (fase 2)

- `npm run cripto -- listar-contas [--testes] [--expiradas] [--nao-confirmadas]`: Administradoras com plano, prazo, estado e
  o e-mail mascarado.
- `npm run cripto -- liberar-conta --email x@y.com --plano pro --ate AAAA-MM-DD [--aplicar]` (o fim do dia, horário de
  Brasília) ou `--sem-limite`: depois de combinar a assinatura. Vale na próxima requisição (o estado é lido do banco).
- `npm run cripto -- limpar-cadastros [--dias 30] [--aplicar]`: apaga cadastros **nunca confirmados** com o último link há
  mais de N dias (mínimo 8: o link vale 7). Nunca toca em conta confirmada, expirada ou em cliente.

## Reversão

- Antes do passo 10: volte o deploy. O código antigo entra por `empresas.email`/`empresas.senha`, que continuam lá (as trocas de
  senha feitas no código novo não voltam: quem trocou usa "Esqueci a senha"). A tabela `usuarios` pode ficar.
- A 013 pode ficar com o código antigo (só aditiva). Desfazê-la: o bloco "Reversão" comentado no fim dela.
- Para desfazer a 012 de vez: o bloco "Reversão" comentado no fim do arquivo (apaga as funções, as colunas `autor_*` e a tabela).

## O que fica para depois (fora desta fase)

- "Não lida" e o aviso de 10 minutos continuam **por empresa** (`tasks.lida_*`, `aviso_*`), não por pessoa.
- Transferir o proprietário para outra pessoa.
- Limite de usuários por plano (`usuariosPai` em `src/config/planos.js`): não é aplicado; o único limite é 50 por empresa.
- `empresas.senha` e `empresas.email_mensagens` continuam no banco (sem uso pelo código novo; a reversão precisa deles).
- Cobrança, e-mail antes do fim do teste (cron), limites por plano, termos de uso e privacidade no cadastro, exclusão
  automática de contas expiradas e CAPTCHA (o cadastro usa honeypot, tempo mínimo e limite por IP).
