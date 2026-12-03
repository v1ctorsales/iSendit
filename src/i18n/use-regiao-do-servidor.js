import { useEffect } from 'react';
import { useI18n } from './nucleo';
import { regiaoJaConsultada } from './regiao';

/**
 * Pergunta ao servidor o país do visitante (account/regiao, header da Vercel), uma vez por sessão.
 * Usado só nas páginas públicas e no Login. Enquanto não responde, vale o palpite feito sem rede; `null`
 * (vercel dev) ou erro mantêm o palpite. Com ?regiao= na URL, nem chama.
 * A consulta (TanStack Query) fica num módulo carregado depois da primeira pintura: ver consultar-regiao.js.
 */
export function useRegiaoDoServidor() {
  const { aplicarPaisDaApi, fonteRegiao } = useI18n();
  const ativo = fonteRegiao !== 'url' && !regiaoJaConsultada();

  useEffect(() => {
    if (!ativo) return undefined;
    let cancelado = false;
    import('./consultar-regiao')
      .then(({ consultarRegiao }) => consultarRegiao())
      .then((pais) => {
        if (!cancelado) aplicarPaisDaApi(pais);
      })
      .catch(() => {
        // Sem resposta: fica o palpite (fuso e idiomas do navegador).
      });
    return () => {
      cancelado = true;
    };
  }, [ativo, aplicarPaisDaApi]);
}
