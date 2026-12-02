-- 002: integridade. Compatível com o código antigo:
--   - o código antigo nunca grava localidade duplicada pelo "renomear" (ele confere), mas o
--     "criar" antigo não confere: com o UNIQUE, uma duplicata passa a dar erro em vez de entrar.
--   - os CHECK são NOT VALID: valem para linhas novas e alteradas; o código antigo só grava
--     esses mesmos valores.
--
-- ANTES DE RODAR, confira que as duas consultas abaixo voltam VAZIAS:
--
--   select empresa, nome, count(*) from public.localidades
--    group by empresa, nome having count(*) > 1;
--
--   select id, status, type from public.tasks
--    where status not in ('aberto','em_andamento','concluido','cancelado')
--       or type   not in ('regrafw','ip','fqdn','addressGroup');
--
-- (Em 02/12/2026 as duas voltaram vazias: 7 localidades, 8 tarefas.)

alter table public.localidades
  add constraint localidades_empresa_nome_key unique (empresa, nome);

alter table public.tasks
  add constraint tasks_status_check
  check (status in ('aberto', 'em_andamento', 'concluido', 'cancelado')) not valid;

alter table public.tasks
  add constraint tasks_type_check
  check (type in ('regrafw', 'ip', 'fqdn', 'addressGroup')) not valid;

-- Conferência
select conrelid::regclass as tabela, conname, convalidated, pg_get_constraintdef(oid) as definicao
  from pg_constraint
 where conname in ('localidades_empresa_nome_key', 'tasks_status_check', 'tasks_type_check');
