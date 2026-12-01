import { useEffect, useState } from 'react';
import { Building2, CalendarClock, Loader2, MapPin, RotateCw, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
import { fetchTaskDetail, updateTaskStatus } from '../api';
import { getStatus, getTipo, STATUS, STATUS_ORDEM } from '../constants';
import { formatDate, formatKey, formatValue, isAccept, splitList } from '../format';
import { ScriptBlock } from './script-block';
import { StatusBadge, TipoIcon } from './status-badge';

/** Campos que nunca aparecem na grade (internos ou já no cabeçalho). */
const OCULTOS = new Set([
  'id',
  'autor',
  'status',
  'script',
  'nome',
  'type',
  'created_at',
  'empresa_origem',
  'empresa_destino',
  'empresa_origem_uuid',
  'empresa_destino_uuid',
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
  'descricao',
  'observacao',
];
const ORDEM_OBJETO = ['localidade', 'ip', 'mascara', 'fqdn', 'membros', 'descricao', 'observacao'];

const vazio = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

/** Monta a lista de campos { key, label, value, list?, wide? } na ordem certa para o tipo. */
function buildFields(task) {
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
      if (isRegra && isAccept(task.acao) && !vazio(raw)) push('nat', formatKey('nat'), formatValue('nat', raw));
      continue;
    }
    if (key === 'ip' && task.type === 'ip') {
      // IP + máscara num campo só: 10.0.0.0/24
      usados.add('mascara');
      const mascara = formatValue('mascara', task.mascara);
      push('ip', 'Endereço', vazio(raw) ? '' : `${raw}${mascara}`, { mono: true });
      continue;
    }
    if (key === 'mascara' && usados.has('mascara')) continue;
    if (LISTAS.has(key)) {
      usados.add(key);
      const items = splitList(raw);
      if (items.length) fields.push({ key, label: formatKey(key), value: items, list: true, wide: items.length > 3 });
      continue;
    }
    push(key, formatKey(key), formatValue(key, raw), {
      wide: LARGURA_TOTAL.has(key),
      mono: ['interface_origem', 'interface_destino', 'fqdn', 'ip'].includes(key),
    });
  }

  // Qualquer outro campo não previsto vai no fim (sem perder informação).
  for (const [key, raw] of Object.entries(task)) {
    if (OCULTOS.has(key) || usados.has(key) || vazio(raw) || typeof raw === 'object') continue;
    push(key, formatKey(key), formatValue(key, raw));
  }

  return fields;
}

