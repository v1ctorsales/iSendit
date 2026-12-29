import { useCallback, useEffect, useState } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';

/** A animação dura 300 ms (globals.css, `ia-painel` e `ia-abas`); se o evento de fim não vier, o tempo limite a encerra. */
const TEMPO_LIMITE = 500;
const ANIMACOES = ['ia-painel-abre', 'ia-painel-fecha', 'ia-abas-abre', 'ia-abas-fecha'];
const FECHADO = { tipo: null, fase: 'fechado', trocou: false };

/**
 * O formulário que entra ao lado da conversa: `{ tipo, fase, trocou }`, com `fase` = fechado | abrindo | aberto | fechando.
 * `tipo`: o que está na tela, inclusive enquanto sai. `trocou`: entrou no lugar de outro, sem mexer no painel. Com
 * `prefers-reduced-motion`, não há fase intermediária.
 */
export function usePainel() {
  const semMovimento = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [painel, setPainel] = useState(FECHADO);
  const { fase } = painel;

  const abrir = useCallback(
    (tipo) =>
      setPainel((p) => {
        const naTela = p.fase === 'aberto' || p.fase === 'abrindo';
        if (naTela) return p.tipo === tipo ? p : { ...p, tipo, trocou: true };
        return { tipo, fase: semMovimento ? 'aberto' : 'abrindo', trocou: false };
      }),
    [semMovimento]
  );
  const fechar = useCallback(
    () => setPainel((p) => (p.tipo && !semMovimento ? { ...p, fase: 'fechando' } : FECHADO)),
    [semMovimento]
  );
  const terminar = useCallback(
    () =>
      setPainel((p) => {
        if (p.fase === 'abrindo') return { ...p, fase: 'aberto' };
        return p.fase === 'fechando' ? FECHADO : p;
      }),
    []
  );

  useEffect(() => {
    if (fase !== 'abrindo' && fase !== 'fechando') return undefined;
    const limite = setTimeout(terminar, TEMPO_LIMITE);
    return () => clearTimeout(limite);
  }, [fase, terminar]);

  const onAnimationEnd = (e) => {
    if (ANIMACOES.includes(e.animationName)) terminar();
  };
  return { ...painel, aberto: fase === 'fechando' ? null : painel.tipo, abrir, fechar, onAnimationEnd };
}
