# Deploy: clientes da administradora com convite por e-mail

Migration `supabase/migrations/009_clientes_convite.sql` + o código da branch `feat/localidades-por-filha`.
A 009 vem **depois da 008** (`docs/deploy-localidades-filhas.md`) e as duas rodam **antes do deploy**.

Ordem: **008 (prévia → migration → conferência) → 009 (prévia → migration → conferência) → deploy → teste com um e-mail real.**

1. **008.** Passos 1 a 3 de `docs/deploy-localidades-filhas.md`.
2. **Prévia da 009 (só leitura).** Descomente e rode as duas consultas do bloco "PRÉVIA":
   - e-mails repetidos (sem diferenciar maiúsculas e espaços): não bloqueiam a migration, mas essas contas já não entram pelo
     login hoje e o cadastro de cliente vai recusar esses e-mails (409). Corrija à mão se quiser;
   - FKs que apontam para `empresas`, com a regra de `ON DELETE`: o esperado é só `localidades.filha_uuid` (`n`, set null) e
     `localidades_filhas.filha_uuid` (`c`, até a limpeza da 008). **Se aparecer outra FK com `a` ou `r`, pare**: excluir um
     cliente falharia (500) por causa dela.
3. **Migration.** Rode o arquivo 009 inteiro (colunas com default, um índice, duas funções, `notify pgrst`).
4. **Conferência.** As consultas do fim da 009: `convite_pendente` boolean NOT NULL default false e `convite_enviado_em`
   timestamptz nullable; índices `empresas_email_lower_idx` e `empresas_pai_idx`; `criar_cliente` e `excluir_cliente` com
   `security_definer = false`, `anon_executa = false`, `service_role_executa = true`; e **0 contas pendentes**.
5. **Deploy** do código. Confira na Vercel que `NEXT_PUBLIC_BASE_URL` é o domínio de produção (o link do convite usa essa
   variável) e que `RESEND_API_KEY`/`EMAIL_FROM` estão no ambiente Production.
6. **Teste com um e-mail real** (roteiro de teste manual no relatório da entrega): cadastrar um cliente, receber o convite, criar a
   senha, entrar, e excluir o cliente de teste.

## Ordem trocada

- **Deploy antes da 009: login quebrado para todos.** O login novo lê `convite_pendente`; sem a coluna, a consulta falha e todo
  login responde 500. Correção: rodar a 009 na hora (não precisa de novo deploy).
- **009 sem deploy:** não muda nada no app no ar (main). As colunas têm default, os inserts antigos não as citam e as contas
  existentes ficam `convite_pendente = false`; o código antigo não chama as funções.
- **009 antes da 008:** a migration roda, mas `excluir_cliente` cita `localidades.filha_uuid`. Como as funções plpgsql só
  resolvem as colunas na execução, o erro só apareceria ao excluir um cliente. Rode a 008 antes do deploy de qualquer jeito.

## Reversão

Com o código novo no ar, reverta o deploy **antes** de desfazer a migration. Depois, se quiser, o bloco "Reversão" comentado no
fim da 009. Atenção: contas criadas por convite e ainda pendentes continuam no banco com uma senha aleatória (ninguém entra
nelas); apague-as à mão ou deixe que a Administradora as recrie depois.
