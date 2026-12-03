import { cn } from '@/lib/utils';
import { useI18n } from '@/i18n';
import { getStatus, getTipo, rotuloTipo } from '../constants';

/** Status da tarefa: ícone + rótulo, cor pelo token --status-*. */
export function StatusBadge({ status, className }) {
  const { t } = useI18n();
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
      {t(s.chave)}
    </span>
  );
}

/** Ícone do tipo de tarefa (regra/objeto). `withLabel` mostra o nome do tipo ao lado. */
export function TipoIcon({ type, withLabel = false, className }) {
  const { t } = useI18n();
  const tipo = getTipo(type);
  const label = rotuloTipo(t, tipo);
  const Icon = tipo.icon;
  if (!withLabel) {
    return (
      <span className={cn('inline-flex', className)} title={label}>
        <Icon className={cn('size-4', tipo.cor)} aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <Icon className={cn('size-4 shrink-0', tipo.cor)} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
