import { useEffect, useState } from 'react';

const MAX_TENTATIVAS = 20;

export const cortarNome = (texto, max) => texto.slice(0, max).replace(/_+$/, '');

/** A tentativa `n` do nome: a primeira sem sufixo, depois `_2`, `_3`…, sempre dentro de `max`. */
export function comTentativa(nome, n, max) {
  if (!nome || n < 2) return nome;
  const sufixo = `_${n}`;
  return cortarNome(nome, max - sufixo.length) + sufixo;
}

/**
 * Nome sugerido por código, enquanto a pessoa não escrever o dela. Em uso: `_2`, `_3`…
 * - tipo: do registro (ou null: nada a sugerir); formulario: o que o `useFormulario` dele devolve.
 */
export function useNomeSugerido(tipo, formulario) {
  const nome = tipo?.nome;
  const base = nome ? nome.sugerir(formulario) : '';
  const [tentativa, setTentativa] = useState({ base: '', n: 1 });
  const n = tentativa.base === base ? tentativa.n : 1;
  const sugestao = nome ? comTentativa(base, n, nome.max) : null;
  if (base && !formulario.form.nomeEditado && n < MAX_TENTATIVAS) {
    const emUso = nome.atual(formulario.form) === sugestao && nome.situacao(formulario).livre === false;
    if (emUso) setTentativa({ base, n: n + 1 });
  }
  const dispatch = formulario?.dispatch;
  useEffect(() => {
    if (sugestao !== null) dispatch?.({ type: 'sugerirNome', value: sugestao });
  }, [sugestao, dispatch]);
}
