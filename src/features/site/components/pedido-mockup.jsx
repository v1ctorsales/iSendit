import { ArrowDown, ArrowRight, MapPin, Network } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

import { exemplosDo } from '../exemplos';

const KEYWORDS = new Set(['config', 'edit', 'set', 'next', 'end']);
const TOKEN_RE = /("(?:[^"\\]|\\.)*"?)|(\s+)|([^\s"]+)/g;

function Linha({ texto }) {
  const partes = [];
  let primeira = true;
  for (const m of texto.matchAll(TOKEN_RE)) {
    const [token, str, espaco] = m;
    if (str !== undefined) {
      partes.push(
        <span key={m.index} className="text-[#F1FA8C]">
          {token}
        </span>
      );
      primeira = false;
    } else if (espaco !== undefined) {
      partes.push(token);
    } else {
      const kw = primeira && KEYWORDS.has(token);
      partes.push(
        kw ? (
          <span key={m.index} className="text-[#FF79C6]">
            {token}
          </span>
        ) : (
          token
        )
      );
      primeira = false;
    }
  }
  return partes;
}

/** Bloco de código escuro (Dracula) com o script. Só leitura, sem botão de copiar. */
export function ScriptPreview({ script, titulo, className }) {
  const { t } = useI18n();
  titulo ??= t('site.mockup.scriptFortios');
  return (
    <figure className={cn('overflow-hidden rounded-xl bg-[#282A36] shadow-lg ring-1 ring-black/10', className)}>
      <figcaption className="flex items-center gap-2 border-b border-white/10 px-4 py-2.5 text-xs text-[#BFC3D9]">
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="size-2.5 rounded-full bg-[#FF5555]/80" />
          <span className="size-2.5 rounded-full bg-[#F1FA8C]/80" />
          <span className="size-2.5 rounded-full bg-[#50FA7B]/80" />
        </span>
        {titulo}
      </figcaption>
      <pre
        tabIndex={0}
        aria-label={titulo}
        className="m-0 overflow-x-auto p-4 font-code text-[12.5px] leading-relaxed text-[#F8F8F2] outline-none focus-visible:ring-2 focus-visible:ring-[#BD93F9]/60 focus-visible:ring-inset sm:text-[13px]"
      >
        <code>
          {script.split('\n').map((linha, i) => (
            <span key={i} className="block min-h-[1lh] whitespace-pre">
              <Linha texto={linha} />
            </span>
          ))}
        </code>
      </pre>
    </figure>
  );
}

function Campo({ rotulo, children }) {
  return (
    <div className="grid gap-1.5">
      <dt className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{rotulo}</dt>
      <dd className="flex flex-wrap items-center gap-1.5 text-sm">{children}</dd>
    </div>
  );
}

function Chip({ children }) {
  return (
    <Badge variant="secondary" className="font-code text-[12px] font-medium">
      {children}
    </Badge>
  );
}

/** Cartão de pedido (como a filha preenche) ligado ao script que a Pai recebe. */
export function PedidoMockup({ className }) {
  const { t } = useI18n();
  const { regra: r, scriptRegra } = exemplosDo(t);
  const m = (chave) => t(`site.mockup.${chave}`);
  return (
    <div className={cn('relative grid gap-3', className)} aria-label={m('rotulo')} role="group">
      <div className="rounded-xl border bg-card p-4 shadow-md sm:p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              {m('pedidoDeRegra')}
            </p>
            <p className="truncate font-code text-sm font-semibold">{r.nome}</p>
          </div>
          <Badge className="shrink-0 border-transparent bg-status-aberto/15 text-[#0b5c99] dark:text-status-aberto">
            {m('aberto')}
          </Badge>
        </div>
        <dl className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo={m('localidade')}>
            <MapPin className="size-3.5 text-brand-text" aria-hidden="true" />
            {r.localidade}
          </Campo>
          <Campo rotulo={m('interfaces')}>
            <Network className="size-3.5 text-brand-text" aria-hidden="true" />
            <span className="font-code">{r.origem.interface}</span>
            <ArrowRight className="size-3.5 text-muted-foreground" aria-label={m('para')} />
            <span className="font-code">{r.destino.interface}</span>
          </Campo>
          <Campo rotulo={m('origem')}>
            {r.origem.objetos.map((o) => (
              <Chip key={o}>{o}</Chip>
            ))}
          </Campo>
          <Campo rotulo={m('destino')}>
            {r.destino.objetos.map((o) => (
              <Chip key={o}>{o}</Chip>
            ))}
          </Campo>
          <Campo rotulo={m('servico')}>
            {r.portas.map((p) => (
              <Chip key={p}>{p}</Chip>
            ))}
          </Campo>
          <Campo rotulo={m('acao')}>{m('permitirComNat')}</Campo>
        </dl>
      </div>
      <div className="flex justify-center" aria-hidden="true">
        <span className="flex size-8 items-center justify-center rounded-full border bg-background text-brand-text shadow-sm">
          <ArrowDown className="size-4" />
        </span>
      </div>
      <ScriptPreview script={scriptRegra} titulo={m('scriptGerado')} />
    </div>
  );
}
