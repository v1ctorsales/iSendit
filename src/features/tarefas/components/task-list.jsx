import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Box,
  ChevronRight,
  Flame,
  Inbox,
  Loader2,
  Lock,
  PowerOff,
  RotateCw,
  Search,
  SearchX,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { usePrefetchTarefa, useTarefas } from '../queries';
import { getTipo, rotuloTipo, STATUS, STATUS_ORDEM } from '../constants';
import { formatDate } from '../format';
import { ResponsavelFilter, ResponsavelNome } from './responsavel';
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
  const { t } = useI18n();
  const opcoes = [
    { value: 'todas', label: t('tarefas.lista.todas'), count: total, dot: null },
    ...STATUS_ORDEM.map((s) => ({
      value: s,
      label: t(STATUS[s].chavePlural),
      count: counts[s] ?? 0,
      dot: STATUS[s].dot,
    })),
  ];
  // md+ sempre numa linha só, junto da busca. O tamanho segue a largura da lista (@container): com bolinha a partir de
  // 67rem, texto maior a partir de 74rem; abaixo de 67rem, compacto. Se ainda faltar espaço, o rótulo ganha reticências.
  return (
    <div
      role="group"
      aria-label={t('tarefas.lista.filtrarStatus')}
      className="flex flex-wrap gap-2 md:min-w-0 md:flex-nowrap md:gap-1 md:@[67rem]:gap-1.5"
    >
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
              'inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap transition-colors outline-none',
              'md:h-9 md:min-w-0 md:gap-1 md:px-1.5 md:text-[11px] md:@[51rem]:px-2 md:@[51rem]:text-xs',
              'md:@[67rem]:gap-1.5 md:@[74rem]:h-10 md:@[74rem]:px-2.5 md:@[74rem]:text-sm',
              'focus-visible:ring-[3px] focus-visible:ring-ring/50',
              active
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-foreground hover:bg-accent hover:text-accent-foreground'
            )}
          >
            {o.dot && (
              <span
                className={cn('size-2 shrink-0 rounded-full md:hidden md:@[67rem]:block', o.dot)}
                aria-hidden="true"
              />
            )}
            <span className="min-w-0 truncate">{o.label}</span>
            <span
              className={cn(
                'min-w-5 shrink-0 rounded-full px-1.5 text-center text-xs tabular-nums',
                'md:min-w-0 md:bg-transparent md:px-0 md:text-[length:inherit] md:@[67rem]:min-w-5 md:@[67rem]:px-1.5',
                active ? 'bg-white/20 md:@[67rem]:bg-white/20' : 'bg-muted text-muted-foreground md:@[67rem]:bg-muted'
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
  const { t } = useI18n();
  return (
    // Divide a linha com os filtros: ocupa o que sobra (no mínimo o ícone) e, com foco, abre por cima deles.
    <div className="@container/busca relative h-10 w-full sm:max-w-3xs md:@[43rem]:ml-auto md:@[43rem]:min-w-10 md:@[43rem]:flex-1">
      <div className="group/busca absolute inset-y-0 right-0 w-full rounded-md bg-background focus-within:min-w-64">
        <Search
          className={cn(
            'pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2',
            value ? 'text-primary' : 'text-muted-foreground'
          )}
          aria-hidden="true"
        />
        <Input
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t(isPai ? 'tarefas.lista.buscarPai' : 'tarefas.lista.buscarFilha')}
          aria-label={t('tarefas.lista.buscarRotulo')}
          className="h-10 pr-0 pl-9 group-focus-within/busca:pr-10 @[8rem]/busca:pr-10 [&::-webkit-search-cancel-button]:hidden"
        />
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => onChange('')}
            className="absolute top-1 right-1 hidden group-focus-within/busca:inline-flex @[8rem]/busca:inline-flex"
            aria-label={t('tarefas.lista.limparBusca')}
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Estados                                                             */
/* ------------------------------------------------------------------ */

function ListSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">{t('tarefas.lista.carregando')}</span>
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
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-center gap-4 rounded-lg border border-dashed px-6 py-14 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
        <Inbox className="size-6" aria-hidden="true" />
      </span>
      <div className="space-y-1">
        <p className="font-medium">{t(isPai ? 'tarefas.lista.vazioPaiTitulo' : 'tarefas.lista.vazioFilhaTitulo')}</p>
        <p className="text-sm text-muted-foreground">
          {t(isPai ? 'tarefas.lista.vazioPaiTexto' : 'tarefas.lista.vazioFilhaTexto')}
        </p>
      </div>
      {!isPai && (
        <div className="flex flex-wrap justify-center gap-2">
          <Link to="/firewall" className={cn(buttonVariants(), 'h-10')}>
            <Flame aria-hidden="true" />
            {t('app.nav.itens.firewall')}
          </Link>
          <Link to="/objetos" className={cn(buttonVariants({ variant: 'outline' }), 'h-10')}>
            <Box aria-hidden="true" />
            {t('app.nav.itens.objetos')}
          </Link>
        </div>
      )}
    </div>
  );
}

