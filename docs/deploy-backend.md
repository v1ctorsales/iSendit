# Deploy da refatoração do backend (fases 1 a 3)

Checklist do Victor, **nesta ordem**. O banco é o de produção, e o código antigo continua no ar até o passo 3.
Até o passo 5, tudo pode voltar atrás com um redeploy do commit anterior na Vercel.

## 1. Variáveis de ambiente na Vercel

Vercel > projeto > Settings > Environment Variables, em **Production** e **Preview**:

| Variável | Valor | Observação |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase > Project Settings > API Keys > `service_role` (ou a secret key `sb_secret_...`) | **Nova.** Sem ela, toda chamada à API responde 500 "Servidor sem configuração". Nunca com prefixo `VITE_`. |
| `JWT_SECRET` | o mesmo de hoje | Já existe. |
| `RESEND_API_KEY` | resend.com > API Keys (`re_...`) | **Nova.** E-mail pelo Resend (API HTTP via `fetch`). Opcional: sem ela o e-mail fica desligado (log `[env] E-mail desligado`), mas o login e o resto funcionam. |
| `EMAIL_FROM` | `iSendIt <nao-responda@isendit.com.br>` | **Nova.** Remetente com nome; o endereço tem que ser do domínio verificado no Resend. Opcional como a anterior. |
| `EMAIL_REPLY_TO` | ex.: o e-mail de suporte | **Nova, opcional.** Para onde vão as respostas. |
| `NEXT_PUBLIC_SUPABASE_URL` | a URL do projeto | Já existe (ou `SUPABASE_URL`). |
| `NEXT_PUBLIC_BASE_URL` | `https://<domínio de produção>` | Já existe. Vai no link de redefinição de senha. |

Não apague a `NEXT_PUBLIC_SUPABASE_ANON_KEY` ainda: o código antigo usa ela até o deploy. Ela sai no passo 7.

Conferir: `npx vercel env ls` lista as variáveis com os ambientes.

## 2. Migrations aplicadas

Já rodadas no SQL Editor em 02/12/2026 (confirmado). Nada a fazer, só conferir que nenhuma foi revertida:

| # | Arquivo | Conferência rápida |
|---|---|---|
| 001 | `supabase/migrations/001_indices.sql` | `select indexname from pg_indexes where indexname like 'tasks_%_created_idx';` → 2 linhas |
| 002 | `supabase/migrations/002_integridade.sql` | `select conname from pg_constraint where conname = 'localidades_empresa_nome_key';` → 1 linha |
| 003 | `supabase/migrations/003_colunas.sql` | `select column_name from information_schema.columns where table_name = 'tasks' and column_name = 'script_formato';` → 1 linha |
| 004 | `supabase/migrations/004_funcoes.sql` | `select proname from pg_proc where proname in ('renomear_localidade','excluir_localidade','importar_config','contar_tarefas');` → 4 linhas |

## 3. Commit e deploy

1. Antes: `npm run lint`, `npm test` e `npm run build` passando.
2. Commit único na branch `refactor/backend` (sugestão: `refactor: backend seguro por empresa, API por recurso, dados íntegros e TanStack Query no front`), push e PR para a `main`.
3. Abra o **deploy de preview** do PR e faça o passo 4 nele primeiro (o preview usa o mesmo banco: cuidado com o que criar).
4. Merge na `main` → deploy de produção.

O que os usuários veem no deploy:
- Todo mundo precisa entrar de novo: o token antigo (sem `purpose`) é recusado com 401 e o app mostra "Sua sessão expirou".
- Uma aba aberta com o front antigo chama rotas que não existem mais (404) até recarregar a página.

## 4. Teste rápido em produção (antes do RLS)

Em `https://<domínio>`, com uma conta Pai e uma Filha:
1. Login das duas. Sair e entrar de novo.
2. Filha: enviar uma regra e um objeto FQDN (nomes de teste). A resposta é imediata e o e-mail chega para a Pai.
3. Pai: a tarefa aparece em Tarefas (sozinha em até 1 minuto ou com "Atualizar"); abrir, copiar o script, mudar o status.
4. Pai: Configurações > Localidades (criar, renomear e excluir uma de teste), Interfaces, Importar (um config pequeno), Informações.
5. Vercel > projeto > Logs: nenhum `[api] ... falhou` nem `[env] Variáveis de ambiente faltando`.

Se algo quebrar aqui: Vercel > Deployments > o deploy anterior > **Promote to Production** (volta o código antigo; o banco serve para os dois).

## 5. Só então: ligar o RLS

Supabase > SQL Editor > colar e rodar `supabase/sql/pos-deploy-rls.sql`. A consulta do fim do arquivo deve mostrar
`rls_ligado = true` nas 5 tabelas.

Depois disto, **o código antigo para de funcionar** (ele usa a anon key, que com RLS e sem policies não lê nem grava nada).
Voltar para o deploy anterior exige reverter o RLS antes (abaixo).

## 6. Testar de novo

1. Repita o passo 4 inteiro.
2. Confira que a anon key não lê mais nada (no terminal; deve voltar `[]`):
   ```bash
   curl "$SUPABASE_URL/rest/v1/empresas?select=email" -H "apikey: $ANON_KEY" -H "Authorization: Bearer $ANON_KEY"
   ```

## 7. Limpeza (depois de alguns dias estável)

- Apague `NEXT_PUBLIC_SUPABASE_ANON_KEY` da Vercel (o código novo não usa).
- Opcional: rotacione a anon key no Supabase, já que ela esteve exposta com o RLS desligado (S9).

## Reverter o RLS

Só se precisar voltar para o código antigo (que usa a anon key). No SQL Editor:

```sql
alter table public.empresas    disable row level security;
alter table public.tasks       disable row level security;
alter table public.localidades disable row level security;
alter table public.interfaces  disable row level security;
alter table public.objetos     disable row level security;
```

Depois, promova o deploy antigo na Vercel. Com o RLS desligado, a anon key volta a ler tudo (inclusive `empresas.senha`):
ligue de novo assim que o código novo voltar ao ar.

As migrations 001 a 004 não precisam ser revertidas: são compatíveis com o código antigo (índices, colunas com default,
constraints `NOT VALID` e funções que ele não chama).
