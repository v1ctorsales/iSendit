import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, MapPin, Plus, Search, Settings2, TriangleAlert, UserPlus, X } from 'lucide-react';
import { Combobox } from '@/components/forms/combobox';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/features/conta/queries';
import { useLocalidades } from '@/features/rede/hooks';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { AdicionarLocalidadeDialog } from './adicionar-localidade-dialog';
import { LocalidadePainel } from './localidade-painel';

/** Valores do filtro (?filha=): todas (sem parâmetro), uma Filha (uuid) ou SEM (localidades sem Filha). */
const TODAS = 'todas';
const SEM = 'nenhuma';
const EMPTY = [];

const normalizar = (s) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');

function Aviso({ children, acao }) {
  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 sm:flex-row sm:items-center sm:gap-3 dark:text-amber-200"
    >
      <span className="flex min-w-0 flex-1 items-start gap-2">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0">{children}</span>
      </span>
      {acao}
    </div>
  );
}

/**
 * Uma linha: clicar em qualquer ponto abre o painel. O botão "Configurar" é o alvo de teclado (e de onde o foco
 * volta ao fechar o painel); a linha inteira é só um atalho de mouse/toque.
 */
function Linha({ localidade, filhaNome, onAbrir }) {
  const { t } = useI18n();
  const semFilha = !localidade.filha;
  return (
    <li
      className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/50 sm:px-4"
      onClick={(e) => {
        if (!e.target.closest('button')) onAbrir();
      }}
    >
      <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="font-medium [overflow-wrap:anywhere]">{localidade.nome}</span>
        {semFilha ? (
          <Badge
            variant="outline"
            className="border-amber-500/50 bg-amber-500/10 font-normal text-amber-900 dark:text-amber-200"
          >
            <TriangleAlert aria-hidden="true" />
            {t('configuracoes.localidades.semFilha')}
          </Badge>
        ) : (
          <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{filhaNome}</span>
        )}
      </div>
      <Button
        type="button"
        variant="outline"
        data-configurar={localidade.nome}
        className="size-11 shrink-0 sm:h-9 sm:w-auto sm:px-3"
        onClick={onAbrir}
        aria-label={t('configuracoes.localidades.configurarAria', { localidade: localidade.nome })}
      >
        <Settings2 aria-hidden="true" />
        <span className="hidden sm:inline">{t('configuracoes.localidades.configurar')}</span>
        <ChevronRight className="hidden sm:block" aria-hidden="true" />
      </Button>
    </li>
  );
}

/**
 * Aba Localidades (Pai): lista com busca (?busca=) e filtro por Filha (?filha=), "Adicionar localidade" (Dialog com
 * nome e Filha) e o painel "Configurar" (?localidade=&secao=geral|interfaces|importar) com Geral, Interfaces e Importar.
 */