function NoResults({ onClear }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-10 text-center">
      <SearchX className="size-6 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">{t('tarefas.lista.semResultado')}</p>
      <Button variant="outline" className="h-10" onClick={onClear}>
        {t('tarefas.lista.limparFiltros')}
      </Button>
    </div>
  );
}

function ErrorState({ message, onRetry }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex flex-col items-center gap-4 rounded-lg bg-destructive/10 px-6 py-10 text-center">
      <TriangleAlert className="size-6 text-destructive" aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-medium text-destructive">{t('tarefas.lista.erroTitulo')}</p>
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
      <Button variant="outline" className="h-10" onClick={onRetry}>
        <RotateCw aria-hidden="true" />
        {t('app.tentarDeNovo')}
      </Button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tabela (≥ md) e cards (< md)                                        */
/* ------------------------------------------------------------------ */

/** Número do chamado (`#12`); legado sem número = "—" (com o texto para leitor de tela). */
function Numero({ numero, className }) {
  const { t } = useI18n();
  return (
    <span className={cn('font-mono text-muted-foreground tabular-nums', className)}>
      {numero ? (
        `#${numero}`
      ) : (
        <>
          <span aria-hidden="true">—</span>
          <span className="sr-only">{t('tarefas.lista.semNumero')}</span>
        </>
      )}
    </span>
  );
}

/** Cadeado de chamado bloqueado por dependência (T1 fase 2), com o motivo no title e para leitor de tela. */
function Cadeado({ bloqueado }) {
  const { t } = useI18n();
  if (!bloqueado) return null;
  return (
    <span
      className="inline-flex shrink-0 text-amber-600 dark:text-amber-400"
      title={t('tarefas.dependencias.bloqueadoAjuda')}
    >
      <Lock className="size-3.5" aria-hidden="true" />
      <span className="sr-only">{t('tarefas.dependencias.bloqueadoAjuda')}</span>
    </span>
  );
}

/**
 * Selo "Criada desabilitada": regra pedida com `set status disable`, para ninguém achar que esqueceram de ativar.
 * Só nas regras com `habilitada === false` (null = chamado antigo ou de objeto).
 */
function SeloDesabilitada({ task }) {
  const { t } = useI18n();
  if (task.type !== 'regrafw' || task.habilitada !== false) return null;
  return (
    <Badge
      variant="outline"
      className="shrink-0 gap-1 border-muted-foreground/30 px-1.5 py-0 text-[11px] font-normal text-muted-foreground"
      title={t('tarefas.lista.criadaDesabilitadaAjuda')}
    >
      <PowerOff className="size-3" aria-hidden="true" />
      {t('tarefas.lista.criadaDesabilitada')}
    </Badge>
  );
}

/** Ponto de "mensagem nova" na conversa (cor primária) + texto só para leitor de tela. */
function PontoNaoLida({ naoLida }) {
  const { t } = useI18n();
  if (!naoLida) return null;
  return (
    <>
      <span className="inline-block size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
      <span className="sr-only">{t('tarefas.lista.mensagemNova')}</span>
    </>
  );
}

function TasksTable({ tasks, isPai, onOpen, onPreview }) {
  const { t, locale } = useI18n();
  return (
    <div className="hidden overflow-hidden rounded-lg border md:block">
      <Table className="border-collapse">
        <TableHeader className="bg-muted/50">
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-16 px-4">{t('tarefas.lista.colunas.numero')}</TableHead>
            <TableHead className="px-4">{t('tarefas.lista.colunas.data')}</TableHead>
            <TableHead className="px-4">{t('tarefas.lista.colunas.tipo')}</TableHead>
            <TableHead className="px-4">{t('tarefas.lista.colunas.nome')}</TableHead>
            <TableHead className="px-4">{t('tarefas.lista.colunas.localidade')}</TableHead>
            {isPai && <TableHead className="px-4 max-lg:hidden">{t('tarefas.lista.colunas.empresa')}</TableHead>}
            <TableHead className="px-4">{t('tarefas.lista.colunas.responsavel')}</TableHead>
            <TableHead className="px-4">{t('tarefas.lista.colunas.status')}</TableHead>
            <TableHead className="w-10 px-2">
              <span className="sr-only">{t('tarefas.lista.colunas.abrir')}</span>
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
                aria-label={t('tarefas.lista.abrirTarefa', { nome: task.nome || '' }).trim()}
                className="group cursor-pointer outline-none focus-visible:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <TableCell className="px-4 py-3">
                  <Numero numero={task.numero} />
                </TableCell>
                <TableCell className="px-4 py-3 text-muted-foreground tabular-nums">
                  {formatDate(task.created_at, locale)}
                </TableCell>
                <TableCell className="px-4 py-3">
                  <TipoIcon type={task.type} withLabel className="max-lg:[&>span:last-child]:sr-only" />
                </TableCell>
                <TableCell className="max-w-[16rem] px-4 py-3 font-medium" title={task.nome}>
                  <span className="flex min-w-0 items-center gap-2">
                    <PontoNaoLida naoLida={task.naoLida} />
                    <Cadeado bloqueado={task.bloqueado} />
                    <span className="truncate">{task.nome}</span>
                    <SeloDesabilitada task={task} />
                  </span>
                </TableCell>
                <TableCell className="max-w-[12rem] truncate px-4 py-3" title={task.localidade}>
                  {task.localidade}
                </TableCell>
                {isPai && (
                  <TableCell className="max-w-[12rem] truncate px-4 py-3 max-lg:hidden" title={task.empresa_origem}>
                    {task.empresa_origem}
                  </TableCell>
                )}
                <TableCell className="max-w-[11rem] px-4 py-3">
                  <ResponsavelNome responsavel={task.responsavel} />
                </TableCell>
                <TableCell className="px-4 py-3">
                  <StatusBadge status={task.status} />
                </TableCell>
                <TableCell className="px-2 py-3 text-muted-foreground">
                  <ChevronRight
                    className="size-4 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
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
  const { t, locale } = useI18n();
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
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  <Numero numero={task.numero} className="shrink-0 text-sm" />
                  <Cadeado bloqueado={task.bloqueado} />
                  <span className="truncate">{task.nome || t('app.semNome')}</span>
                  <SeloDesabilitada task={task} />
                  <PontoNaoLida naoLida={task.naoLida} />
                </span>
                <span className="block text-xs text-muted-foreground">
                  {rotuloTipo(t, tipo)}
                  {task.localidade && <> · {task.localidade}</>}
                </span>
                {isPai && task.empresa_origem && (
                  <span className="block truncate text-xs text-muted-foreground">{task.empresa_origem}</span>
                )}
                <ResponsavelNome responsavel={task.responsavel} className="text-xs" />
                <span className="flex flex-wrap items-center gap-2 pt-1">
                  <StatusBadge status={task.status} />
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatDate(task.created_at, locale)}
                  </span>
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
  const { t } = useI18n();
  if (!query.hasNextPage) return null;
  const falhou = query.isFetchNextPageError;
  return (
    <div className="flex flex-col items-center gap-2 pt-1">
      {falhou && (
        <p role="alert" className="text-sm text-destructive">
          {t('tarefas.lista.erroMais')}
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
        {t(query.isFetchingNextPage ? 'app.carregando' : falhou ? 'app.tentarDeNovo' : 'tarefas.lista.carregarMais')}
      </Button>
    </div>
  );
}

/** "Mostrando 20 de 57 tarefas" (o total vem de `counts`; com busca, o servidor não conta o total). */
function Contagem({ exibidas, total, comBusca, temMais }) {
  const { t } = useI18n();
  let texto;
  if (!comBusca && typeof total === 'number') {
    texto =
      exibidas >= total ? t('tarefas.lista.total', { n: total }) : t('tarefas.lista.mostrando', { n: total, exibidas });
  } else {
    texto = t(temMais ? 'tarefas.lista.encontradasAteAgora' : 'tarefas.lista.encontradas', { n: exibidas });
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
  const { t } = useI18n();
  const isPai = role === 'pai';

  const [statusFilter, setStatusFilter] = useState('todas');
  const [query, setQuery] = useState('');
  const busca = useDebouncedValue(query.trim(), 300);
  // Painel do chamado pela URL (?chamado=<id>&aba=conversa): é o link dos e-mails, e o refresh mantém o painel.
  const [params, setParams] = useSearchParams();
  const chamadoParam = params.get('chamado');
  const chamadoId = /^\d{1,15}$/.test(chamadoParam ?? '') ? Number(chamadoParam) : null;
  const aba = params.get('aba');
  // A última linha clicada (resumo para o placeholder) e o último id aberto (o painel fecha animando com o conteúdo).
  const [clicada, setClicada] = useState(null);
  const [ultimoId, setUltimoId] = useState(chamadoId);
  if (chamadoId !== null && chamadoId !== ultimoId) setUltimoId(chamadoId);

  // Filtro de responsável na URL (?responsavel=meus|sem), como o painel.
  const responsavelParam = params.get('responsavel');
  const responsavelFilter = ['meus', 'sem'].includes(responsavelParam) ? responsavelParam : null;

  const tarefas = useTarefas({
    status: statusFilter === 'todas' ? null : statusFilter,
    busca,
    responsavel: responsavelFilter,
  });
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
  const filtrando = statusFilter !== 'todas' || query.trim() !== '' || responsavelFilter !== null;
  const semTarefas = state === 'ready' && totalGeral === 0 && !filtrando;
  // Filtro/busca novos: a lista anterior fica (keepPreviousData), esmaecida até a resposta.
  const trocandoFiltro = tarefas.isPlaceholderData || busca !== query.trim();
  const atualizando = tarefas.isRefetching && !tarefas.isFetchingNextPage && !tarefas.isPlaceholderData;

  // O painel mostra a versão atual da linha (status otimista, refetch), não a cópia do clique. Fora da página
  // carregada (link do e-mail), só o id: o useTarefa busca pelo id e o cabeçalho fica em skeleton até chegar.
  const selecionada =
    ultimoId === null
      ? null
      : tasks.find((t) => t.id === ultimoId) || (clicada?.id === ultimoId ? clicada : { id: ultimoId });

  const mudarParams = useCallback(
    (mudancas) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(mudancas)) {
            if (v) next.set(k, v);
            else next.delete(k);
          }
          return next;
        },
        { replace: true }
      ),
    [setParams]
  );

  const openTask = (task) => {
    setClicada(task);
    mudarParams({ chamado: String(task.id), aba: null });
  };
  const fecharPainel = () => mudarParams({ chamado: null, aba: null });
  const naoEncontrada = useCallback(
    (err) => {
      toast.error(err?.message || t('app.erros.tarefaNaoEncontrada'));
      mudarParams({ chamado: null, aba: null });
    },
    [mudarParams, t]
  );

  const clearFilters = () => {
    setStatusFilter('todas');
    setQuery('');
    mudarParams({ responsavel: null });
  };
  // Total para o rodapé: as contagens não cruzam filtros (status x responsável), então com os dois só "N encontradas".
  const totalFiltrado = responsavelFilter
    ? statusFilter === 'todas'
      ? counts[responsavelFilter === 'meus' ? 'meus' : 'semResponsavel']
      : undefined
    : statusFilter === 'todas'
      ? counts.total
      : counts[statusFilter];

  return (
    <PageContainer size="xl">
      <PageHeader
        title={t(isPai ? 'tarefas.lista.tituloPai' : 'tarefas.lista.tituloFilha')}
        description={t(isPai ? 'tarefas.lista.descricaoPai' : 'tarefas.lista.descricaoFilha')}
        actions={
          state === 'ready' && (
            <Button variant="outline" className="h-10" onClick={() => tarefas.refetch()} disabled={atualizando}>
              <RotateCw className={cn(atualizando && 'animate-spin')} aria-hidden="true" />
              {t('tarefas.lista.atualizar')}
            </Button>
          )
        }
      />

      <div className="space-y-4">
        {state === 'ready' && !semTarefas && (
          <div className="@container space-y-3">
            <div className="flex flex-col gap-3 md:@[43rem]:flex-row md:@[43rem]:items-center md:@[43rem]:gap-2">
              <StatusFilter value={statusFilter} onChange={setStatusFilter} counts={counts} total={totalGeral} />
              <SearchBox value={query} onChange={setQuery} isPai={isPai} />
            </div>
            <ResponsavelFilter
              value={responsavelFilter}
              onChange={(v) => mudarParams({ responsavel: v })}
              counts={counts}
              total={totalGeral}
            />
          </div>
        )}

        {state === 'loading' && <ListSkeleton />}
        {state === 'error' && <ErrorState message={tarefas.error?.message} onRetry={() => tarefas.refetch()} />}
        {semTarefas && <EmptyState isPai={isPai} />}
        {state === 'ready' && !semTarefas && tasks.length === 0 && !trocandoFiltro && (
          <NoResults onClear={clearFilters} />
        )}

        {state === 'ready' && tasks.length > 0 && (
          <div
            aria-busy={trocandoFiltro}
            className={cn('space-y-4 transition-opacity', trocandoFiltro && 'opacity-60')}
          >
            <TasksTable tasks={tasks} isPai={isPai} onOpen={openTask} onPreview={prefetch} />
            <TasksCards tasks={tasks} isPai={isPai} onOpen={openTask} onPreview={prefetch} />
            <LoadMore query={tarefas} />
            <Contagem
              exibidas={tasks.length}
              total={totalFiltrado}
              comBusca={Boolean(busca)}
              temMais={tarefas.hasNextPage}
            />
          </div>
        )}
      </div>

      <TaskDetailSheet
        task={selecionada}
        role={role}
        open={chamadoId !== null}
        onOpenChange={(open) => !open && fecharPainel()}
        aba={aba}
        onAba={(value) => mudarParams({ aba: value === 'conversa' ? 'conversa' : null })}
        onNaoEncontrada={naoEncontrada}
      />
    </PageContainer>
  );
}
