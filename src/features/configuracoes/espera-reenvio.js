import { useEffect, useState } from 'react';

/** Mesmo intervalo do servidor entre dois convites (INTERVALO_REENVIO_S). */
export const INTERVALO_REENVIO_S = 60;

const segundosRestantes = (enviadoEm, agora) => {
  if (!enviadoEm) return 0;
  const passou = (agora - new Date(enviadoEm).getTime()) / 1000;
  return Math.max(0, Math.ceil(INTERVALO_REENVIO_S - passou));
};

/**
 * Contagem regressiva do "Reenviar convite" (cliente ou usuário): pelo último envio e pelo 429 do servidor
 * (`segundos`). Devolve `{ restante, esperar(segundos) }`.
 */
export function useEspera(enviadoEm) {
  const [agora, setAgora] = useState(() => Date.now());
  const [ate, setAte] = useState(0);
  const restante = Math.max(segundosRestantes(enviadoEm, agora), Math.ceil((ate - agora) / 1000), 0);
  useEffect(() => {
    if (restante <= 0) return undefined;
    const id = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(id);
  }, [restante]);
  return { restante, esperar: (s) => setAte(Date.now() + s * 1000) };
}
