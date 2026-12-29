import { Sparkles, TriangleAlert } from 'lucide-react';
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
 * `realce`: acabou de ser preenchido pelo Pedir com IA. `aviso`: `{ texto, destacar }`, em âmbar abaixo do controle; não é
 * erro (`fieldIds` também o recebe).
 */
export function FormField({
  id,
  label,
  required,
  help,
  error,
  aviso,
  realce = false,
  labelFor = true,
  className,
  children,
}) {
  const focusChips = () => document.querySelector(`[data-chips-input="${id}"]`)?.focus();
  return (
    <div
      className={cn(
        'grid min-w-0 content-start gap-2',
        realce && 'rounded-md outline-2 outline-offset-4 outline-primary/60',
        aviso?.destacar && 'rounded-md outline-2 outline-offset-4 outline-amber-500/70',
        className
      )}
    >
      {labelFor ? (
        <Label htmlFor={id}>
          {label}
          {required && (
            <span className="text-destructive" aria-hidden="true">
              *
            </span>
          )}
          <Realce ativo={realce} />
        </Label>
      ) : (
        <Label asChild>
          <span onClick={focusChips} className="cursor-default" aria-hidden="true">
            {label}
            {required && <span className="text-destructive">*</span>}
            <Realce ativo={realce} />
          </span>
        </Label>
      )}
      {children}
      {aviso && (
        <p id={`${id}-aviso`} className="flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-300">
          <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          {aviso.texto}
        </p>
      )}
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

/** Selo breve "Preenchido" ao lado do rótulo de um campo que o Pedir com IA acabou de preencher. */
export function Realce({ ativo }) {
  const { t } = useI18n();
  if (!ativo) return null;
  return (
    <span className="ml-1 inline-flex items-center gap-1 rounded-sm bg-primary/10 px-1.5 text-xs font-medium text-brand-text motion-safe:animate-in motion-safe:fade-in">
      <Sparkles className="size-3" aria-hidden="true" />
      {t('formularios.preenchidoAgora')}
    </span>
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
