-- 001: índices para as consultas reais do /server (backend fase 2).
-- Compatível com o código antigo: só cria índices. Pode rodar mais de uma vez (if not exists).
--
-- Consultas atendidas:
--   tasks.list (Pai)   where empresa_destino_uuid = ? order by created_at desc, id desc
--   tasks.list (Filha) where empresa_origem_uuid  = ? order by created_at desc, id desc
--   localidades        where empresa = ? [and nome = ?]
--   interfaces         where empresa = ? and localidade = ? [and nome = ?]
--   objetos            where empresa = ? and localidade = ? [and nome = ?]
--   login / forgot     where email = ?
--   me (filhas)        where "empresaPai_uuid" = ?
--
-- Já existiam (docs/schema-atual.md): só as PKs, empresas(uuid) unique e
-- objetos(nome, empresa, localidade) unique. Esse último começa por "nome", então não serve
-- para "todos os objetos de (empresa, localidade)".
-- localidades(empresa, nome) não está aqui: vem como UNIQUE na 002.

create index if not exists tasks_destino_created_idx
  on public.tasks (empresa_destino_uuid, created_at desc, id desc);

create index if not exists tasks_origem_created_idx
  on public.tasks (empresa_origem_uuid, created_at desc, id desc);

create index if not exists interfaces_empresa_localidade_idx
  on public.interfaces (empresa, localidade);

create index if not exists objetos_empresa_localidade_idx
  on public.objetos (empresa, localidade);

create index if not exists empresas_email_idx
  on public.empresas (email);

create index if not exists empresas_pai_idx
  on public.empresas ("empresaPai_uuid");

-- Conferência
select indexname from pg_indexes where schemaname = 'public' order by 1;