export function LocalidadesTab() {
  const { t } = useI18n();
  const base = useId();
  const [params, setParams] = useSearchParams();
  const { data, loading, error, reload } = useLocalidades();
  const me = useMe();
  const filhas = me.data?.filhas ?? EMPTY;
  const temFilhas = filhas.length > 0;
  const porUuid = useMemo(() => new Map(filhas.map((f) => [f.uuid, f])), [filhas]);
  const [adicionando, setAdicionando] = useState(false);
  const ultimaAberta = useRef(null);
  const adicionarRef = useRef(null);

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

  const nomeDaFilha = useCallback(
    (filha) => (filha ? filha.nome || porUuid.get(filha.uuid)?.nome || t('app.semNome') : null),
    [porUuid, t]
  );

  // Filtro e busca na URL. Filha desconhecida = todas.
  const pedido = params.get('filha') || TODAS;
  const filtro = pedido === SEM || porUuid.has(pedido) ? pedido : TODAS;
  const busca = params.get('busca') ?? '';

  const existentes = useMemo(() => data.map((l) => l.nome), [data]);
  const semFilha = useMemo(() => data.filter((l) => !l.filha).length, [data]);
  const visiveis = useMemo(() => {
    const termo = normalizar(busca.trim());
    return data.filter((l) => {
      if (filtro === SEM && l.filha) return false;
      if (filtro !== SEM && filtro !== TODAS && l.filha?.uuid !== filtro) return false;
      if (!termo) return true;
      return normalizar(l.nome).includes(termo) || normalizar(nomeDaFilha(l.filha)).includes(termo);
    });
  }, [data, filtro, busca, nomeDaFilha]);

  // Painel: ?localidade= (só abre se existir) e ?secao=.
  const pedida = params.get('localidade');
  const aberta = pedida ? (data.find((l) => l.nome === pedida) ?? null) : null;
  const abrir = (nome, secao) => {
    ultimaAberta.current = nome;
    mudarParams({ localidade: nome, secao: secao && secao !== 'geral' ? secao : null });
  };
  const fecharPainel = () => mudarParams({ localidade: null, secao: null });
  const focoAoFechar = () => {
    const nome = ultimaAberta.current;
    const botao = nome
      ? [...document.querySelectorAll('[data-configurar]')].find((b) => b.dataset.configurar === nome)
      : null;
    (botao ?? adicionarRef.current)?.focus();
  };

  const filtroOpcoes = useMemo(
    () => [
      { value: TODAS, label: t('configuracoes.localidades.filtroTodas') },
      ...filhas.map((f) => ({ value: f.uuid, label: f.nome || t('app.semNome'), description: f.email || undefined })),
      { value: SEM, label: t('configuracoes.localidades.semFilha') },
    ],
    [filhas, t]
  );

  const temFiltro = filtro !== TODAS || busca.trim() !== '';
  const podeAdicionar = temFilhas && !loading && !error;

  return (
    <Card className="gap-4 py-5">
      <CardHeader className="px-4 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid min-w-0 gap-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <MapPin className="size-4 text-primary" aria-hidden="true" />
              {t('configuracoes.abas.localidades')}
            </CardTitle>
            <CardDescription>{t('configuracoes.localidades.descricao')}</CardDescription>
          </div>
          <Button
            ref={adicionarRef}
            type="button"
            className="h-11 shrink-0 sm:h-9"
            onClick={() => setAdicionando(true)}
            disabled={!podeAdicionar}
            aria-describedby={me.data && !temFilhas ? `${base}-sem-filhas` : undefined}
          >
            <Plus aria-hidden="true" />
            {t('configuracoes.localidades.adicionar')}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="grid min-w-0 gap-4 px-4 sm:px-6">
        {me.data && !temFilhas && (
          <div className="flex flex-col gap-2 rounded-md border px-3 py-2 sm:flex-row sm:items-center sm:gap-3">
            <p id={`${base}-sem-filhas`} className="min-w-0 flex-1 text-sm text-muted-foreground">
              {t('configuracoes.localidades.semFilhasPai')}
            </p>
            <Link
              to="/configuracoes?aba=clientes&novo=1"
              className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-11 sm:h-8')}
            >
              <UserPlus aria-hidden="true" />
              {t('configuracoes.localidades.cadastrarCliente')}
            </Link>
          </div>
        )}

        {!loading && !error && semFilha > 0 && (
          <Aviso
            acao={
              filtro !== SEM && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11 w-full bg-background sm:h-8 sm:w-auto"
                  onClick={() => mudarParams({ filha: SEM, busca: null })}
                >
                  {t('configuracoes.localidades.mostrar')}
                </Button>
              )
            }
          >
            {t('configuracoes.localidades.alertaSemFilha', { n: semFilha })}
          </Aviso>
        )}

        {!error && data.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_16rem]">
            <div className="grid gap-1.5">
              <Label htmlFor={`${base}-busca`}>{t('configuracoes.localidades.buscaRotulo')}</Label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id={`${base}-busca`}
                  type="search"
                  value={busca}
                  onChange={(e) => mudarParams({ busca: e.target.value })}
                  placeholder={t('configuracoes.localidades.buscaPlaceholder')}
                  className="h-11 pl-9 sm:h-9"
                  autoComplete="off"
                />
              </div>
            </div>
            {temFilhas && (
              <div className="grid gap-1.5">
                <Label htmlFor={`${base}-filtro`}>{t('configuracoes.localidades.filtro')}</Label>
                <Combobox
                  id={`${base}-filtro`}
                  value={filtro}
                  onChange={(v) => mudarParams({ filha: v && v !== TODAS ? v : null })}
                  options={filtroOpcoes}
                  searchPlaceholder={t('configuracoes.localidades.buscarFilha')}
                  emptyText={t('configuracoes.localidades.nenhumaFilhaEncontrada')}
                  className="h-11 sm:h-9"
                />
              </div>
            )}
          </div>
        )}

        {error ? (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-3 text-sm text-destructive sm:flex-row sm:items-center"
          >
            <span className="min-w-0 flex-1">{error}</span>
            <Button type="button" variant="outline" className="h-11 sm:h-8" onClick={reload}>
              {t('app.tentarDeNovo')}
            </Button>
          </div>
        ) : loading ? (
          <ul aria-busy="true" aria-label={t('app.carregando')} className="divide-y rounded-lg border">
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex min-h-14 items-center gap-3 px-3 sm:px-4">
                <Skeleton className="size-4" />
                <div className="grid flex-1 gap-1.5">
                  <Skeleton className="h-4 w-40 max-w-full" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <Skeleton className="size-9 sm:w-28" />
              </li>
            ))}
          </ul>
        ) : data.length === 0 ? (
          <div className="grid justify-items-center gap-3 rounded-lg border border-dashed px-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">{t('configuracoes.localidades.vazio')}</p>
            {temFilhas && (
              <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={() => setAdicionando(true)}>
                <Plus aria-hidden="true" />
                {t('configuracoes.localidades.adicionar')}
              </Button>
            )}
          </div>
        ) : visiveis.length === 0 ? (
          <div className="grid justify-items-center gap-3 rounded-lg border border-dashed px-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">{t('configuracoes.localidades.vazioFiltro')}</p>
            <Button
              type="button"
              variant="outline"
              className="h-11 sm:h-9"
              onClick={() => mudarParams({ filha: null, busca: null })}
            >
              <X aria-hidden="true" />
              {t('configuracoes.localidades.limparFiltros')}
            </Button>
          </div>
        ) : (
          <>
            <ul className={cn('divide-y rounded-lg border')} aria-label={t('configuracoes.abas.localidades')}>
              {visiveis.map((l) => (
                <Linha key={l.nome} localidade={l} filhaNome={nomeDaFilha(l.filha)} onAbrir={() => abrir(l.nome)} />
              ))}
            </ul>
            {temFiltro && (
              <p className="text-xs text-muted-foreground" role="status">
                {t('configuracoes.localidades.mostrando', { n: visiveis.length, total: data.length })}
              </p>
            )}
          </>
        )}
      </CardContent>

      <AdicionarLocalidadeDialog
        open={adicionando}
        onOpenChange={setAdicionando}
        filhas={filhas}
        existentes={existentes}
        onConfigurar={(nome) => {
          setAdicionando(false);
          abrir(nome, 'interfaces');
        }}
      />

      <LocalidadePainel
        localidade={aberta}
        secao={params.get('secao')}
        onSecao={(secao) => mudarParams({ secao: secao === 'geral' ? null : secao })}
        onClose={fecharPainel}
        onRenomeada={(nome) => {
          ultimaAberta.current = nome;
          mudarParams({ localidade: nome });
        }}
        onFecharFoco={focoAoFechar}
        filhas={filhas}
        existentes={existentes}
      />
    </Card>
  );
}
