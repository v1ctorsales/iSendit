-- =====================================================================================
-- RLS em todas as tabelas de public, SEM policies (fecha o S9).
--
-- APLICAR SÓ DEPOIS QUE A API NOVA (backend fase 1) ESTIVER EM PRODUÇÃO.
-- O código antigo usa a anon key e pararia de funcionar na hora: login, tarefas, tudo.
--
-- Por quê: com RLS ligado e nenhuma policy, a anon key (que é pública por natureza) não lê nem
-- escreve nada pela API REST do Supabase, inclusive `empresas.senha`. O servidor usa a
-- service role, que ignora o RLS, então o app continua funcionando.
--
-- Como aplicar: Supabase > SQL Editor > colar e rodar. Depois, conferir com a consulta do fim.
-- =====================================================================================

alter table public.empresas    enable row level security;
alter table public.tasks       enable row level security;
alter table public.localidades enable row level security;
alter table public.interfaces  enable row level security;
alter table public.objetos     enable row level security;
-- cripto_chaves (migration 010) já nasce com RLS ligado; repetido aqui para a lista ficar completa.
alter table public.cripto_chaves enable row level security;
-- tarefa_mensagens e tarefas_numeracao (migration 011) também já nascem com RLS ligado; repetidas pelo mesmo motivo.
alter table public.tarefa_mensagens  enable row level security;
alter table public.tarefas_numeracao enable row level security;

-- Conferência: todas devem aparecer com rls_ligado = true.
select c.relname as tabela, c.relrowsecurity as rls_ligado
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r'
 order by 1;

-- Teste rápido (no terminal, com a ANON key): deve voltar [] e não as empresas.
--   curl "$SUPABASE_URL/rest/v1/empresas?select=email" -H "apikey: $ANON_KEY" -H "Authorization: Bearer $ANON_KEY"

-- -------------------------------------------------------------------------------------
-- REVERSÃO (só se precisar voltar para o código antigo, que usa a anon key):
--
-- alter table public.empresas    disable row level security;
-- alter table public.tasks       disable row level security;
-- alter table public.localidades disable row level security;
-- alter table public.interfaces  disable row level security;
-- alter table public.objetos     disable row level security;
-- -------------------------------------------------------------------------------------
