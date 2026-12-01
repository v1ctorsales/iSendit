import { useId } from 'react';
import logoSvg from '@/assets/brand/logo.svg?raw';
import markSvg from '@/assets/brand/logo-mark.svg?raw';
import logoAntigo from '@/img/isendit.webp';
import markAntigo from '@/img/isendit-icon.webp';
import { cn } from '@/lib/utils';

/**
 * Logo novo (SVG inline): o nome usa `currentColor`, então segue o tema pelo `text-*` do pai.
 * O id do gradiente é único por instância: com ids repetidos, uma cópia escondida
 * (display: none) faria as outras perderem o gradiente.
 */
function LogoNovo({ variant = 'full', className, title = 'iSendIt', decorative = false }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const raw = variant === 'mark' ? markSvg : logoSvg;
  const html = raw
    .replace(/isendit-(logo|mark)-g/g, `isendit-g-${uid}`)
    .replace(/ role="img" aria-label="iSendIt"/, '')
    .replace('<svg ', '<svg width="100%" height="100%" aria-hidden="true" focusable="false" ');

  return (
    <span
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : title}
      aria-hidden={decorative || undefined}
      className={cn('inline-block shrink-0', variant === 'mark' ? 'aspect-square' : 'aspect-[112.4/32]', className)}
      // Conteúdo estático do próprio repositório (import ?raw), não vem de usuário.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** Logo antigo (WebP). Fundo branco no escuro porque o desenho é roxo-escuro. */
function LogoAntigo({ variant = 'full', className, title = 'iSendIt', decorative = false }) {
  return (
    <img
      src={variant === 'mark' ? markAntigo : logoAntigo}
      alt={decorative ? '' : title}
      className={cn('w-auto', variant === 'full' && 'dark:rounded-md dark:bg-white/90 dark:px-1.5', className)}
    />
  );
}

/**
 * Logo usado em todo o app e no site.
 * Para voltar ao logo antigo, troque esta linha por: `export const Logo = LogoAntigo;`
 */
export const Logo = LogoNovo;

export { LogoNovo, LogoAntigo };
