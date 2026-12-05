import { useId, useState } from 'react';
import { Check, Minus, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  DIAS_TESTE_PRO,
  MESES_PAGOS_NO_ANUAL,
  PLANOS,
  PROMO_FUNDADORES,
  custoParaFirewalls,
  melhorPlanoPara,
  montarComparativo,
  precoDoPeriodo,
  precoPorFirewall,
  precosDe,
  temAnual,
} from '@/config/planos';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { CtaLink } from './cta';
import { contatoCom } from './cta-classes';
import { EmBreveBadge } from './section';

const MESES_GRATIS = 12 - MESES_PAGOS_NO_ANUAL;

/** Mensal / Anual. ToggleGroup do Radix: setas do teclado alternam, Tab entra e sai. */
export function PeriodoToggle({ periodo, onChange, className }) {
  const { t } = useI18n();
  return (
    <div className={cn('flex flex-wrap items-center justify-center gap-3', className)}>
      <ToggleGroup
        type="single"
        value={periodo}
        onValueChange={(v) => v && onChange(v)}
        variant="outline"
        aria-label={t('precos.periodo.rotulo')}
        className="rounded-lg bg-background"
      >
        <ToggleGroupItem value="mensal" className="h-10 px-5 data-[state=on]:bg-brand-solid data-[state=on]:text-white">
          {t('precos.periodo.mensal')}
        </ToggleGroupItem>
        <ToggleGroupItem value="anual" className="h-10 px-5 data-[state=on]:bg-brand-solid data-[state=on]:text-white">
          {t('precos.periodo.anual')}
        </ToggleGroupItem>
      </ToggleGroup>
      <Badge variant="secondary" className="text-secondary-foreground">
        {t('precos.periodo.mesesGratis', { n: MESES_GRATIS })}
      </Badge>
    </div>
  );
}

/** "1 firewall" / "Até 20 firewalls". */
const firewallsDo = (t, plano) => t('precos.card.firewalls', { n: plano.firewallsIncluidos });

/** Linhas de destaque do card (iguais à tabela comparativa, em texto). */
function destaquesDo(plano, { t, formatarMoeda, moeda }) {
  const c = (chave, vars) => t(`precos.card.${chave}`, vars);
  const { adicionalMensal } = precosDe(plano, moeda);
  const itens = [
    firewallsDo(t, plano),
    c('filhasIlimitadas'),
    plano.usuariosPai === null ? c('usuariosIlimitados') : c('usuarios', { n: plano.usuariosPai }),
    plano.tarefasPorMes === null ? c('tarefasIlimitadas') : c('tarefas', { n: plano.tarefasPorMes }),
    c('historico', { valor: t(`precos.historico.${plano.historico}`).toLocaleLowerCase() }),
  ];
  if (adicionalMensal !== null) itens.push(c('adicional', { valor: formatarMoeda(adicionalMensal) }));
  return itens;
}

function emBreveDo(plano, t) {
  if (plano.id === 'pro' || plano.id === 'enterprise') return t(`precos.card.emBreve.${plano.id}`);
  return [];
}

/** Preço do card: total do período + preço por firewall. */
function Preco({ plano, periodo, compacto }) {
  const { t, formatarMoeda, moeda } = useI18n();
  const c = (chave, vars) => t(`precos.card.${chave}`, vars);
  const preco = precoDoPeriodo(plano, periodo, moeda);
  const porFw = precoPorFirewall(plano, periodo, moeda);
  const anual = periodo === 'anual';
  const sufixo = anual && temAnual(plano, moeda) ? c('porAno') : c('porMes');
  return (
    <div className="space-y-1">
      <p className="flex flex-wrap items-baseline gap-x-1.5">
        {plano.aPartirDe && <span className="text-sm text-muted-foreground">{c('aPartirDe')}</span>}
        <span className={cn('font-semibold tracking-tight', compacto ? 'text-2xl' : 'text-3xl')}>
          {formatarMoeda(preco)}
        </span>
        {preco > 0 && <span className="text-sm text-muted-foreground">{sufixo}</span>}
      </p>
      <p className="text-xs text-muted-foreground">
        {porFw === null
          ? c('semCartao')
          : c('porFirewall', { valor: formatarMoeda(porFw), sufixo: anual ? c('porAno') : c('porMes') })}
        {anual && temAnual(plano, moeda) && ` · ${c('mensalidades', { n: MESES_PAGOS_NO_ANUAL })}`}
      </p>
    </div>
  );
}

