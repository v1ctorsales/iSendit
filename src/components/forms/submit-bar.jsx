import { Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

/**
 * Barra presa ao rodapé da área de conteúdo. É `sticky` dentro do <main> do AppShell,
 * então começa depois da sidebar em qualquer largura sem precisar saber se ela está recolhida.
 * Deve ser o último filho de um contêiner flex em coluna que ocupa a altura toda (o <form> da página).
 *
 * - summary: texto curto à esquerda (ex.: "port1 → port2 · 3 objetos · 2 portas · Permitir").
 * - missing: lista do que falta; quando houver, aparece no lugar do resumo.
 * - width: mesma largura máxima do PageContainer da página.
 * O botão não fica desabilitado por campo faltando: o clique mostra os erros nos campos.
 * - disabled: bloqueia o envio por um motivo que não é de campo (ex.: localidade com o inventário desatualizado, T0).
 */
export function SubmitBar({
  summary,
  missing = [],
  submitting = false,
  disabled = false,
  label,
  form,
  width = 'max-w-5xl',
}) {
  const { t } = useI18n();
  const hasMissing = missing.length > 0;
  return (
    <div className="sticky bottom-0 z-20 mt-auto border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className={cn('mx-auto flex w-full items-center gap-3 px-4 py-3 sm:px-6 lg:px-8', width)}>
        <p className={cn('min-w-0 flex-1 text-sm', hasMissing ? 'text-muted-foreground' : 'text-foreground')}>
          {hasMissing ? (
            <>
              <span className="font-medium text-destructive">{t('formularios.falta')}</span>
              {missing.join(', ')}
            </>
          ) : (
            <span className="line-clamp-2 break-words">{summary}</span>
          )}
        </p>
        <Button type="submit" form={form} size="lg" disabled={submitting || disabled} className="shrink-0">
          {submitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
          {submitting ? t('formularios.enviando') : (label ?? t('formularios.enviar'))}
        </Button>
      </div>
    </div>
  );
}
