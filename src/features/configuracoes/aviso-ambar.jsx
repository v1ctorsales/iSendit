import { TriangleAlert } from 'lucide-react';

/** Aviso âmbar com uma ação opcional à direita (abaixo, no celular). */
export function AvisoAmbar({ children, acao }) {
  return (
    <div
      role="status"
      className="flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 sm:flex-row sm:items-center sm:gap-3 dark:text-amber-200"
    >
      <span className="flex min-w-0 flex-1 items-start gap-2">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0">{children}</span>
      </span>
      {acao}
    </div>
  );
}
