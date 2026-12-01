import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * Faz o bloco aparecer com fade/slide ao entrar na tela.
 * O CSS (globals.css) só esconde/anima com prefers-reduced-motion: no-preference;
 * com movimento reduzido o conteúdo aparece direto. Sem IntersectionObserver, mostra tudo.
 */
export function Reveal({ as: Tag = 'div', className, children, ...props }) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (visible || !ref.current) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '0px 0px -10% 0px' }
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <Tag ref={ref} data-reveal={visible ? 'shown' : 'pending'} className={cn(className)} {...props}>
      {children}
    </Tag>
  );
}
