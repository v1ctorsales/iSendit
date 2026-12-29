import { useEffect, useRef } from 'react';

/**
 * Avisa antes de perder a conversa: recarregar ou fechar (`beforeunload`) e os links do app (menu, atalhos). O botão voltar
 * do navegador não é coberto: o BrowserRouter não deixa bloquear a navegação.
 */
export function useAvisoAoSair(ativo, onSair) {
  const sair = useRef(onSair);
  useEffect(() => {
    sair.current = onSair;
  });
  useEffect(() => {
    if (!ativo) return undefined;
    const aoDescarregar = (e) => e.preventDefault();
    const aoClicar = (e) => {
      const link = e.target.closest?.('a[href]');
      if (!link || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      if (link.target === '_blank' || link.origin !== window.location.origin) return;
      if (link.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      sair.current(link.pathname + link.search + link.hash);
    };
    window.addEventListener('beforeunload', aoDescarregar);
    document.addEventListener('click', aoClicar, true);
    return () => {
      window.removeEventListener('beforeunload', aoDescarregar);
      document.removeEventListener('click', aoClicar, true);
    };
  }, [ativo]);
}
