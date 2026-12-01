import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Classes dos botões do site. `primary` usa o roxo com contraste AA (brand-solid),
 * em vez do bg-primary do app (branco sobre #AD49E1 fica em 4,4:1).
 */
export function ctaClasses({ variant = 'primary', size = 'lg', className } = {}) {
  return cn(
    buttonVariants({ variant: variant === 'primary' ? 'default' : 'outline', size }),
    'h-11 px-5 text-[15px]',
    variant === 'primary' && 'bg-brand-solid text-white shadow-sm hover:bg-brand-solid-hover',
    variant === 'secondary' && 'bg-background',
    className
  );
}

/** Rota do contato com o interesse pré-selecionado. */
export const contatoCom = (interesse) => `/contato?interesse=${encodeURIComponent(interesse)}`;
