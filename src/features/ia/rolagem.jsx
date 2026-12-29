import { useEffect, useLayoutEffect, useRef } from 'react';

const ultimaDe = (el) => el.querySelector('[role="log"] > li:last-child');
const aoComecoDaUltima = (el) => {
  const ultima = ultimaDe(el);
  if (ultima) el.scrollTop = ultima.offsetTop - 16;
};

/**
 * Área rolável da conversa. Mensagem nova: mostra o começo dela (uma resposta longa não rola até o fim). Próximo passo novo
 * na mesma mensagem: vai até ele, no fim, se a pessoa já estava lá. Quando a coluna estreita ou alarga (o formulário entrando
 * ou saindo), a última mensagem continua à vista.
 */
export function Rolagem({ mensagens, passo, children }) {
  const ref = useRef(null);
  const noFim = useRef(true);
  useLayoutEffect(() => {
    if (noFim.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [passo]);
  useLayoutEffect(() => {
    aoComecoDaUltima(ref.current);
  }, [mensagens]);
  useEffect(() => {
    const el = ref.current;
    let largura = el.clientWidth;
    const observador = new ResizeObserver(() => {
      const mudouLargura = el.clientWidth !== largura;
      largura = el.clientWidth;
      if (!noFim.current) return;
      if (mudouLargura) aoComecoDaUltima(el);
      else el.scrollTop = el.scrollHeight;
    });
    observador.observe(el);
    return () => observador.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      onScroll={(e) => {
        const el = e.currentTarget;
        noFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-4 sm:px-6"
    >
      <div className="mx-auto grid w-full max-w-3xl grid-cols-1 content-start gap-4">{children}</div>
    </div>
  );
}
