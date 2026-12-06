import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

/** Bloco do formulário: Card com título, descrição curta e grade responsiva (1 coluna; 2 a partir de sm se `columns=2`). */
export function FormSection({ title, description, icon: Icon, columns = 1, className, contentClassName, children }) {
  return (
    <Card className={cn('gap-4 py-5', className)}>
      <CardHeader className="px-4 sm:px-6">
        <CardTitle className="flex items-center gap-2 text-base">
          {Icon && <Icon className="size-4 text-primary" aria-hidden="true" />}
          {title}
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className={cn('grid gap-4 px-4 sm:px-6', columns === 2 && 'sm:grid-cols-2', contentClassName)}>
        {children}
      </CardContent>
    </Card>
  );
}

/**
 * Label + controle + ajuda + erro.
 * `children` recebe o controle já pronto (passe a ele `aria-describedby={fieldIds(id, {help, error})}`).
 * `labelFor={false}` quando o controle não aceita o id (ChipsInput): o label vira um texto que
 * foca o campo ao ser clicado e o nome acessível vem do próprio controle.
 */
export function FormField({ id, label, required, help, error, labelFor = true, className, children }) {
  const focusChips = () => document.querySelector(`[data-chips-input="${id}"]`)?.focus();
  return (
    <div className={cn('grid min-w-0 content-start gap-2', className)}>
      {labelFor ? (
        <Label htmlFor={id}>
          {label}
          {required && (
            <span className="text-destructive" aria-hidden="true">
              *
            </span>
          )}
        </Label>
      ) : (
        <Label asChild>
          <span onClick={focusChips} className="cursor-default" aria-hidden="true">
            {label}
            {required && <span className="text-destructive">*</span>}
          </span>
        </Label>
      )}
      {children}
      {help && !error && (
        <p id={`${id}-ajuda`} className="text-xs text-muted-foreground">
          {help}
        </p>
      )}
      {error && (
        <p id={`${id}-erro`} aria-live="polite" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Erro de carregamento dentro do bloco (nunca a página inteira), com "Tentar de novo". */
export function InlineError({ message, onRetry }) {
  const { t } = useI18n();
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
    >
      <span className="min-w-0 flex-1">{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-sm px-1 font-medium underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {t('app.tentarDeNovo')}
        </button>
      )}
    </div>
  );
}
