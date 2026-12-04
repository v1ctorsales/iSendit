import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Building2, ChevronRight, MapPin, Plus, Search, Settings2, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useReenviarConvite } from '@/features/clientes/mutations';
import { useClientes } from '@/features/clientes/queries';
import { FILTROS_STATUS } from '@/features/clientes/regras';
import { useMe } from '@/features/conta/queries';
import { useLocalidades } from '@/features/rede/hooks';
import { useI18n } from '@/i18n';
import { AdicionarClienteDialog } from './adicionar-cliente-dialog';
import { AdicionarLocalidadeDialog } from './adicionar-localidade-dialog';
import { ClientePainel } from './cliente-painel';
import { StatusCliente } from './clientes-status';

const TODOS = 'todos';
const EMPTY = [];
const normalizar = (s) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR');

function Linha({ cliente, onAbrir }) {
  const { t } = useI18n();
  const nome = cliente.nome || t('app.semNome');
  return (
    <li
      className="flex min-h-16 cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-muted/50 sm:px-4"
      onClick={(e) => {
        if (!e.target.closest('button')) onAbrir();
      }}
    >
      <Building2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="grid min-w-0 flex-1 gap-1">
        <span className="font-medium [overflow-wrap:anywhere]">{nome}</span>
        <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{cliente.email}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusCliente status={cliente.status} />
          <Badge variant={cliente.localidades.length ? 'secondary' : 'outline'} className="font-normal">
            <MapPin aria-hidden="true" />
            {t('configuracoes.informacoes.nLocalidades', { n: cliente.localidades.length })}
          </Badge>
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        data-gerenciar={cliente.uuid}
        className="size-11 shrink-0 sm:h-9 sm:w-auto sm:px-3"
        onClick={onAbrir}
        aria-label={t('configuracoes.clientes.gerenciarAria', { cliente: nome })}
      >
        <Settings2 aria-hidden="true" />
        <span className="hidden sm:inline">{t('configuracoes.clientes.gerenciar')}</span>
        <ChevronRight className="hidden sm:block" aria-hidden="true" />
      </Button>
    </li>
  );
}

/**
 * Aba Clientes (Administradora): lista com busca (?busca=) e filtro de status (?status=), "Adicionar cliente"
 * (?novo=1 abre o diálogo) e o painel "Gerenciar" (?cliente=<uuid>&secao=geral|localidades).
 */
