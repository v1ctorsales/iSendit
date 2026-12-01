import { cn } from '@/lib/utils';
import { getStatus, getTipo } from '../constants';

/** Status da tarefa: ícone + rótulo, cor pelo token --status-*. */
export function StatusBadge({ status, className }) {
  const s = getStatus(status);
  const Icon = s.icon;
  return (
    <span
      data-slot="status-badge"
      className={cn(
        'inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        s.badge,
        className
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {s.label}
    </span>
  );
}

/** Ícone do tipo de tarefa (regra/objeto). `withLabel` mostra o nome do tipo ao lado. */
export function TipoIcon({ type, withLabel = false, className }) {
  const t = getTipo(type);
  const Icon = t.icon;
  if (!withLabel) {
    return (
      <span className={cn('inline-flex', className)} title={t.label}>
        <Icon className={cn('size-4', t.cor)} aria-hidden="true" />
        <span className="sr-only">{t.label}</span>
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <Icon className={cn('size-4 shrink-0', t.cor)} aria-hidden="true" />
      <span>{t.label}</span>
    </span>
  );
}
