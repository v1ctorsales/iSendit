import { cn } from '@/lib/utils';

/**
 * Contêiner padrão das páginas novas: largura máxima e paddings responsivos.
 * `size`: 'md' (720px, formulários) | 'lg' (1040px) | 'xl' (1280px, listas).
 */
export function PageContainer({ size = 'lg', className, children }) {
  return (
    <div
      className={cn(
        'mx-auto w-full px-4 py-6 sm:px-6 lg:px-8 lg:py-8',
        size === 'md' && 'max-w-3xl',
        size === 'lg' && 'max-w-5xl',
        size === 'xl' && 'max-w-7xl',
        className
      )}
    >
      {children}
    </div>
  );
}

/** Cabeçalho de página: título, descrição opcional e slot de ações (vai para baixo no celular). */
export function PageHeader({ title, description, actions, className }) {
  return (
    <header
      className={cn('mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between', className)}
    >
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
