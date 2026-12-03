import { Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

/** Contêiner de largura do site (até 1200px) com paddings responsivos. */
export function Container({ className, children }) {
  return <div className={cn('mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8', className)}>{children}</div>;
}

/**
 * Seção do site: eyebrow + título (h2) + texto curto + conteúdo.
 * `id` vira âncora; `tone="muted"` dá o fundo alternado.
 */
export function Section({ id, eyebrow, title, description, tone, align = 'left', className, children }) {
  const headingId = id ? `${id}-titulo` : undefined;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn('scroll-mt-20 py-16 sm:py-20', tone === 'muted' && 'bg-muted/50', className)}
    >
      <Container>
        {(eyebrow || title || description) && (
          <div className={cn('mb-10 max-w-2xl space-y-3', align === 'center' && 'mx-auto text-center')}>
            {eyebrow && <p className="text-sm font-semibold tracking-wide text-brand-text uppercase">{eyebrow}</p>}
            {title && (
              <h2 id={headingId} className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
                {title}
              </h2>
            )}
            {description && <p className="text-base text-pretty text-muted-foreground">{description}</p>}
          </div>
        )}
        {children}
      </Container>
    </section>
  );
}

/** Selo para recurso que ainda não existe. */
export function EmBreveBadge({ className }) {
  const { t } = useI18n();
  return (
    <Badge variant="outline" className={cn('gap-1 border-dashed font-medium text-muted-foreground', className)}>
      <Clock className="size-3" aria-hidden="true" />
      {t('comum.emBreve')}
    </Badge>
  );
}
