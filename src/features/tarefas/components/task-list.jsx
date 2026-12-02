import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Box, ChevronRight, Flame, Inbox, Loader2, RotateCw, Search, SearchX, TriangleAlert, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { cn } from '@/lib/utils';
import { usePrefetchTarefa, useTarefas } from '../queries';
import { getTipo, STATUS, STATUS_ORDEM } from '../constants';
import { formatDate } from '../format';
import { StatusBadge, TipoIcon } from './status-badge';
import { TaskDetailSheet } from './task-detail-sheet';

function onActivate(handler) {
  return (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handler();
    }
  };
}

/* ------------------------------------------------------------------ */
/* Filtros                                                             */
/* ------------------------------------------------------------------ */

function StatusFilter({ value, onChange, counts, total }) {
  const opcoes = [
    { value: 'todas', label: 'Todas', count: total, dot: null },
    ...STATUS_ORDEM.map((s) => ({ value: s, label: STATUS[s].plural, count: counts[s] ?? 0, dot: STATUS[s].dot })),
  ];
  return (
    <div role="group" aria-label="Filtrar por status" className="flex flex-wrap gap-2">
      {opcoes.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            data-slot="filter-chip"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors outline-none',
              'focus-visible:ring-[3px] focus-visible:ring-ring/50',
              active
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-foreground hover:bg-accent hover:text-accent-foreground'
            )}
          >
            {o.dot && <span className={cn('size-2 rounded-full', o.dot)} aria-hidden="true" />}
            {o.label}
            <span
              className={cn(
                'min-w-5 rounded-full px-1.5 text-center text-xs tabular-nums',
                active ? 'bg-white/20' : 'bg-muted text-muted-foreground'
              )}
            >
              {o.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function SearchBox({ value, onChange, isPai }) {
  return (
    <div className="relative w-full sm:max-w-xs">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={isPai ? 'Buscar nome, localidade ou empresa' : 'Buscar nome ou localidade'}
        aria-label="Buscar tarefas"
        className="h-10 pr-10 pl-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => onChange('')}
          className="absolute top-1 right-1"
          aria-label="Limpar busca"
        >
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Estados                                                             */
/* ------------------------------------------------------------------ */

function ListSkeleton() {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">Carregando tarefas…</span>
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 rounded-lg border p-4">
          <Skeleton className="size-8 rounded-md" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="hidden h-6 w-24 rounded-full sm:block" />
        </div>
      ))}
    </div>
  );
}

function EmptyState({ isPai }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-lg border border-dashed px-6 py-14 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
        <Inbox className="size-6" aria-hidden="true" />
      </span>
      <div className="space-y-1">
        <p className="font-medium">{isPai ? 'Nenhuma tarefa recebida ainda' : 'Você ainda não enviou tarefas'}</p>
        <p className="text-sm text-muted-foreground">
          {isPai
            ? 'Quando uma empresa filha enviar uma regra ou objeto, a tarefa aparece aqui.'
            : 'Envie sua primeira regra de firewall ou objeto para a empresa que administra o firewall.'}
        </p>
      </div>
      {!isPai && (
        <div className="flex flex-wrap justify-center gap-2">
          <Link to="/firewall" className={cn(buttonVariants(), 'h-10')}>
            <Flame aria-hidden="true" />
            Enviar regra
          </Link>
          <Link to="/objetos" className={cn(buttonVariants({ variant: 'outline' }), 'h-10')}>
            <Box aria-hidden="true" />
            Enviar objeto
          </Link>
        </div>
      )}
    </div>
  );
}

function NoResults({ onClear }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-10 text-center">
      <SearchX className="size-6 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">Nenhuma tarefa com esses filtros.</p>
      <Button variant="outline" className="h-10" onClick={onClear}>
        Limpar filtros
      </Button>
    </div>
  );
}

