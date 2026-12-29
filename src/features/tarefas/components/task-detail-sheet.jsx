import { useEffect, useId, useRef, useState } from 'react';
import { portasDoChamado } from '@/lib/servico';
import {
  Building2,
  CalendarClock,
  FileText,
  Loader2,
  MapPin,
  MessagesSquare,
  RotateCw,
  TriangleAlert,
  UserRound,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { useTarefa } from '../queries';
import { useAtualizarStatus } from '../mutations';
import { getTipo, rotuloTipo, STATUS, STATUS_ORDEM } from '../constants';
import { formatDate, formatKey, formatValue, isAccept, splitList } from '../format';
import { estaBloqueado } from '../dependencias';
import { gruposDaVpn } from '../vpn-detalhe';
import { Conversa } from './conversa';
import { AvisoDeCascata, AvisoDeDependencias, ListaDeChamados, ScriptBloqueado } from './dependencias';
import { ResponsavelCampo } from './responsavel';
import { ParametrosPeer } from './parametros-peer';
import { ScriptBlock } from './script-block';
import { ScriptDaVpn } from './script-vpn';
import { SeloIa } from './selo-ia';
import { StatusBadge, TipoIcon } from './status-badge';

/** Abas do painel (?aba=). Desconhecida = detalhes. */
const ABAS_DETALHE = ['detalhes', 'conversa'];
const MAX_COMENTARIO = 4000;

/** Campos que nunca aparecem na grade (internos ou já no cabeçalho). */
const OCULTOS = new Set([
  'id',
  'autor',
  // Quem abriu (012): vai no cabeçalho ("Aberto por").
  'autorNome',
  'status',
  'script',
  'script_formato',
  'nome',
  'type',
  'created_at',
  'empresa_origem',
  'empresa_destino',
  'empresa_origem_uuid',
  'empresa_destino_uuid',
  // Responsável (015): campo próprio, perto do status.
  'responsavel',
  'responsavel_usuario',
  // Número (vai no cabeçalho) e o estado da conversa (lista e aba Conversa), nunca na grade.
  'numero',
  'naoLida',
  'ultima_msg_em',
  'ultima_msg_papel',
  'lida_pai_em',
  'lida_filha_em',
  'aviso_pai_em',
  'aviso_filha_em',
  // T1 fase 2: aviso, listas próprias e o cadeado.
  'bloqueado',
  'dependencias',
  'dependentes',
  // NAT (023): lido pelos campos próprios (NAT da regra, VIP e IP pool).
  'natInfo',
  // VPN (T2): grupos próprios (vpn-detalhe.js).
  'vpnInfo',
  // Pedir com IA (025): campo próprio no fim da grade, com o selo acima.
  'criadaComIa',
  'iaPedido',
]);

const LISTAS = new Set(['objeto_origem', 'objeto_destino', 'user', 'grupo', 'porta', 'membros']);
const LARGURA_TOTAL = new Set(['descricao', 'observacao']);

const ORDEM_REGRA = [
  'localidade',
  'interface_origem',
  'interface_destino',
  'objeto_origem',
  'objeto_destino',
  'user',
  'grupo',
  'porta',
  'acao',
  'nat',
  // Log e status da regra (019; null nos chamados antigos: não aparecem).
  'log_trafego',
  'habilitada',
  // T1: perfis de segurança (objeto `{ tipo, ... }` ou null).
  'perfis',
  'descricao',
  'observacao',
];
const ORDEM_OBJETO = [
  'localidade',
  'ip',
  'mascara',
  'fqdn',
  'membros',
  'natInfo',
  'protocolo',
  'porta',
  'descricao',
  'observacao',
];

/**
 * Campos de um pedido de serviço (T0 fase 3) a partir de `protocolo` e `porta`. TCP/UDP/SCTP (um ou vários
 * protocolos, ajuste da T0; `portasDoChamado` lê os dois formatos de `porta`): uma lista com cada porta de destino, o
 * protocolo e a porta de origem da linha. ICMP: o tipo; IP: o número do protocolo.
 */
function camposDoServico(task, t) {
  const protocolo = String(task.protocolo ?? '').toUpperCase();
  const porta = String(task.porta ?? '').trim();
  const out = [];
  if (protocolo) out.push({ key: 'protocolo', label: t('tarefas.rotulos.protocolo'), value: protocolo, mono: true });
  if (protocolo === 'ICMP') {
    if (porta) out.push({ key: 'porta', label: t('tarefas.detalheObjeto.icmpTipo'), value: porta, mono: true });
  } else if (protocolo === 'IP') {
    if (porta) out.push({ key: 'porta', label: t('tarefas.detalheObjeto.protocoloNumero'), value: porta, mono: true });
  } else if (porta) {
    const itens = portasDoChamado(protocolo, porta).map(({ protocolo: p, destino, origem }) =>
      origem ? t('tarefas.detalheObjeto.portaComOrigem', { protocolo: p, destino, origem }) : `${p} ${destino}`
    );
    out.push({ key: 'porta', label: t('tarefas.detalheObjeto.portas'), value: itens, list: true });
  }
  return out;
}

/** Chaves dos perfis individuais na ordem do script (T1). */
const CHAVES_PERFIL = ['ssl', 'av', 'web', 'dns', 'app', 'ips'];

/**
 * Campos dos perfis de segurança da regra (T1): o modo (individuais + inspeção, ou Profile Group) e cada perfil
 * escolhido. Sem perfis, nada.
 */
function camposDosPerfis(perfis, t) {
  if (!perfis || typeof perfis !== 'object') return [];
  const r = (chave) => t(`tarefas.detalhePerfis.${chave}`);
  if (perfis.tipo === 'grupo') {
    return [{ key: 'perfis.grupo', label: r('grupo'), value: perfis.grupo ?? '', mono: true }];
  }
  return [
    {
      key: 'perfis',
      label: r('titulo'),
      value: t('tarefas.detalhePerfis.individuais', { inspecao: perfis.inspecao ?? 'flow' }),
    },
    ...CHAVES_PERFIL.filter((chave) => perfis[chave]).map((chave) => ({
      key: `perfis.${chave}`,
      label: r(chave),
      value: perfis[chave],
      mono: true,
    })),
  ];
}

/** NAT de uma regra com Permitir (023): IP da saída, IP pool, desativado, ou null = Central NAT (nada no script). */
function natDaRegra(task, valor, t) {
  if (task.nat === null) return t('tarefas.detalheNat.central');
  if (!isAccept(task.nat)) return valor('nat', task.nat);
  const pool = task.natInfo?.pool;
  return pool ? t('tarefas.detalheNat.pool', { pool }) : t('tarefas.detalheNat.interface');
}

/** Campos de um pedido de VIP ou de IP pool (023), de `natInfo`. */
function camposDeNat(type, info, t) {
  if (!info) return [];
  const chaves =
    type === 'vip'
      ? ['extip', 'mappedip', 'extintf', ...(info.portforward ? ['protocolo', 'extport', 'mappedport'] : [])]
      : ['tipo', 'inicio', 'fim'];
  return chaves
    .filter((chave) => info[chave])
    .map((chave) => ({
      key: `nat.${chave}`,
      label: t(`tarefas.detalheNat.campos.${chave}`),
      value: info[chave],
      mono: true,
    }));
}

const vazio = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

/** Monta a lista de campos { key, label, value, list?, wide? } na ordem certa para o tipo. `i18n` = useI18n(). */
function buildFields(task, i18n) {
  const { t } = i18n;
  const rotulo = (key) => formatKey(key, t);
  const valor = (key, raw) => formatValue(key, raw, i18n);
  const isRegra = task.type === 'regrafw';
  const ordem = isRegra ? ORDEM_REGRA : ORDEM_OBJETO;
  const usados = new Set();
  const fields = [];

  const push = (key, label, value, extra = {}) => {
    usados.add(key);
    if (vazio(value)) return;
    fields.push({ key, label, value, ...extra });
  };

  for (const key of ordem) {
    const raw = task[key];
    if (key === 'nat') {
      usados.add('nat');
      // NAT só faz sentido (e só entra no script) quando a ação é accept.
      if (isRegra && isAccept(task.acao) && raw !== undefined) push('nat', rotulo('nat'), natDaRegra(task, valor, t));
      continue;
    }
    if (key === 'natInfo') {
      if (task.type === 'vip' || task.type === 'ippool') fields.push(...camposDeNat(task.type, raw, t));
      continue;
    }
    if (key === 'log_trafego') {
      usados.add(key);
      if (isRegra && (raw === 'all' || raw === 'utm')) {
        push(
          key,
          t('tarefas.detalhe.log'),
          t(raw === 'all' ? 'tarefas.detalhe.logTodo' : 'tarefas.detalhe.logSeguranca')
        );
      }
      continue;
    }
    if (key === 'habilitada') {
      usados.add(key);
      if (isRegra && typeof raw === 'boolean') {
        push(
          key,
          t('tarefas.detalhe.statusRegra'),
          t(raw ? 'tarefas.detalhe.habilitada' : 'tarefas.detalhe.desabilitada')
        );
      }
      continue;
    }
    if (key === 'ip' && task.type === 'ip') {
      // IP + máscara num campo só: 10.0.0.0/24
      usados.add('mascara');
      const mascara = valor('mascara', task.mascara);
      push('ip', t('tarefas.detalhe.endereco'), vazio(raw) ? '' : `${raw}${mascara}`, { mono: true });
      continue;
    }
    if (key === 'mascara' && usados.has('mascara')) continue;
    if (key === 'perfis') {
      usados.add(key);
      if (isRegra) fields.push(...camposDosPerfis(raw, t));
      continue;
    }
    if (key === 'protocolo' || key === 'porta') {
      // Serviço (T0 fase 3): protocolo + portas/tipo ICMP/número num bloco só (só aparece no tipo servico).
      if (key === 'protocolo' && task.type === 'servico') fields.push(...camposDoServico(task, t));
      usados.add(key);
      continue;
    }
    if (key === 'membros' && task.type === 'mac') {
      // MAC (T0 fase 3): `membros` guarda os endereços MAC.
      usados.add(key);
      const items = splitList(raw);
      if (items.length) {
        fields.push({ key, label: t('tarefas.detalheObjeto.macs'), value: items, list: true, wide: items.length > 3 });
      }
      continue;
    }
    if (LISTAS.has(key)) {
      usados.add(key);
      const items = splitList(raw);
      if (items.length) fields.push({ key, label: rotulo(key), value: items, list: true, wide: items.length > 3 });
      continue;
    }
    push(key, rotulo(key), valor(key, raw), {
      wide: LARGURA_TOTAL.has(key),
      mono: ['interface_origem', 'interface_destino', 'fqdn', 'ip'].includes(key),
    });
  }

  // 025: o selo "Criada com IA" e, abaixo dele, o que o cliente escreveu no Pedir com IA. Sempre texto puro.
  push('iaPedido', t('tarefas.detalhe.pedidoOriginal'), task.iaPedido, {
    wide: true,
    selo: <SeloIa task={task} />,
  });

  // Qualquer outro campo não previsto vai no fim (sem perder informação).
  for (const [key, raw] of Object.entries(task)) {
    if (OCULTOS.has(key) || usados.has(key) || vazio(raw) || typeof raw === 'object') continue;
    push(key, rotulo(key), valor(key, raw));
  }

  return fields;
}

function Field({ field }) {
  return (
    <div className={cn('min-w-0 space-y-1', field.wide && 'sm:col-span-2')}>
      <dt className="text-xs font-medium text-muted-foreground">
        {field.selo && <span className="mb-2 flex">{field.selo}</span>}
        {field.label}
      </dt>
      <dd className="m-0 text-sm text-foreground">
        {field.list ? (
          <ul className="flex flex-wrap gap-1.5">
            {field.value.map((item, i) => (
              <li
                key={`${item}-${i}`}
                className="max-w-full truncate rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-foreground"
                title={item}
              >
                {item}
              </li>
            ))}
          </ul>
        ) : (
          <span className={cn('break-words whitespace-pre-wrap', field.mono && 'font-mono text-[13px]')}>
            {field.value}
          </span>
        )}
      </dd>
    </div>
  );
}

/** Grade de campos do detalhe. */
function Campos({ campos }) {
  return (
    <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
      {campos.map((field) => (
        <Field key={field.key} field={field} />
      ))}
    </dl>
  );
}

function DetailSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-live="polite" className="space-y-6">
      <span className="sr-only">{t('tarefas.detalhe.carregando')}</span>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-4 w-full" />
          </div>
        ))}
      </div>
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

