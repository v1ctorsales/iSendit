import { useEffect, useState } from 'react';

/** O valor só muda depois de `atraso` ms sem mudanças (busca enquanto digita). */
export function useDebouncedValue(valor, atraso = 300) {
  const [atual, setAtual] = useState(valor);
  useEffect(() => {
    const id = setTimeout(() => setAtual(valor), atraso);
    return () => clearTimeout(id);
  }, [valor, atraso]);
  return atual;
}