function Field({ field }) {
  return (
    <div className={cn('min-w-0 space-y-1', field.wide && 'sm:col-span-2')}>
      <dt className="text-xs font-medium text-muted-foreground">{field.label}</dt>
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

function DetailSkeleton() {
  return (
    <div role="status" aria-live="polite" className="space-y-6">
      <span className="sr-only">Carregando detalhes…</span>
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

function StatusSelect({ taskId, status, onChanged }) {
  const [saving, setSaving] = useState(false);

  const handleChange = async (next) => {
    if (next === status) return;
    setSaving(true);
    try {
      await updateTaskStatus({ taskId, status: next });
      onChanged(next);
      toast.success(`Status alterado para “${getStatus(next).label}”`);
    } catch (error) {
      console.error('Erro ao atualizar o status:', error);
      toast.error(error.message || 'Erro ao atualizar o status da tarefa');
    } finally {
      setSaving(false);
    }
  };

  const conhecido = STATUS[status] ? status : undefined;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Label htmlFor={`status-${taskId}`} className="text-sm">
        Status
      </Label>
      <Select value={conhecido ?? ''} onValueChange={handleChange} disabled={saving}>
        <SelectTrigger id={`status-${taskId}`} className="h-10 min-w-48" aria-busy={saving}>
          <SelectValue placeholder="Escolha o status" />
        </SelectTrigger>
        <SelectContent position="popper">
          {STATUS_ORDEM.map((value) => {
            const s = STATUS[value];
            const Icon = s.icon;
            return (
              <SelectItem key={value} value={value}>
                <span className={cn('size-2 rounded-full', s.dot)} aria-hidden="true" />
                <Icon className="size-4" aria-hidden="true" />
                {s.label}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
      {saving && (
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Salvando…
        </span>
      )}
    </div>
  );
}

/**
 * Detalhe da tarefa. Painel lateral de 560px em ≥ md; de baixo e em tela cheia no celular.
 * `task` é o resumo da lista; os detalhes completos são buscados ao abrir.
 */
export function TaskDetailSheet({ task, role, uuid, open, onOpenChange, onStatusChanged }) {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const taskId = task?.id;
  // Cada abertura (e cada "Tentar de novo") é uma nova busca: `attempt` entra na chave.
  const [attempt, setAttempt] = useState(0);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setAttempt((n) => n + 1);
  }
  const key = open && taskId !== undefined && taskId !== null ? `${taskId}#${attempt}` : null;
  // `result.key` diz a que busca o resultado se refere; enquanto não bate com `key`, está carregando.
  const [result, setResult] = useState({ key: null, detail: null, error: '' });

  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    fetchTaskDetail({ role, uuid, taskId })
      .then((data) => {
        if (!cancelled) setResult({ key, detail: data, error: '' });
      })
      .catch((err) => {
        console.error('Erro ao buscar detalhes da tarefa:', err);
        if (!cancelled) setResult({ key, detail: null, error: err.message || 'Erro ao buscar os detalhes da tarefa' });
      });
    return () => {
      cancelled = true;
    };
  }, [key, role, uuid, taskId]);

  const state = !key ? 'idle' : result.key !== key ? 'loading' : result.error ? 'error' : 'ready';
  const detail = result.detail;
  const error = result.error;
  const load = () => setAttempt((n) => n + 1);

  // Mescla o resumo da lista com o detalhe (o status mais novo fica no resumo também).
  const merged = { ...(task ?? {}), ...(detail && detail.id === taskId ? detail : {}) };
  if (task?.status) merged.status = task.status;

  const tipo = getTipo(merged.type);
  const isPai = role === 'pai';
  const fields = state === 'ready' ? buildFields(merged) : [];

  const handleStatusChanged = (status) => {
    setResult((r) => (r.detail ? { ...r, detail: { ...r.detail, status } } : r));
    onStatusChanged?.(taskId, status);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isDesktop ? 'right' : 'bottom'}
        className={cn(
          'gap-0 p-0',
          isDesktop ? 'w-full sm:max-w-[560px]' : 'h-svh max-h-svh'
        )}
      >
        <SheetHeader className="gap-3 border-b p-4 pr-12 sm:p-6 sm:pr-14">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <TipoIcon type={merged.type} />
            <span>{tipo.label}</span>
          </div>
          <SheetTitle className="text-lg leading-snug break-words">{merged.nome || 'Sem nome'}</SheetTitle>
          <SheetDescription asChild>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
              <StatusBadge status={merged.status} />
              {merged.created_at && (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarClock className="size-4" aria-hidden="true" />
                  {formatDate(merged.created_at)}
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
            </div>
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-6">
          {isPai && taskId !== undefined && (
            <section aria-label="Alterar status" className="rounded-lg border bg-muted/40 p-3">
              <StatusSelect taskId={taskId} status={merged.status} onChanged={handleStatusChanged} />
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
                Tentar de novo
              </Button>
            </div>
          )}

          {state === 'ready' && (
            <>
              <section aria-labelledby="detalhe-campos">
                <h3 id="detalhe-campos" className="sr-only">
                  Campos da tarefa
                </h3>
                {fields.length ? (
                  <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
                    {fields.map((field) => (
                      <Field key={field.key} field={field} />
                    ))}
                  </dl>
                ) : (
                  <p className="text-sm text-muted-foreground">Nenhum detalhe adicional.</p>
                )}
              </section>

              {isPai && !vazio(merged.script) && (
                <section aria-labelledby="detalhe-script" className="space-y-2">
                  <h3 id="detalhe-script" className="text-sm font-semibold">
                    Script FortiOS
                  </h3>
                  <ScriptBlock script={merged.script} />
                </section>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