export function PlanoCard({ plano, periodo, compacto = false }) {
  const titleId = useId();
  const i18n = useI18n();
  const { t } = i18n;
  const emBreve = emBreveDo(plano, t);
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
          {t(`precos.planos.${plano.id}.nome`)}
        </h3>
        {plano.recomendado && <Badge className="bg-brand-solid text-white">{t('precos.card.recomendado')}</Badge>}
      </div>
      <p className="mb-4 text-sm text-muted-foreground">{t(`precos.planos.${plano.id}.resumo`)}</p>
      <Preco plano={plano} periodo={periodo} compacto={compacto} />

      {!compacto && (
        <>
          <ul className="mt-5 space-y-2 text-sm">
            {destaquesDo(plano, i18n).map((texto) => (
              <li key={texto} className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden="true" />
                {texto}
              </li>
            ))}
          </ul>
          {emBreve.length > 0 && (
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              {emBreve.map((texto) => (
                <li key={texto} className="flex flex-wrap items-center gap-2">
                  {texto} <EmBreveBadge />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {compacto && <p className="mt-3 text-sm">{t('precos.card.compacto', { firewalls: firewallsDo(t, plano) })}</p>}

      <div className="mt-auto pt-5">
        <CtaLink
          to={plano.cta.to ?? contatoCom(plano.cta.interesse)}
          variant={plano.recomendado ? 'primary' : 'secondary'}
          size="default"
          className="h-10 w-full px-4 text-sm"
        >
          {t(`comum.cta.${plano.cta.chave}`, { dias: DIAS_TESTE_PRO })}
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
  const { t } = useI18n();
  if (valor === true) {
    return (
      <>
        <Check className="mx-auto size-4 text-brand-text" aria-hidden="true" />
        <span className="sr-only">{t('precos.comparativo.incluido')}</span>
      </>
    );
  }
  if (valor === false) {
    return (
      <>
        <Minus className="mx-auto size-4 text-muted-foreground/60" aria-hidden="true" />
        <span className="sr-only">{t('precos.comparativo.naoIncluido')}</span>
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
  const i18n = useI18n();
  const { t, formatarMoeda, moeda } = i18n;
  const c = (chave) => t(`precos.comparativo.${chave}`);
  const comparativo = montarComparativo(i18n);
  return (
    <div className="relative overflow-x-auto rounded-xl border" tabIndex={0} role="region" aria-label={c('regiao')}>
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <caption className="sr-only">{c('legenda')}</caption>
        <thead>
          <tr className="bg-muted/60">
            <th scope="col" className="w-[30%] px-4 py-3 text-left font-semibold">
              {c('recurso')}
            </th>
            {PLANOS.map((p) => {
              const preco = precoDoPeriodo(p, periodo, moeda);
              return (
                <th key={p.id} scope="col" className="px-4 py-3 text-center font-semibold">
                  <span className="block">{t(`precos.planos.${p.id}.nome`)}</span>
                  <span className="block text-xs font-normal text-muted-foreground">
                    {p.aPartirDe ? c('aPartirDe') : ''}
                    {formatarMoeda(preco)}
                    {preco > 0 ? (periodo === 'anual' ? t('precos.card.porAno') : t('precos.card.porMes')) : ''}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        {comparativo.map((grupo) => (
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
  const { t, formatarMoeda, moeda } = useI18n();
  const c = (chave, vars) => t(`precos.calculadora.${chave}`, vars);
  const nomeDo = (plano) => t(`precos.planos.${plano.id}.nome`);
  const inputId = useId();
  const [texto, setTexto] = useState('10');
  const n = Math.min(Math.max(parseInt(texto, 10) || 0, 0), 9999);
  const valido = n >= 1;
  const melhor = valido ? melhorPlanoPara(n, periodo, moeda) : null;
  const sufixo = periodo === 'anual' ? c('porAno') : c('porMes');
  const outros = valido
    ? PLANOS.filter((p) => p.id !== melhor.plano.id)
        .map((p) => custoParaFirewalls(p, n, periodo, moeda))
        .filter(Boolean)
    : [];

  return (
    <div className="grid gap-6 rounded-xl border bg-card p-5 shadow-sm sm:p-6 md:grid-cols-[minmax(0,18rem)_1fr]">
      <div className="grid content-start gap-2">
        <Label htmlFor={inputId} className="text-base">
          {c('pergunta')}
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
          {c('ajuda')}
        </p>
      </div>

      <div aria-live="polite" className="grid content-start gap-3">
        {!valido ? (
          <p className="text-sm text-muted-foreground">{c('minimo')}</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{c('maisBarato', { n })}</p>
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-2xl font-semibold">{nomeDo(melhor.plano)}</span>
              <span className="text-2xl font-semibold tracking-tight">
                {melhor.plano.aPartirDe && (
                  <span className="text-sm font-normal text-muted-foreground">{c('aPartirDe')}</span>
                )}
                {formatarMoeda(melhor.total)}
              </span>
              {melhor.total > 0 && <span className="text-sm text-muted-foreground">{sufixo}</span>}
            </p>
            <p className="text-sm text-muted-foreground">
              {melhor.total === 0
                ? c('limiteGratis')
                : melhor.extras > 0
                  ? c('comAdicionais', {
                      base: formatarMoeda(melhor.base),
                      incluidos: melhor.plano.firewallsIncluidos,
                      n: melhor.extras,
                      adicional: formatarMoeda(precosDe(melhor.plano, moeda).adicionalMensal),
                      vezes12: periodo === 'anual' ? c('vezes12') : '',
                    })
                  : c('porFirewall', { valor: formatarMoeda(melhor.total / n), periodo: sufixo })}
            </p>
            {outros.length > 0 && (
              <ul className="grid gap-1 border-t pt-3 text-xs text-muted-foreground">
                {outros.map((o) => (
                  <li key={o.plano.id}>
                    {nomeDo(o.plano)}: {o.plano.aPartirDe ? c('aPartirDe') : ''}
                    {formatarMoeda(o.total)} {o.total > 0 ? sufixo : ''}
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
  const { t } = useI18n();
  if (!PROMO_FUNDADORES.ativo) return null;
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-center gap-2 rounded-xl border border-brand-solid/40 bg-secondary px-4 py-3 text-center text-sm text-secondary-foreground',
        className
      )}
    >
      <Sparkles className="size-4" aria-hidden="true" />
      <strong>{t('precos.promo.titulo')}:</strong>{' '}
      {t('precos.promo.texto', {
        desconto: Math.round(PROMO_FUNDADORES.desconto * 100),
        vagas: PROMO_FUNDADORES.vagas,
      })}
    </div>
  );
}