/**
 * Diálogo "Mudar status para <badge>": comentário opcional (obrigatório para aguardando_cliente), visto pelo outro lado na
 * conversa. `cliente` (014, Admin do cliente): o texto fala da administradora e cancelar vira uma confirmação explícita
 * ("Cancelar o chamado #N?"). A atualização continua otimista (lista, chips e detalhe mudam na hora); o diálogo fecha no sucesso e, se a API
 * falhar, tudo volta (toast do useAtualizarStatus) e o texto digitado continua aqui para tentar de novo.
 */
function MudarStatusConteudo({
  taskId,
  anterior,
  proximo,
  onClose,
  atualizar,
  cliente = false,
  numero,
  cascata,
  tipo,
}) {
  const { t } = useI18n();
  const base = useId();
  const ref = useRef(null);
  const [comentario, setComentario] = useState('');
  const [tentou, setTentou] = useState(false);
  const obrigatorio = proximo === 'aguardando_cliente';
  const faltando = obrigatorio && comentario.trim() === '';
  const salvando = atualizar.isPending;
  const cancelando = cliente && proximo === 'cancelado';
  // 021: cancelar leva junto os chamados que dependem deste (a lista vem do get, a mesma que o banco usa).
  const comCascata = proximo === 'cancelado' && (cascata?.length ?? 0) > 0;

  const confirmar = async (e) => {
    e?.preventDefault();
    if (salvando) return;
    if (faltando) {
      setTentou(true);
      ref.current?.focus();
      return;
    }
    try {
      await atualizar.mutateAsync({ taskId, status: proximo, anterior, comentario: comentario.trim() || undefined });
      onClose();
    } catch {
      // O toast e o rollback estão no useAtualizarStatus; o texto fica para tentar de novo.
    }
  };

  return (
    <form onSubmit={confirmar} noValidate className="grid gap-4">
      <DialogHeader>
        {cancelando ? (
          <>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              {t('tarefas.mudarStatus.cancelarTitulo', { numero: numero ? `#${numero}` : '' }).replace(/\s+\?$/, '?')}
            </DialogTitle>
            <DialogDescription>{t('tarefas.mudarStatus.cancelarTexto')}</DialogDescription>
          </>
        ) : (
          <>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              {t('tarefas.mudarStatus.titulo')}
              <StatusBadge status={proximo} />
            </DialogTitle>
            <DialogDescription>
              {t(cliente ? 'tarefas.mudarStatus.visivelCliente' : 'tarefas.mudarStatus.visivel')}
            </DialogDescription>
          </>
        )}
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor={`${base}-comentario`}>
          {t(obrigatorio ? 'tarefas.mudarStatus.comentarioObrigatorio' : 'tarefas.mudarStatus.comentario')}
        </Label>
        <Textarea
          ref={ref}
          id={`${base}-comentario`}
          value={comentario}
          maxLength={MAX_COMENTARIO}
          autoFocus
          onChange={(e) => setComentario(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) confirmar(e);
          }}
          aria-invalid={(tentou && faltando) || undefined}
          aria-describedby={`${base}-ajuda`}
          className="max-h-60 min-h-24"
        />
        <p
          id={`${base}-ajuda`}
          role={tentou && faltando ? 'alert' : undefined}
          className={cn('text-xs', tentou && faltando ? 'font-medium text-destructive' : 'text-muted-foreground')}
        >
          {tentou && faltando
            ? t('tarefas.mudarStatus.informeComentario')
            : obrigatorio
              ? t('tarefas.mudarStatus.ajudaAguardando')
              : t('tarefas.mudarStatus.atalho')}
        </p>
      </div>
      {comCascata && <AvisoDeCascata id={`${base}-cascata`} cascata={cascata} tipo={tipo} />}
      <DialogFooter>
        <Button type="button" variant="outline" className="h-11 sm:h-10" onClick={onClose} disabled={salvando}>
          {t(cancelando ? 'tarefas.mudarStatus.voltar' : 'app.cancelar')}
        </Button>
        <Button
          type="submit"
          variant={cancelando ? 'destructive' : 'default'}
          className="h-11 sm:h-10"
          disabled={salvando}
          aria-busy={salvando}
          aria-describedby={comCascata ? `${base}-cascata` : undefined}
        >
          {salvando && <Loader2 className="animate-spin" aria-hidden="true" />}
          {t(cancelando ? 'tarefas.mudarStatus.cancelarConfirmar' : 'tarefas.mudarStatus.confirmar')}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Select de status (Administradora e, desde a 014, o Admin do cliente). Escolher um status abre o diálogo de confirmação
 * com o comentário; cancelar deixa o Select no status atual (ele só muda quando o status da tarefa muda).
 * `cliente`: sem "Aguardando cliente" (é a administradora pedindo algo ao cliente); se o chamado já está nele, a opção
 * aparece só como o status atual (desabilitada).
 */
function StatusSelect({
  taskId,
  status,
  cliente = false,
  numero,
  semResponsavel = false,
  bloqueado = false,
  cascata,
  tipo,
}) {
  const { t } = useI18n();
  const atualizar = useAtualizarStatus();
  const [proximo, setProximo] = useState(null);
  const saving = atualizar.isPending && atualizar.variables?.taskId === taskId;

  const handleChange = (next) => {
    if (next === status) return;
    setProximo(next);
  };
  const fechar = () => {
    if (!atualizar.isPending) setProximo(null);
  };

  const conhecido = STATUS[status] ? status : undefined;
  const ajudaId = `status-${taskId}-sem-responsavel`;
  const bloqueadoId = `status-${taskId}-bloqueado`;
  const descritoPor = [semResponsavel && ajudaId, bloqueado && bloqueadoId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Label htmlFor={`status-${taskId}`} className="text-sm">
        {t('tarefas.detalhe.status')}
      </Label>
      {/* 015: o status só muda com um responsável definido (o servidor também recusa, 422 sem_responsavel). */}
      <Select value={conhecido ?? ''} onValueChange={handleChange} disabled={saving || semResponsavel}>
        <SelectTrigger
          id={`status-${taskId}`}
          className="h-11 min-w-48 sm:h-10"
          aria-busy={saving}
          aria-describedby={descritoPor}
        >
          <SelectValue placeholder={t('tarefas.detalhe.escolhaStatus')} />
        </SelectTrigger>
        <SelectContent position="popper">
          {STATUS_ORDEM.map((value) => {
            const soAdministradora = cliente && value === 'aguardando_cliente';
            if (soAdministradora && status !== value) return null;
            // T1 fase 2: bloqueado não conclui (o servidor recusa com 409 dependencia_pendente).
            const semConcluir = bloqueado && value === 'concluido' && status !== value;
            const s = STATUS[value];
            const Icon = s.icon;
            return (
              <SelectItem
                key={value}
                value={value}
                disabled={soAdministradora || semConcluir}
                aria-describedby={semConcluir ? bloqueadoId : undefined}
              >
                <span className={cn('size-2 rounded-full', s.dot)} aria-hidden="true" />
                <Icon className="size-4" aria-hidden="true" />
                {t(s.chave)}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
      {semResponsavel && (
        <p id={ajudaId} className="w-full text-xs text-muted-foreground">
          {t('tarefas.responsavel.antesDoStatus')}
        </p>
      )}
      {bloqueado && (
        <p id={bloqueadoId} className="w-full text-xs text-muted-foreground">
          {t('tarefas.dependencias.concluirBloqueado')}
        </p>
      )}
      {saving && (
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {t('tarefas.detalhe.salvando')}
        </span>
      )}

      <Dialog open={Boolean(proximo)} onOpenChange={(open) => !open && fechar()}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
          {proximo && (
            <MudarStatusConteudo
              key={proximo}
              taskId={taskId}
              anterior={status}
              proximo={proximo}
              onClose={fechar}
              atualizar={atualizar}
              cliente={cliente}
              numero={numero}
              cascata={cascata}
              tipo={tipo}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CabecalhoSkeleton() {
  return (
    <div className="grid gap-3" aria-hidden="true">
      <Skeleton className="h-3 w-32" />
      <Skeleton className="h-6 w-3/4" />
      <Skeleton className="h-5 w-48" />
    </div>
  );
}

/**
 * Detalhe da tarefa. Painel lateral de 560px em ≥ md; de baixo e em tela cheia no celular.
 * `task` é o resumo da lista: entra como placeholderData de useTarefa, então o cabeçalho aparece na hora
 * e os campos (e o script, para a Pai) completam quando o detalhe chega. Com o detalhe em cache (prefetch
 * ao passar o mouse na linha), abre completo e sem requisição. Aberto pela URL (?chamado=<id>) sem a linha na
 * lista, `task` é só `{ id }` e o cabeçalho fica em skeleton até o detalhe chegar.
 *
 * Duas abas: Detalhes (status, campos e script) e Conversa (linha do tempo e compositor). `aba`/`onAba` vêm da URL
 * (?aba=conversa). `onNaoEncontrada`: o chamado não existe ou é de outra empresa (404).
 */
export function TaskDetailSheet({ task, role, open, onOpenChange, aba, onAba, onNaoEncontrada }) {
  const i18n = useI18n();
  const { t, locale } = i18n;
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const taskId = task?.id;
  const detalhe = useTarefa(taskId, task?.nome !== undefined ? task : undefined, { enabled: open });

  const temDetalhe = detalhe.data !== undefined && !detalhe.isPlaceholderData;
  const state =
    taskId === undefined || taskId === null ? 'idle' : temDetalhe ? 'ready' : detalhe.isError ? 'error' : 'loading';
  const error = detalhe.error?.message || t('app.erros.buscarTarefa');
  const load = () => detalhe.refetch();

  const naoEncontrada = open && detalhe.isError && detalhe.error?.status === 404;
  useEffect(() => {
    if (naoEncontrada) onNaoEncontrada?.(detalhe.error);
  }, [naoEncontrada, onNaoEncontrada, detalhe.error]);

  // Resumo da lista + detalhe. O status otimista está nos dois caches (lista e detalhe).
  const merged = { ...(task ?? {}), ...(temDetalhe ? detalhe.data : {}) };
  const semResumo = merged.nome === undefined && merged.type === undefined;

  const tipo = getTipo(merged.type);
  const isPai = role === 'pai';
  // 014: o Admin do cliente vê o script e muda o status; o Analista do cliente só lê.
  const { isAdmin } = useAuth();
  const clienteAdmin = !isPai && isAdmin;
  const podeMudarStatus = isPai || clienteAdmin;
  const comVpn = state === 'ready' && merged.type === 'vpn' && Boolean(merged.vpnInfo);
  const fields = state === 'ready' && !comVpn ? buildFields(merged, i18n) : [];
  const ativa = ABAS_DETALHE.includes(aba) ? aba : 'detalhes';
  const numero = merged.numero ? `#${merged.numero}` : null;
  // T1 fase 2: depende de chamado de objeto não concluído (o servidor não manda o script).
  const bloqueado = estaBloqueado(merged);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isDesktop ? 'right' : 'bottom'}
        className={cn('gap-0 p-0', isDesktop ? 'w-full sm:max-w-[560px]' : 'h-svh max-h-svh')}
      >
        <SheetHeader className="gap-3 border-b p-4 pr-12 sm:p-6 sm:pr-14">
          {semResumo ? (
            <>
              <SheetTitle className="sr-only">{t('tarefas.detalhe.carregando')}</SheetTitle>
              <SheetDescription className="sr-only">{t('tarefas.detalhe.carregando')}</SheetDescription>
              <CabecalhoSkeleton />
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <TipoIcon type={merged.type} />
                <span>{rotuloTipo(t, tipo)}</span>
                {numero && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{numero}</span>
                  </>
                )}
              </div>
              <SheetTitle className="text-lg leading-snug break-words">{merged.nome || t('app.semNome')}</SheetTitle>
              <SheetDescription asChild>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
                  <StatusBadge status={merged.status} />
                  {merged.created_at && (
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarClock className="size-4" aria-hidden="true" />
                      {formatDate(merged.created_at, locale)}
                    </span>
                  )}
                  {merged.localidade && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="size-4" aria-hidden="true" />
                      {merged.localidade}
                    </span>
                  )}
                  {isPai && merged.empresa_origem && (
                    <span className="inline-flex items-center gap-1.5">
                      <Building2 className="size-4" aria-hidden="true" />
                      {merged.empresa_origem}
                    </span>
                  )}
                  {merged.autorNome && (
                    <span className="inline-flex items-center gap-1.5">
                      <UserRound className="size-4" aria-hidden="true" />
                      {t('tarefas.detalhe.abertoPor', { nome: merged.autorNome })}
                    </span>
                  )}
                </div>
              </SheetDescription>
            </>
          )}
        </SheetHeader>

        <Tabs value={ativa} onValueChange={onAba} className="flex min-h-0 flex-1 flex-col gap-0">
          <div className="border-b px-4 py-2 sm:px-6">
            <TabsList className="grid h-11 w-full grid-cols-2 sm:h-9">
              <TabsTrigger value="detalhes" className="min-w-0 px-2">
                <FileText aria-hidden="true" />
                <span className="truncate">{t('tarefas.detalhe.abas.detalhes')}</span>
              </TabsTrigger>
              <TabsTrigger value="conversa" className="min-w-0 px-2">
                <MessagesSquare aria-hidden="true" />
                <span className="truncate">{t('tarefas.detalhe.abas.conversa')}</span>
                {merged.naoLida && ativa !== 'conversa' && (
                  <>
                    <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                    <span className="sr-only">{t('tarefas.detalhe.conversaNaoLida')}</span>
                  </>
                )}
              </TabsTrigger>
            </TabsList>
          </div>

          {/* VPN: a aba fica montada (escondida) para a chave digitada não sumir ao abrir a Conversa. */}
          <TabsContent
            value="detalhes"
            forceMount={merged.type === 'vpn' || undefined}
            className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4 data-[state=inactive]:hidden sm:p-6"
          >
            {state === 'ready' && <AvisoDeDependencias task={merged} />}
            {taskId !== undefined && !semResumo && (
              <section
                aria-label={t(podeMudarStatus ? 'tarefas.detalhe.alterarStatus' : 'tarefas.responsavel.titulo')}
                className="space-y-4 rounded-lg border bg-muted/40 p-3"
              >
                {/* 015: Administradora (Admin e Analista) e Admin do cliente definem; o Analista do cliente só vê.
                    Vem antes do status: sem responsável, o status não muda. */}
                <ResponsavelCampo
                  taskId={taskId}
                  responsavel={merged.responsavel ?? null}
                  podeDefinir={podeMudarStatus}
                  meuLado={isPai ? 'administradora' : 'cliente'}
                  empresaOutroLado={isPai ? merged.empresa_origem : merged.empresa_destino}
                />
                {podeMudarStatus && (
                  <StatusSelect
                    taskId={taskId}
                    status={merged.status}
                    cliente={clienteAdmin}
                    numero={merged.numero}
                    semResponsavel={!merged.responsavel}
                    bloqueado={bloqueado}
                    cascata={merged.cascata}
                    tipo={merged.type}
                  />
                )}
              </section>
            )}

            {state === 'loading' && <DetailSkeleton />}

            {state === 'error' && (
              <div role="alert" className="flex flex-col items-start gap-3 rounded-lg bg-destructive/10 p-4 text-sm">
                <p className="flex items-start gap-2 text-destructive">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {error}
                </p>
                <Button variant="outline" className="h-10" onClick={load}>
                  <RotateCw aria-hidden="true" />
                  {t('app.tentarDeNovo')}
                </Button>
              </div>
            )}

            {state === 'ready' && (
              <>
                <section aria-labelledby="detalhe-campos">
                  <h3 id="detalhe-campos" className="sr-only">
                    {t('tarefas.detalhe.campos')}
                  </h3>
                  {comVpn ? (
                    <div className="space-y-5">
                      {gruposDaVpn(merged, t).map((grupo) => (
                        <section key={grupo.chave} aria-labelledby={`detalhe-vpn-${grupo.chave}`} className="space-y-3">
                          <h4 id={`detalhe-vpn-${grupo.chave}`} className="border-b pb-1.5 text-sm font-semibold">
                            {grupo.titulo}
                          </h4>
                          <Campos campos={grupo.campos} />
                        </section>
                      ))}
                    </div>
                  ) : fields.length ? (
                    <Campos campos={fields} />
                  ) : (
                    <p className="text-sm text-muted-foreground">{t('tarefas.detalhe.nenhumDetalhe')}</p>
                  )}
                </section>

                {(isPai || clienteAdmin) && (bloqueado || !vazio(merged.script)) && (
                  <section aria-labelledby="detalhe-script" className="space-y-2">
                    <h3 id="detalhe-script" className="text-sm font-semibold">
                      {t('tarefas.detalhe.script')}
                    </h3>
                    {clienteAdmin && (
                      <p className="text-xs text-muted-foreground">{t('tarefas.detalhe.scriptCliente')}</p>
                    )}
                    {bloqueado ? (
                      <ScriptBloqueado />
                    ) : merged.type === 'vpn' ? (
                      // key: trocar de chamado apaga a chave. Fechar o painel desmonta tudo.
                      <ScriptDaVpn key={taskId} script={merged.script} formato={merged.script_formato} />
                    ) : (
                      <ScriptBlock script={merged.script} formato={merged.script_formato} />
                    )}
                  </section>
                )}

                {comVpn && <ParametrosPeer info={merged.vpnInfo} />}

                <ListaDeChamados
                  id="detalhe-dependencias"
                  titulo={t('tarefas.dependencias.listaDependencias')}
                  itens={merged.dependencias}
                />
                <ListaDeChamados
                  id="detalhe-dependentes"
                  titulo={t('tarefas.dependencias.listaDependentes')}
                  ajuda={t('tarefas.dependencias.listaDependentesAjuda')}
                  itens={merged.dependentes}
                />
              </>
            )}
          </TabsContent>

          <TabsContent value="conversa" className="flex min-h-0 flex-1 flex-col">
            {taskId !== undefined && taskId !== null && !naoEncontrada && (
              <Conversa
                key={taskId}
                taskId={taskId}
                createdAt={merged.created_at}
                naoLida={Boolean(merged.naoLida)}
                isPai={isPai}
                nomes={{
                  cliente: merged.empresa_origem,
                  administradora: merged.empresa_destino,
                  abertoPor: merged.autorNome || null,
                }}
                ativa={open && ativa === 'conversa'}
              />
            )}
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
