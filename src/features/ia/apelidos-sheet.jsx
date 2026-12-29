import { Loader2, Trash2 } from 'lucide-react';
import { InlineError } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useI18n } from '@/i18n';
import { useExcluirApelido } from './mutations';
import { useApelidosIa } from './queries';

/** Os apelidos da localidade: termo, objeto e excluir. Lembrar um novo é na conversa. */
export function ApelidosSheet({ aberto, onAberto, localidade }) {
  const { t } = useI18n();
  const apelidos = useApelidosIa(localidade, { enabled: aberto });
  const excluir = useExcluirApelido();
  const lista = apelidos.data ?? [];

  return (
    <Sheet open={aberto} onOpenChange={onAberto}>
      <SheetContent className="w-full gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b p-4 pr-12 sm:p-6 sm:pr-14">
          <SheetTitle className="[overflow-wrap:anywhere]">{t('ia.apelidos.titulo', { localidade })}</SheetTitle>
          <SheetDescription>{t('ia.apelidos.descricao')}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {apelidos.isPending ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
              {t('app.carregando')}
            </p>
          ) : apelidos.isError && !apelidos.data ? (
            <InlineError message={apelidos.error.message} onRetry={apelidos.refetch} />
          ) : !lista.length ? (
            <p className="text-sm text-muted-foreground">{t('ia.apelidos.vazio')}</p>
          ) : (
            <ul className="divide-y">
              {lista.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-3 first:pt-0">
                  <div className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
                    <p className="font-medium">{a.termo}</p>
                    <p className="text-muted-foreground">
                      {t(`ia.apelidos.tipos.${a.tipo}`)}: {a.alvo}
                    </p>
                    {!a.existe && (
                      <p className="text-xs text-amber-800 dark:text-amber-300">{t('ia.apelidos.sumiu')}</p>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11 shrink-0 sm:size-9"
                    aria-label={t('ia.apelidos.excluirAria', { termo: a.termo })}
                    disabled={excluir.isPending && excluir.variables?.id === a.id}
                    onClick={() => excluir.mutate({ localidade, id: a.id })}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
