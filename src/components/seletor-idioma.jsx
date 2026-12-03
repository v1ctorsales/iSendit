import { Languages } from 'lucide-react';
import { useI18n } from '@/i18n';
import { IDIOMAS } from '@/i18n/traduzir';
import { cn } from '@/lib/utils';

/**
 * Troca só o idioma (a moeda continua pela região). Cada opção é um botão com `aria-pressed`,
 * nomeado no próprio idioma ("Português", "English") e com `lang` certo para o leitor de tela.
 *
 * `variante`:
 * - 'compacto': ícone + "PT / EN" (cabeçalho do site, menu do celular, Login e Reset);
 * - 'texto': "Idioma: Português · English" (rodapé).
 */
export function SeletorIdioma({ variante = 'compacto', className }) {
  const { idioma, setIdioma, t } = useI18n();
  const nomes = t('comum.idioma.nomes');
  const siglas = t('comum.idioma.siglas');

  if (variante === 'texto') {
    return (
      <div
        role="group"
        aria-label={t('comum.idioma.rotulo')}
        className={cn('flex flex-wrap items-center gap-1', className)}
      >
        <Languages className="size-4" aria-hidden="true" />
        <span aria-hidden="true">{t('comum.idioma.rotulo')}:</span>
        {IDIOMAS.map((codigo, i) => (
          <span key={codigo} className="inline-flex items-center gap-1">
            {i > 0 && <span aria-hidden="true">·</span>}
            <button
              type="button"
              lang={codigo}
              aria-pressed={idioma === codigo}
              onClick={() => setIdioma(codigo)}
              className={cn(
                'rounded-sm underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50',
                idioma === codigo && 'font-semibold text-foreground'
              )}
            >
              {nomes[codigo]}
            </button>
          </span>
        ))}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={t('comum.idioma.rotulo')}
      className={cn('flex h-10 items-center gap-0.5 rounded-md text-sm text-muted-foreground', className)}
    >
      <Languages className="mx-1 size-4 shrink-0" aria-hidden="true" />
      {IDIOMAS.map((codigo, i) => (
        <span key={codigo} className="inline-flex items-center">
          {i > 0 && (
            <span aria-hidden="true" className="text-muted-foreground/60">
              /
            </span>
          )}
          <button
            type="button"
            lang={codigo}
            aria-pressed={idioma === codigo}
            onClick={() => setIdioma(codigo)}
            className={cn(
              'inline-flex h-10 min-w-9 items-center justify-center rounded-md px-1.5 font-medium outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
              idioma === codigo && 'text-foreground underline decoration-brand-solid decoration-2 underline-offset-4'
            )}
          >
            <span aria-hidden="true">{siglas[codigo]}</span>
            <span className="sr-only">{nomes[codigo]}</span>
          </button>
        </span>
      ))}
    </div>
  );
}
