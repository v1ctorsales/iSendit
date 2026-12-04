# Deploy: criptografia de campos

Migration `supabase/migrations/010_cripto_campos.sql`, o script `scripts/cripto.mjs`, o código da branch `feat/cripto-campos` e, por último,
`supabase/sql/pos-backfill-cripto.sql`. O que é cifrado, backup e rotação: `docs/cripto.md`.

> ⚠️ **Sem o backup das chaves (passo 1) não siga.** Chave perdida = dados cifrados perdidos para sempre.

## Ordem

0. **Antes de tudo (prioridade):** RLS (`supabase/sql/pos-deploy-rls.sql`, que agora inclui `cripto_chaves`) e a troca das chaves legadas
   do Supabase (anon/service_role → `sb_publishable_`/`sb_secret_`), se ainda não feitos: uma chave legada já foi colada num chat.
   008 e 009 aplicadas e `c4cde8c` no ar.
1. **Gerar as chaves** (no seu PC) e guardar nos **dois** backups (`docs/cripto.md`, "Backup") e no `.env.local`:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # CRIPTO_CHAVES=v1:<esta>
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # CRIPTO_INDICE_CHAVE=<esta>
   ```
   `.env.local`: `CRIPTO_CHAVES=v1:<chave 1>`, `CRIPTO_CHAVE_ATIVA=v1`, `CRIPTO_INDICE_CHAVE=<chave 2>`, `CRIPTO_INDICE_CHAVE_ANTERIOR=` (vazia).
2. **Vercel:** as 4 variáveis (a `ANTERIOR` vazia ou ausente) em **Production, Preview e Development**, com os mesmos valores. O código no
   ar (main) ignora variáveis que não conhece.
3. **Migration 010** no SQL Editor: a PRÉVIA sozinha (contagem por coluna, tudo em texto puro; e-mails repetidos, que você resolve antes
   do passo 8), depois o arquivo inteiro e a conferência do fim (3 colunas text nullable, 2 índices + a PK de `cripto_chaves`, RLS ligado
   com 0 linhas, as 2 funções com `security_definer = false`, `anon_executa = false`, `service_role_executa = true`).
   Nada muda para o código no ar.
4. **Registrar e conferir as chaves:**
   ```powershell
   npm run cripto -- registrar-chaves            # prévia: v1 e indice "inserir"
   npm run cripto -- registrar-chaves --aplicar  # digite SIM
   npm run cripto -- verificar                   # impressões "confere", tudo em texto puro, 0 falhas
   ```
5. **Deploy** do código. Teste rápido em produção:
   - login (também com o e-mail em MAIÚSCULAS);
   - abrir uma tarefa antiga (Pai), criar regra e objeto (Filha), abrir no detalhe e copiar o script (Pai);
   - importar um config numa localidade de teste;
   - cadastrar um cliente de teste (o convite chega) e excluí-lo.
6. **Backfill:**
   ```powershell
   npm run cripto -- backfill            # prévia: quantos valores por coluna
   npm run cripto -- backfill --aplicar  # digite SIM
   npm run cripto -- verificar           # 0 texto puro, 0 hashes faltando, 0 falhas, mascara em texto 0
   npm run cripto -- backfill            # de novo: "nada a fazer" em todas as tabelas
   ```
   Se o resumo mostrar linhas "puladas" (mudaram no meio), rode o `backfill --aplicar` de novo.
7. **Teste de restauração** com as chaves copiadas do backup (não da Vercel) num `.env.local` limpo: `npm run cripto -- verificar` = OK.
8. **Pós-backfill** (`supabase/sql/pos-backfill-cripto.sql`): a PRÉVIA sozinha (tudo 0), depois o arquivo inteiro e a conferência
   (constraints com `convalidated = true`, `empresas_email_hash_key` presente, índices e funções antigos ausentes). A partir daqui,
   Administradora nova só por `npm run cripto -- criar-administradora --nome "X" --email y --aplicar`.

## Ordem trocada

- **Deploy antes da 010:** toda escrita cifrada falha (coluna, tabela ou função inexistente) e o login quebra (`email_hash` não existe).
  Rode a 010 na hora; não precisa de novo deploy.
- **Deploy sem o `registrar-chaves`:** leituras e login funcionam; criar tarefa, objeto, cliente, trocar e-mail e importar dão 500
  `configuracao` (log `[cripto] chave ativa v1 não confere com o banco`). Rode o passo 4; vale na hora, sem redeploy.
- **Pós-backfill antes do backfill:** os `VALIDATE` falham e nada daquele passo muda. Rode o backfill e repita.
- **Backfill antes do deploy:** o código antigo no ar leria lixo cifrado (scripts, e-mails, login). **Não faça.**
- **Chave diferente num ambiente** (ex. Preview com outra `v1`): o servidor recusa escrever (impressão), sem estragar dados. Corrija a
  variável e faça redeploy.

## Reversão

- **Antes do backfill:** reverta o deploy. O que o código novo gravou cifrado fica ilegível para o código antigo; `npm run cripto --
  verificar` mostra quantos por coluna. Se quiser esses dados legíveis no código antigo, rode `npm run cripto -- decifrar-tudo --aplicar`
  depois de reverter.
- **Depois do backfill (e antes do pós-backfill):** tire o código novo do ar (reverta o deploy) e rode
  `npm run cripto -- decifrar-tudo --aplicar` (inverso do backfill: decifra tudo, máscara de volta em `tasks.mascara`).
- **Depois do pós-backfill:** primeiro o bloco "Reversão" de `pos-backfill-cripto.sql` (tira os CHECKs, recria os índices de e-mail, e as
  funções antigas rodando de novo os blocos delas da 004 e da 009), depois o `decifrar-tudo --aplicar` e, por último, o unique antigo de
  objetos. A reversão da 010 em si (bloco comentado no fim dela) só sem nenhum dado cifrado.
- Em qualquer reversão: **as chaves continuam no backup** (backups do banco feitos nesse período estão cifrados com elas).