export function ClientesTab() {
  const { t } = useI18n();
  const c = (chave, vars) => t(`configuracoes.clientes.${chave}`, vars);
  const base = useId();
  const [params, setParams] = useSearchParams();
  const { data = EMPTY, isPending, error, refetch } = useClientes();
  const me = useMe();
  const localidades = useLocalidades();
  const { mutateAsync: reenviar } = useReenviarConvite();
  const [novaLocalidadePara, setNovaLocalidadePara] = useState(null);
  const ultimoAberto = useRef(null);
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

  const busca = params.get('busca') ?? '';
  const pedido = params.get('status');
  const status = FILTROS_STATUS[pedido] ? pedido : TODOS;
  const adicionando = params.get('novo') === '1';

  const visiveis = useMemo(() => {
    const termo = normalizar(busca.trim());
    const filtro = FILTROS_STATUS[status];
    return data.filter(
      (cl) =>
        (!filtro || filtro(cl)) &&
        (!termo || normalizar(cl.nome).includes(termo) || normalizar(cl.email).includes(termo))
    );
  }, [data, busca, status]);

  // Painel: ?cliente= (só abre se existir na lista).
  const pedidoCliente = params.get('cliente');
  const aberto = pedidoCliente ? (data.find((cl) => cl.uuid === pedidoCliente) ?? null) : null;
  const abrir = (uuid, secao) => {
    ultimoAberto.current = uuid;
    mudarParams({ cliente: uuid, secao: secao && secao !== 'geral' ? secao : null, novo: null });
  };
  const focoAoFechar = () => {
    const uuid = ultimoAberto.current;
    const botao = uuid
      ? [...document.querySelectorAll('[data-gerenciar]')].find((b) => b.dataset.gerenciar === uuid)
      : null;
    (botao ?? adicionarRef.current)?.focus();
  };

  // Cliente que sumiu (excluído em outra aba): o parâmetro sai da URL depois que a lista chega.
  useEffect(() => {
    if (pedidoCliente && !isPending && !error && !aberto) mudarParams({ cliente: null, secao: null });
  }, [pedidoCliente, isPending, error, aberto, mudarParams]);

  const criado = (data) => {
    const { cliente, convite } = data;
    if (convite?.enviado) {
      toast.success(c('conviteEnviado', { email: cliente.email }));
    } else {
      toast.warning(c('conviteNaoEnviado'), {
        duration: 10_000,
        action: {
          label: c('reenviar'),
          onClick: () =>
            reenviar(cliente.uuid).then(
              (r) => (r?.convite?.enviado ? toast.success(r.message) : toast.warning(r?.message)),
              (err) => toast.error(err.message || c('erros.reenviar'))
            ),
        },
      });
    }
    abrir(cliente.uuid, 'localidades');
  };

  const temFiltro = status !== TODOS || busca.trim() !== '';
  const localidadesExistentes = useMemo(() => localidades.data.map((l) => l.nome), [localidades.data]);

  return (
    <Card className="gap-4 py-5">
      <CardHeader className="px-4 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid min-w-0 gap-1.5">
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-4 text-primary" aria-hidden="true" />
              {t('configuracoes.abas.clientes')}
              {data.length > 0 && <Badge variant="secondary">{data.length}</Badge>}
            </CardTitle>
            <CardDescription>{c('descricao')}</CardDescription>
          </div>
          <Button
            ref={adicionarRef}
            type="button"
            className="h-11 shrink-0 sm:h-9"
            onClick={() => mudarParams({ novo: '1' })}
          >
            <Plus aria-hidden="true" />
            {c('adicionar')}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="grid min-w-0 gap-4 px-4 sm:px-6">
        {!error && data.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_16rem]">
            <div className="grid gap-1.5">
              <Label htmlFor={`${base}-busca`}>{c('buscaRotulo')}</Label>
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
                  placeholder={c('buscaPlaceholder')}
                  className="h-11 pl-9 sm:h-9"
                  autoComplete="off"
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${base}-status`}>{c('filtroStatus')}</Label>
              <Select value={status} onValueChange={(v) => mudarParams({ status: v === TODOS ? null : v })}>
                <SelectTrigger id={`${base}-status`} className="h-11 w-full sm:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value={TODOS}>{c('filtros.todos')}</SelectItem>
                  <SelectItem value="ativos">{c('filtros.ativos')}</SelectItem>
                  <SelectItem value="pendente">{c('filtros.pendente')}</SelectItem>
                  <SelectItem value="sem_convite">{c('filtros.semConvite')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        {error && !data.length ? (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-3 text-sm text-destructive sm:flex-row sm:items-center"
          >
            <span className="min-w-0 flex-1">{error.message || c('erros.listar')}</span>
            <Button type="button" variant="outline" className="h-11 sm:h-8" onClick={() => refetch()}>
              {t('app.tentarDeNovo')}
            </Button>
          </div>
        ) : isPending ? (
          <ul aria-busy="true" aria-label={t('app.carregando')} className="divide-y rounded-lg border">
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex min-h-16 items-center gap-3 px-3 sm:px-4">
                <Skeleton className="size-4" />
                <div className="grid flex-1 gap-1.5">
                  <Skeleton className="h-4 w-40 max-w-full" />
                  <Skeleton className="h-3 w-52 max-w-full" />
                  <Skeleton className="h-5 w-36" />
                </div>
                <Skeleton className="size-11 sm:h-9 sm:w-28" />
              </li>
            ))}
          </ul>
        ) : data.length === 0 ? (
          <div className="grid justify-items-center gap-3 rounded-lg border border-dashed px-4 py-8 text-center">
            <p className="max-w-md text-sm text-muted-foreground">{c('vazio')}</p>
            <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={() => mudarParams({ novo: '1' })}>
              <Plus aria-hidden="true" />
              {c('adicionar')}
            </Button>
          </div>
        ) : visiveis.length === 0 ? (
          <div className="grid justify-items-center gap-3 rounded-lg border border-dashed px-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">{c('vazioFiltro')}</p>
            <Button
              type="button"
              variant="outline"
              className="h-11 sm:h-9"
              onClick={() => mudarParams({ status: null, busca: null })}
            >
              <X aria-hidden="true" />
              {c('limparFiltros')}
            </Button>
          </div>
        ) : (
          <>
            <ul className="divide-y rounded-lg border" aria-label={t('configuracoes.abas.clientes')}>
              {visiveis.map((cl) => (
                <Linha key={cl.uuid} cliente={cl} onAbrir={() => abrir(cl.uuid)} />
              ))}
            </ul>
            {temFiltro && (
              <p className="text-xs text-muted-foreground" role="status">
                {c('mostrando', { n: visiveis.length, total: data.length })}
              </p>
            )}
          </>
        )}
      </CardContent>

      <AdicionarClienteDialog
        open={adicionando}
        onOpenChange={(open) => mudarParams({ novo: open ? '1' : null })}
        onCriado={criado}
      />

      <ClientePainel
        cliente={aberto}
        secao={params.get('secao')}
        onSecao={(secao) => mudarParams({ secao: secao === 'geral' ? null : secao })}
        onClose={() => mudarParams({ cliente: null, secao: null })}
        onFecharFoco={focoAoFechar}
        onConfigurarLocalidade={(nome) => setParams({ aba: 'localidades', localidade: nome }, { replace: false })}
        onNovaLocalidade={() => setNovaLocalidadePara(aberto?.uuid ?? null)}
      />

      <AdicionarLocalidadeDialog
        open={Boolean(novaLocalidadePara)}
        onOpenChange={(open) => !open && setNovaLocalidadePara(null)}
        filhas={me.data?.filhas ?? EMPTY}
        existentes={localidadesExistentes}
        filhaInicial={novaLocalidadePara}
        onConfigurar={(nome) => {
          setNovaLocalidadePara(null);
          setParams({ aba: 'localidades', localidade: nome, secao: 'interfaces' }, { replace: false });
        }}
      />
    </Card>
  );
}
