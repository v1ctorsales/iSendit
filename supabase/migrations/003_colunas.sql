-- 003: colunas novas. Compatível com o código antigo (que não conhece as colunas):
--   - tasks.script_formato: default 'html', exatamente o que o código antigo grava.
--   - objetos.origem: default 'import'. Objetos que o código antigo cria por tarefa também
--     ficam 'import' (como hoje: o próximo import os substitui).
--   - objetos.tarefa_id: nullable; on delete set null não afeta o código antigo.

alter table public.tasks
  add column if not exists script_formato text not null default 'html';

alter table public.tasks
  add constraint tasks_script_formato_check check (script_formato in ('html', 'texto'));

alter table public.objetos
  add column if not exists origem text not null default 'import';

alter table public.objetos
  add constraint objetos_origem_check check (origem in ('import', 'tarefa'));

-- Mesmo tipo de tasks.id (bigint).
alter table public.objetos
  add column if not exists tarefa_id bigint
  references public.tasks (id) on delete set null;

create index if not exists objetos_tarefa_id_idx on public.objetos (tarefa_id) where tarefa_id is not null;

-- Conferência
select table_name, column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public'
   and (table_name, column_name) in (('tasks', 'script_formato'), ('objetos', 'origem'), ('objetos', 'tarefa_id'));
