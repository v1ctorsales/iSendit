import { CheckCircle2, Clock, MailWarning } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { STATUS_CLIENTE } from '@/features/clientes/regras';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

const ESTILO = {
  ativo: { icon: CheckCircle2, className: 'border-success/40 bg-success/10 text-success' },
  pendente: { icon: Clock, className: 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200' },
  expirado: {
    icon: MailWarning,
    className: 'border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200',
  },
  nao_enviado: {
    icon: MailWarning,
    className: 'border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200',
  },
};

export function StatusCliente({ status, className }) {
  const { t } = useI18n();
  const estilo = ESTILO[status] ?? ESTILO.pendente;
  const Icon = estilo.icon;
  return (
    <Badge variant="outline" className={cn('font-normal', estilo.className, className)}>
      <Icon aria-hidden="true" />
      {t(`configuracoes.clientes.status.${STATUS_CLIENTE.includes(status) ? status : 'pendente'}`)}
    </Badge>
  );
}