function ErrorState({ message, onRetry }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-4 rounded-lg bg-destructive/10 px-6 py-10 text-center">
      <TriangleAlert className="size-6 text-destructive" aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-medium text-destructive">Não foi possível carregar as tarefas</p>
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
      <Button variant="outline" className="h-10" onClick={onRetry}>
        <RotateCw aria-hidden="true" />
        Tentar de novo
      </Button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tabela (≥ md) e cards (< md)                                        */
/* ------------------------------------------------------------------ */

function TasksTable({ tasks, isPai, onOpen, onPreview }) {
  return (
    <div className="hidden overflow-hidden rounded-lg border md:block">
      <Table className="border-collapse">
        <TableHeader className="bg-muted/50">
          <TableRow className="hover:bg-transparent">
            <TableHead className="px-4">Data</TableHead>
            <TableHead className="px-4">Tipo</TableHead>
            <TableHead className="px-4">Nome</TableHead>
            <TableHead className="px-4">Localidade</TableHead>
            {isPai && <TableHead className="px-4 max-lg:hidden">Empresa</TableHead>}
            <TableHead className="px-4">Status</TableHead>
            <TableHead className="w-10 px-2">
              <span className="sr-only">Abrir</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {tasks.map((task) => {
            const open = () => onOpen(task);
            return (
              <TableRow
                key={task.id}
                tabIndex={0}
                onClick={open}
                onKeyDown={onActivate(open)}
                onMouseEnter={() => onPreview(task.id)}
                onFocus={() => onPreview(task.id)}
                aria-label={`Abrir tarefa ${task.nome || ''}`.trim()}
                className="group cursor-pointer outline-none focus-visible:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <TableCell className="px-4 py-3 text-muted-foreground tabular-nums">{formatDate(task.created_at)}</TableCell>
                <TableCell className="px-4 py-3">
                  <TipoIcon type={task.type} withLabel className="max-lg:[&>span:last-child]:sr-only" />
                </TableCell>
                <TableCell className="max-w-[16rem] truncate px-4 py-3 font-medium" title={task.nome}>
                  {task.nome}
                </TableCell>
                <TableCell className="max-w-[12rem] truncate px-4 py-3" title={task.localidade}>
                  {task.localidade}
                </TableCell>
                {isPai && (
                  <TableCell className="max-w-[12rem] truncate px-4 py-3 max-lg:hidden" title={task.empresa_origem}>
                    {task.empresa_origem}
                  </TableCell>
                )}
                <TableCell className="px-4 py-3">
                  <StatusBadge status={task.status} />
                </TableCell>
                <TableCell className="px-2 py-3 text-muted-foreground">
                  <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function TasksCards({ tasks, isPai, onOpen, onPreview }) {
  return (
    <ul className="space-y-3 md:hidden">
      {tasks.map((task) => {
        const tipo = getTipo(task.type);
        return (
          <li key={task.id}>
            <button
              type="button"
              onClick={() => onOpen(task)}
              onFocus={() => onPreview(task.id)}
              onPointerEnter={() => onPreview(task.id)}
              className="flex w-full cursor-pointer items-start gap-3 rounded-lg border bg-card p-4 text-left text-card-foreground transition-colors outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
                <TipoIcon type={task.type} />
              </span>
              <span className="min-w-0 flex-1 space-y-1.5">
                <span className="block truncate font-medium">{task.nome || 'Sem nome'}</span>
                <span className="block text-xs text-muted-foreground">
                  {tipo.label}
                  {task.localidade && <> · {task.localidade}</>}
                </span>
                {isPai && task.empresa_origem && (
                  <span className="block truncate text-xs text-muted-foreground">{task.empresa_origem}</span>
                )}
                <span className="flex flex-wrap items-center gap-2 pt-1">
                  <StatusBadge status={task.status} />
                  <span className="text-xs text-muted-foreground tabular-nums">{formatDate(task.created_at)}</span>
                </span>
              </span>
              <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

/** "Carregar mais" no fim da lista (vale para a tabela e para os cards). */
function LoadMore({ query }) {
  if (!query.hasNextPage) return null;
  const falhou = query.isFetchNextPageError;
  return (
    <div className="flex flex-col items-center gap-2 pt-1">
      {falhou && (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível carregar mais tarefas.
        </p>
      )}
      <Button
        variant="outline"
        className="h-10 min-w-40"
        onClick={() => query.fetchNextPage()}
        disabled={query.isFetchingNextPage}
        aria-busy={query.isFetchingNextPage}
      >
        {query.isFetchingNextPage ? (
          <Loader2 className="animate-spin" aria-hidden="true" />
        ) : (
          falhou && <RotateCw aria-hidden="true" />
        )}
        {query.isFetchingNextPage ? 'Carregando…' : falhou ? 'Tentar de novo' : 'Carregar mais'}
      </Button>
    </div>
  );
}

/** "Mostrando 20 de 57 tarefas" (o total vem de `counts`; com busca, o servidor não conta o total). */
function Contagem({ exibidas, total, comBusca, temMais }) {
  const plural = (n) => `${n} ${n === 1 ? 'tarefa' : 'tarefas'}`;
  let texto;
  if (!comBusca && typeof total === 'number') {
    texto = exibidas >= total ? `${plural(total)}.` : `Mostrando ${exibidas} de ${plural(total)}.`;
  } else {
    const achadas = exibidas === 1 ? '1 tarefa encontrada' : `${exibidas} tarefas encontradas`;
    texto = `${achadas}${temMais ? ' até agora' : ''}.`;
  }
  return (
    <p className="text-xs text-muted-foreground" aria-live="polite">
      {texto}
    </p>
  );
}

/**
 * Tela única de tarefas: Pai vê as recebidas, Filha as enviadas.
 * Filtro por status e busca são do servidor (tasks.list paginada); os chips usam `counts` da primeira página.
 */
export function TaskList() {
  const { role } = useAuth();
  const isPai = role === 'pai';

  const [statusFilter, setStatusFilter] = useState('todas');
  const [query, setQuery] = useState('');
  const busca = useDebouncedValue(query.trim(), 300);
  const [selected, setSelected] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const tarefas = useTarefas({ status: statusFilter === 'todas' ? null : statusFilter, busca });
  const prefetch = usePrefetchTarefa();

  const paginas = tarefas.data?.pages;
  // Páginas por keyset não se sobrepõem; o Map só protege de uma tarefa repetida entre refetches.
  const tasks = useMemo(() => {
    const porId = new Map();
    for (const pagina of paginas ?? []) {
      for (const t of pagina.tasks ?? []) if (!porId.has(t.id)) porId.set(t.id, t);
    }
    return [...porId.values()];
  }, [paginas]);
  const counts = paginas?.[0]?.counts ?? {};
  const totalGeral = typeof counts.total === 'number' ? counts.total : tasks.length;

  const state = tarefas.data ? 'ready' : tarefas.isError ? 'error' : 'loading';
  const filtrando = statusFilter !== 'todas' || query.trim() !== '';
  const semTarefas = state === 'ready' && totalGeral === 0 && !filtrando;
  // Filtro/busca novos: a lista anterior fica (keepPreviousData), esmaecida até a resposta.
  const trocandoFiltro = tarefas.isPlaceholderData || busca !== query.trim();
  const atualizando = tarefas.isRefetching && !tarefas.isFetchingNextPage && !tarefas.isPlaceholderData;

  // O painel mostra a versão atual da linha (status otimista, refetch), não a cópia do clique.
  const selecionada = (selected && tasks.find((t) => t.id === selected.id)) || selected;

  const openTask = (task) => {
    setSelected(task);
    setSheetOpen(true);
  };

  const clearFilters = () => {
    setStatusFilter('todas');
    setQuery('');
  };

  return (
    <PageContainer size="xl">
      <PageHeader
        title={isPai ? 'Tarefas recebidas' : 'Tarefas enviadas'}
        description={
          isPai
            ? 'Pedidos das empresas filhas. Abra uma tarefa para copiar o script e atualizar o status.'
            : 'Acompanhe o status das regras e objetos que você enviou.'
        }
        actions={
          state === 'ready' && (
            <Button variant="outline" className="h-10" onClick={() => tarefas.refetch()} disabled={atualizando}>
              <RotateCw className={cn(atualizando && 'animate-spin')} aria-hidden="true" />
              Atualizar
            </Button>
          )
        }
      />

      <div className="space-y-4">
        {state === 'ready' && !semTarefas && (
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <StatusFilter value={statusFilter} onChange={setStatusFilter} counts={counts} total={totalGeral} />
            <SearchBox value={query} onChange={setQuery} isPai={isPai} />
          </div>
        )}

        {state === 'loading' && <ListSkeleton />}
        {state === 'error' && <ErrorState message={tarefas.error?.message} onRetry={() => tarefas.refetch()} />}
        {semTarefas && <EmptyState isPai={isPai} />}
        {state === 'ready' && !semTarefas && tasks.length === 0 && !trocandoFiltro && (
          <NoResults onClear={clearFilters} />
        )}

        {state === 'ready' && tasks.length > 0 && (
          <div aria-busy={trocandoFiltro} className={cn('space-y-4 transition-opacity', trocandoFiltro && 'opacity-60')}>
            <TasksTable tasks={tasks} isPai={isPai} onOpen={openTask} onPreview={prefetch} />
            <TasksCards tasks={tasks} isPai={isPai} onOpen={openTask} onPreview={prefetch} />
            <LoadMore query={tarefas} />
            <Contagem
              exibidas={tasks.length}
              total={statusFilter === 'todas' ? counts.total : counts[statusFilter]}
              comBusca={Boolean(busca)}
              temMais={tarefas.hasNextPage}
            />
          </div>
        )}
      </div>

      <TaskDetailSheet task={selecionada} role={role} open={sheetOpen} onOpenChange={setSheetOpen} />
    </PageContainer>
  );
}
