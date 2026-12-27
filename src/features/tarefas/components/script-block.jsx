import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/utils';
import { scriptToText } from '../script-to-text';

// Paleta Dracula
const KEYWORDS = new Set(['config', 'edit', 'set', 'unset', 'next', 'end', 'append', 'select']);
const COR_KEYWORD = 'text-[#FF79C6]';
const COR_STRING = 'text-[#F1FA8C]';

/** Quebra uma linha em tokens: espaços, strings entre aspas e palavras. */
const TOKEN_RE = /("(?:[^"\\]|\\.)*"?)|(\s+)|([^\s"]+)/g;

function HighlightedLine({ line }) {
  const parts = [];
  let firstWord = true;
  // matchAll trabalha numa cópia do regex: nada fora do componente é alterado.
  for (const match of line.matchAll(TOKEN_RE)) {
    const [token, str, space] = match;
    const key = match.index;
    if (str !== undefined) {
      parts.push(
        <span key={key} className={COR_STRING}>
          {token}
        </span>
      );
      firstWord = false;
    } else if (space !== undefined) {
      parts.push(token);
    } else {
      const isKeyword = firstWord && KEYWORDS.has(token.toLowerCase());
      parts.push(
        isKeyword ? (
          <span key={key} className={COR_KEYWORD}>
            {token}
          </span>
        ) : (
          token
        )
      );
      firstWord = false;
    }
  }
  return parts;
}

/**
 * Script FortiOS: bloco escuro com rolagem horizontal própria e Copiar fixo no canto.
 * O destaque é feito aqui em JSX a partir do texto puro (nunca com o HTML do banco).
 * O que é copiado é exatamente o texto exibido (menos na VPN, abaixo).
 *
 * `formato` vem de tasks.script_formato: 'html' (tarefas antigas) passa por scriptToText; 'texto'
 * (tarefas novas, já com os valores escapados para o FortiOS) é exibido como está, sem interpretar
 * nada como HTML.
 *
 * Só na VPN (T2; nos outros tipos nada disso vem e tudo fica como sempre foi):
 * - transformar(texto): o que vai para a área de transferência (o script com a chave). A tela continua com o texto original;
 * - impedimento: o motivo para não copiar, escrito ao lado do botão desabilitado; copiado: o aviso de sucesso;
 * - destacar(linha): marca a linha na tela.
 */
export function ScriptBlock({ script, formato = 'html', transformar, impedimento, copiado, destacar }) {
  const { t } = useI18n();
  const text = useMemo(
    () => (formato === 'texto' ? String(script ?? '').replace(/\r\n?/g, '\n') : scriptToText(script)),
    [script, formato]
  );
  const lines = useMemo(() => text.split('\n'), [text]);
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  const impedimentoId = useId();

  useEffect(() => () => clearTimeout(timer.current), []);

  const handleCopy = async () => {
    try {
      await copyText(transformar ? transformar(text) : text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
      toast.success(copiado ?? t('tarefas.script.copiadoRotulo'));
    } catch (error) {
      console.error('Erro ao copiar o script:', error);
      toast.error(t('tarefas.script.erroCopiar'));
    }
  };

  return (
    <div className="relative overflow-hidden rounded-lg bg-[#282A36] ring-1 ring-black/20">
      {impedimento && (
        <p id={impedimentoId} className="m-0 pt-3 pr-32 pl-4 text-xs leading-relaxed text-[#FFB86C]">
          {impedimento}
        </p>
      )}
      <Button
        type="button"
        size="sm"
        onClick={handleCopy}
        disabled={Boolean(impedimento)}
        aria-describedby={impedimento ? impedimentoId : undefined}
        className="absolute top-2 right-2 z-10 h-8 bg-white/10 text-[#F8F8F2] backdrop-blur hover:bg-white/20 focus-visible:ring-[#BD93F9]/60"
        aria-label={t(copied ? 'tarefas.script.copiadoRotulo' : 'tarefas.script.copiarRotulo')}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {t(copied ? 'tarefas.script.copiado' : 'tarefas.script.copiar')}
      </Button>
      <pre
        tabIndex={0}
        aria-label={t('tarefas.script.rotulo')}
        className={cn(
          'm-0 overflow-x-auto p-4 font-mono text-[13px] leading-relaxed text-[#F8F8F2] outline-none focus-visible:ring-2 focus-visible:ring-[#BD93F9]/60 focus-visible:ring-inset',
          !impedimento && 'pt-12'
        )}
      >
        <code className="font-mono">
          {lines.map((line, i) => (
            <span
              key={i}
              className={cn('block min-h-[1lh] whitespace-pre', destacar?.(line) && 'bg-[#FFB86C]/25 text-[#FFB86C]')}
            >
              <HighlightedLine line={line} />
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}
