import { useState } from 'react';
import { FileUp, MapPin, Upload } from 'lucide-react';
import { FormSection, InlineError } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useLocalidades } from '@/features/rede/hooks';
import { useI18n } from '@/i18n';
import { ComoExportar, ImportarDialog } from './importar-dialog';

export function ImportarTab() {
  const { t } = useI18n();
  const { data, loading, error, reload } = useLocalidades();
  // A localidade fica guardada ao fechar, para o título não sumir durante a animação.
  const [alvo, setAlvo] = useState('');
  const [open, setOpen] = useState(false);

  return (
    <FormSection
      title={t('configuracoes.importar.titulo')}
      icon={FileUp}
      description={t('configuracoes.importar.descricao')}
    >
      <ComoExportar />

      {error ? (
        <InlineError message={error} onRetry={reload} />
      ) : loading ? (
        <ul
          className="grid gap-3 sm:grid-cols-2"
          aria-busy="true"
          aria-label={t('configuracoes.importar.carregandoLocalidades')}
        >
          {[0, 1].map((i) => (
            <li key={i} className="flex items-center gap-3 rounded-lg border p-3">
              <Skeleton className="size-9" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-9 w-28" />
            </li>
          ))}
        </ul>
      ) : data.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          {t('configuracoes.importar.semLocalidades')}
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {data.map(({ nome }) => (
            <li key={nome} className="flex min-w-0 items-center gap-3 rounded-lg border bg-card p-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-secondary text-secondary-foreground">
                <MapPin className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 text-sm font-medium break-words">{nome}</span>
              <Button
                type="button"
                variant="outline"
                className="h-10"
                onClick={() => {
                  setAlvo(nome);
                  setOpen(true);
                }}
                aria-label={t('configuracoes.importar.importarPara', { localidade: nome })}
              >
                <Upload aria-hidden="true" />
                <span className="sm:hidden">{t('configuracoes.importar.importar')}</span>
                <span className="max-sm:hidden">{t('configuracoes.importar.importarConfig')}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}

      <ImportarDialog localidade={alvo} open={open} onOpenChange={setOpen} />
    </FormSection>
  );
}
