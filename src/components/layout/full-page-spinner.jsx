import { Loader2 } from 'lucide-react';
import { useI18n } from '@/i18n';

export function FullPageSpinner({ label }) {
  const { t } = useI18n();
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-svh items-center justify-center bg-background text-muted-foreground"
    >
      <Loader2 className="size-8 animate-spin text-primary" aria-hidden="true" />
      <span className="sr-only">{label ?? t('comum.carregando')}</span>
    </div>
  );
}
