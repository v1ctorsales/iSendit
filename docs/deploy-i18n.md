# Deploy do inglês (i18n fases 1 e 2)

Checklist do Victor, **nesta ordem**. O banco é o de produção.

## 1. Migration `005_idioma.sql` (antes do deploy)

No SQL Editor do Supabase, rode `supabase/migrations/005_idioma.sql` inteiro. Ela só acrescenta:
- a coluna `empresas.idioma` (`text`, nullable, sem default: todas as empresas ficam em **Automático**);
- o `CHECK` `empresas_idioma_check` (`idioma is null or idioma in ('pt-BR','en')`).

É compatível com o código no ar (o código antigo não lê a coluna). Conferência (está no fim do arquivo):

```sql
select column_name, data_type, is_nullable from information_schema.columns
 where table_schema = 'public' and table_name = 'empresas' and column_name = 'idioma';   -- 1 linha, text, YES
select conname from pg_constraint where conname = 'empresas_idioma_check';               -- 1 linha
select idioma, count(*) from public.empresas group by idioma;                            -- só null
```

**Por que antes:** o código novo lê `empresas.idioma` no `login`, no `me` e nos e-mails. Sem a coluna, o login
responde 500 ("Erro interno"). O rollback, se for preciso, está comentado no fim da migration (só depois de voltar
o código para o commit anterior).

## 2. Deploy

1. `npm run lint`, `npm test` e `npm run build` passando.
2. Commit na branch `feat/i18n`, push e PR para a `main` (o merge faz o deploy de produção na Vercel).
   Nenhuma variável de ambiente nova. `/api` continua com 5 funções.

## 3. Testar em produção

1. Entre como **Pai**. Configurações > Preferências > Idioma: **English**. A tela muda na hora, sem recarregar,
   e o toast "Language saved." aparece em inglês. Recarregue: continua em inglês.
2. Em inglês, force um erro de validação (Configurações > Sites: adicione um nome vazio ou repetido) e um erro do
   servidor (Tasks: troque o status de uma tarefa e, em outra aba, apague a sessão): as mensagens saem em inglês.
3. Entre como **Filha** (em pt-BR) em outro navegador e envie uma regra. A tela da Filha continua em português;
   o e-mail que chega para a Pai está em inglês ("[ISENDIT] New firewall rule request").
4. Pai: volte a Preferências > **Automático**. O idioma volta ao do navegador/região.
5. Tema: Preferências > Tema (Claro/Escuro/Sistema). Só muda neste navegador.
6. Esqueci minha senha com o e-mail da Pai em inglês: o e-mail de recuperação chega em inglês.

Volta atrás: redeploy do commit anterior na Vercel (a coluna pode ficar; o código antigo a ignora).
