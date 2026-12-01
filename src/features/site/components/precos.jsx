import { useId, useState } from 'react';
import { Check, Minus, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  COMPARATIVO,
  MESES_PAGOS_NO_ANUAL,
  PLANOS,
  PROMO_FUNDADORES,
  custoParaFirewalls,
  formatarReais,
  melhorPlanoPara,
  precoDoPeriodo,
  precoPorFirewall,
} from '@/config/planos';
import { cn } from '@/lib/utils';
import { CtaLink } from './cta';
import { contatoCom } from './cta-classes';
import { EmBreveBadge } from './section';

const MESES_GRATIS = 12 - MESES_PAGOS_NO_ANUAL;

/** Mensal / Anual. ToggleGroup do Radix: setas do teclado alternam, Tab entra e sai. */
export function PeriodoToggle({ periodo, onChange, className }) {
  return (
    <div className={cn('flex flex-wrap items-center justify-center gap-3', className)}>
      <ToggleGroup
        type="single"
        value={periodo}
        onValueChange={(v) => v && onChange(v)}
        variant="outline"
        aria-label="Período de cobrança"
        className="rounded-lg bg-background"
      >
        <ToggleGroupItem value="mensal" className="h-10 px-5 data-[state=on]:bg-brand-solid data-[state=on]:text-white">
          Mensal
        </ToggleGroupItem>
        <ToggleGroupItem value="anual" className="h-10 px-5 data-[state=on]:bg-brand-solid data-[state=on]:text-white">
          Anual
        </ToggleGroupItem>
      </ToggleGroup>
      <Badge variant="secondary" className="text-secondary-foreground">
        Anual: {MESES_GRATIS} meses grátis
      </Badge>
    </div>
  );
}

function limite(valor, ilimitado) {
  return valor === null ? ilimitado : valor;
}

/** Linhas de destaque do card (iguais à tabela comparativa, em texto). */
function destaquesDo(plano) {
  const itens = [
    plano.firewallsIncluidos === 1 ? '1 firewall' : `Até ${plano.firewallsIncluidos} firewalls`,
    'Empresas filhas ilimitadas',
    `${limite(plano.usuariosPai, 'Usuários ilimitados')}${plano.usuariosPai === null ? '' : plano.usuariosPai === 1 ? ' usuário da Pai' : ' usuários da Pai'}`,
    plano.tarefasPorMes === null ? 'Tarefas ilimitadas' : `${plano.tarefasPorMes} tarefas por mês`,
    `Histórico: ${plano.historico.toLowerCase()}`,
  ];
  if (plano.adicionalMensal !== null) itens.push(`Firewall adicional: ${formatarReais(plano.adicionalMensal)}/mês`);
  return itens.map((texto) => ({ texto }));
}

function emBreveDo(plano) {
  if (plano.id === 'pro') return ['Aprovação e exportação de auditoria', 'Logo e cores da Pai na tela da filha'];
  if (plano.id === 'enterprise')
    return ['Aprovação e exportação de auditoria', 'Logo, cores e domínio próprio', 'SSO e API'];
  return [];
}

/** Preço do card: total do período + preço por firewall. */
function Preco({ plano, periodo, compacto }) {
  const preco = precoDoPeriodo(plano, periodo);
  const porFw = precoPorFirewall(plano, periodo);
  const sufixo = periodo === 'anual' && plano.anual !== null ? '/ano' : '/mês';
  return (
    <div className="space-y-1">
      <p className="flex flex-wrap items-baseline gap-x-1.5">
        {plano.aPartirDe && <span className="text-sm text-muted-foreground">a partir de</span>}
        <span className={cn('font-semibold tracking-tight', compacto ? 'text-2xl' : 'text-3xl')}>
          {formatarReais(preco)}
        </span>
        {preco > 0 && <span className="text-sm text-muted-foreground">{sufixo}</span>}
      </p>
      <p className="text-xs text-muted-foreground">
        {porFw === null ? 'Sem cartão' : `${formatarReais(porFw)} por firewall${periodo === 'anual' ? '/ano' : '/mês'}`}
        {periodo === 'anual' && plano.anual !== null && ` · ${MESES_PAGOS_NO_ANUAL} mensalidades`}
      </p>
    </div>
  );
}

