import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

/** Bolinha âmbar de "ative a verificação em duas etapas" (menu e aba Segurança), com o texto para leitor de tela. */
export function PontoPendente({ className }) {
  const { t } = useI18n();
  return (
    <>
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full bg-amber-500', className)} />
      <span className="sr-only">{t('app.nav.mfaPendente')}</span>
    </>
  );
}
