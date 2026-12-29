import { MapPin } from 'lucide-react';
import { useI18n } from '@/i18n';

/** Localidade só para leitura: painel Novo objeto (a da tela que o abriu) e Pedir com IA (a do topo da página). */
export function LocalidadeFixa({ id, localidade, ajuda }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-2">
      <span className="text-sm font-medium">{t('formularios.localidade')}</span>
      <p
        id={id}
        tabIndex={-1}
        className="flex min-h-10 items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm [overflow-wrap:anywhere] outline-none"
        aria-describedby={`${id}-ajuda`}
      >
        <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        {localidade}
      </p>
      <p id={`${id}-ajuda`} className="text-xs text-muted-foreground">
        {ajuda}
      </p>
    </div>
  );
}