export function PlanoCard({ plano, periodo, compacto = false }) {
  const titleId = useId();
  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        'relative flex h-full flex-col rounded-xl border bg-card p-5 shadow-sm',
        plano.recomendado && 'border-brand-solid ring-2 ring-brand-solid'
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 id={titleId} className="text-lg font-semibold">
          {plano.nome}
        </h3>
        {plano.recomendado && <Badge className="bg-brand-solid text-white">Recomendado</Badge>}
      </div>
      <p className="mb-4 text-sm text-muted-foreground">{plano.resumo}</p>
      <Preco plano={plano} periodo={periodo} compacto={compacto} />

      {!compacto && (
        <>
          <ul className="mt-5 space-y-2 text-sm">
            {destaquesDo(plano).map(({ texto }) => (
              <li key={texto} className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden="true" />
                {texto}
              </li>
            ))}
          </ul>
          {emBreveDo(plano).length > 0 && (
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              {emBreveDo(plano).map((texto) => (
                <li key={texto} className="flex flex-wrap items-center gap-2">
                  {texto} <EmBreveBadge />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {compacto && (
        <p className="mt-3 text-sm">
          {plano.firewallsIncluidos === 1 ? '1 firewall' : `Até ${plano.firewallsIncluidos} firewalls`} · filhas
          ilimitadas
        </p>
      )}

      <div className="mt-auto pt-5">
        <CtaLink
          to={contatoCom(plano.cta.interesse)}
          variant={plano.recomendado ? 'primary' : 'secondary'}
          size="default"
          className="h-10 w-full px-4 text-sm"
        >
          {plano.cta.label}
        </CtaLink>
      </div>
    </article>
  );
}

export function PlanosGrid({ periodo, compacto = false }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {PLANOS.map((plano) => (
        <li key={plano.id}>
          <PlanoCard plano={plano} periodo={periodo} compacto={compacto} />
        </li>
      ))}
    </ul>
  );
}

function Celula({ valor }) {
  if (valor === true) {
    return (
      <>
        <Check className="mx-auto size-4 text-brand-text" aria-hidden="true" />
        <span className="sr-only">Incluído</span>
      </>
    );
  }
  if (valor === false) {
    return (
      <>
        <Minus className="mx-auto size-4 text-muted-foreground/60" aria-hidden="true" />
        <span className="sr-only">Não incluído</span>
      </>
    );
  }
  if (valor && typeof valor === 'object' && valor.emBreve) {
    return (
      <span className="inline-flex flex-col items-center gap-1">
        <EmBreveBadge />
        {valor.texto && <span className="text-xs text-muted-foreground">{valor.texto}</span>}
      </span>
    );
  }
  return valor;
}

/** Tabela comparativa completa. Rola na horizontal dentro do bloco no celular. */
export function Comparativo({ periodo }) {
  return (
    <div
      className="relative overflow-x-auto rounded-xl border"
      tabIndex={0}
      role="region"
      aria-label="Comparativo dos planos"
    >
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <caption className="sr-only">Comparativo dos planos do iSendIt</caption>
        <thead>
          <tr className="bg-muted/60">
            <th scope="col" className="w-[30%] px-4 py-3 text-left font-semibold">
              Recurso
            </th>
            {PLANOS.map((p) => (
              <th key={p.id} scope="col" className="px-4 py-3 text-center font-semibold">
                <span className="block">{p.nome}</span>
                <span className="block text-xs font-normal text-muted-foreground">
                  {p.aPartirDe ? 'a partir de ' : ''}
                  {formatarReais(precoDoPeriodo(p, periodo))}
                  {precoDoPeriodo(p, periodo) > 0 ? (periodo === 'anual' ? '/ano' : '/mês') : ''}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        {COMPARATIVO.map((grupo) => (
          <tbody key={grupo.grupo}>
            <tr>
              <th
                scope="colgroup"
                colSpan={PLANOS.length + 1}
                className="border-t bg-background px-4 pt-5 pb-2 text-left text-xs font-semibold tracking-wide text-brand-text uppercase"
              >
                {grupo.grupo}
              </th>
            </tr>
            {grupo.linhas.map((linha) => (
              <tr key={linha.rotulo} className="border-t">
                <th scope="row" className="px-4 py-3 text-left font-normal">
                  {linha.rotulo}
                </th>
                {linha.valores.map((valor, i) => (
                  <td key={PLANOS[i].id} className="px-4 py-3 text-center">
                    <Celula valor={valor} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

/** "Quantos firewalls você gerencia?" → plano mais barato e total com adicionais. */
export function Calculadora({ periodo }) {
  const inputId = useId();
  const [texto, setTexto] = useState('10');
  const n = Math.min(Math.max(parseInt(texto, 10) || 0, 0), 9999);
  const valido = n >= 1;
  const melhor = valido ? melhorPlanoPara(n, periodo) : null;
  const sufixo = periodo === 'anual' ? 'por ano' : 'por mês';
  const outros = valido
    ? PLANOS.filter((p) => p.id !== melhor.plano.id)
        .map((p) => custoParaFirewalls(p, n, periodo))
        .filter(Boolean)
    : [];

  return (
    <div className="grid gap-6 rounded-xl border bg-card p-5 shadow-sm sm:p-6 md:grid-cols-[minmax(0,18rem)_1fr]">
      <div className="grid content-start gap-2">
        <Label htmlFor={inputId} className="text-base">
          Quantos firewalls você gerencia?
        </Label>
        <Input
          id={inputId}
          type="number"
          inputMode="numeric"
          min={1}
          max={9999}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          className="h-11 font-code text-lg"
          aria-describedby={`${inputId}-ajuda`}
        />
        <p id={`${inputId}-ajuda`} className="text-xs text-muted-foreground">
          Cada localidade com config do FortiGate importado conta como um firewall.
        </p>
      </div>

      <div aria-live="polite" className="grid content-start gap-3">
        {!valido ? (
          <p className="text-sm text-muted-foreground">Informe pelo menos 1 firewall.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Plano mais barato para {n === 1 ? '1 firewall' : `${n} firewalls`}:
            </p>
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-2xl font-semibold">{melhor.plano.nome}</span>
              <span className="text-2xl font-semibold tracking-tight">
                {melhor.plano.aPartirDe && (
                  <span className="text-sm font-normal text-muted-foreground">a partir de </span>
                )}
                {formatarReais(melhor.total)}
              </span>
              {melhor.total > 0 && <span className="text-sm text-muted-foreground">{sufixo}</span>}
            </p>
            <p className="text-sm text-muted-foreground">
              {melhor.total === 0
                ? 'Limite de 30 tarefas por mês e 1 usuário.'
                : melhor.extras > 0
                  ? `${formatarReais(melhor.base)} do plano (${melhor.plano.firewallsIncluidos} firewalls) + ${melhor.extras} adicional${melhor.extras > 1 ? 'is' : ''} × ${formatarReais(melhor.plano.adicionalMensal)}/mês${periodo === 'anual' ? ' × 12' : ''}.`
                  : `${formatarReais(melhor.total / n)} por firewall ${periodo === 'anual' ? 'por ano' : 'por mês'}.`}
            </p>
            {outros.length > 0 && (
              <ul className="grid gap-1 border-t pt-3 text-xs text-muted-foreground">
                {outros.map((o) => (
                  <li key={o.plano.id}>
                    {o.plano.nome}: {o.plano.aPartirDe ? 'a partir de ' : ''}
                    {formatarReais(o.total)} {o.total > 0 ? sufixo : ''}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Faixa da oferta de fundadores (só com PROMO_FUNDADORES.ativo). */
export function PromoFundadores({ className }) {
  if (!PROMO_FUNDADORES.ativo) return null;
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-center gap-2 rounded-xl border border-brand-solid/40 bg-secondary px-4 py-3 text-center text-sm text-secondary-foreground',
        className
      )}
    >
      <Sparkles className="size-4" aria-hidden="true" />
      <strong>{PROMO_FUNDADORES.titulo}:</strong> {PROMO_FUNDADORES.texto}
    </div>
  );
}
