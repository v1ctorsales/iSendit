import { Building2, Check, Minus, UserRound } from 'lucide-react';
import { DIAS_TESTE_PRO } from '@/config/planos';
import { SCRIPT_EXPORTACAO } from '@/config/fortigate';
import { adicionarTextos, useI18n } from '@/i18n';
import { TEXTOS_COMO_FUNCIONA } from '@/i18n/dicionarios/pt-BR/paginas';
import { usePageMeta } from '../seo';
import { Container, Section } from '../components/section';
import { CtaLink } from '../components/cta';
import { contatoCom } from '../components/cta-classes';
import { ScriptPreview } from '../components/pedido-mockup';
import { exemplosDo } from '../exemplos';
import { ICONES_PASSOS } from '../textos';

adicionarTextos('pt-BR', TEXTOS_COMO_FUNCIONA);

const ICONES_PAPEIS = [UserRound, Building2];

export function ComoFuncionaPage() {
  const { t } = useI18n();
  const c = (chave, vars) => t(`site.comoFunciona.${chave}`, vars);
  usePageMeta({ title: c('seo.titulo'), description: c('seo.descricao'), path: '/como-funciona' });
  const passos = t('site.passos');
  const detalhes = c('detalhes');
  const imp = c('importacao');
  const ex = c('exemplo');
  const { regra, objeto, scriptRegra, scriptObjeto } = exemplosDo(t);

  return (
    <>
      <Container className="py-14 sm:py-20">
        <div className="max-w-2xl space-y-4">
          <p className="text-sm font-semibold tracking-wide text-brand-text uppercase">{c('eyebrow')}</p>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">{c('titulo')}</h1>
          <p className="text-lg text-muted-foreground">{c('texto')}</p>
        </div>
      </Container>

      <Section id="passos" tone="muted" title={c('passosTitulo')}>
        <ol className="grid gap-6">
          {passos.map(({ titulo }, i) => {
            const Icon = ICONES_PASSOS[i];
            return (
              <li key={titulo} className="grid gap-4 rounded-xl border bg-card p-6 md:grid-cols-[14rem_1fr]">
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-code text-sm text-muted-foreground">{c('passo', { n: i + 1 })}</p>
                    <h3 className="font-semibold">{titulo}</h3>
                    <p className="text-sm text-brand-text">{detalhes[i].quem}</p>
                  </div>
                </div>
                <div className="space-y-2 text-[15px] text-muted-foreground">
                  {detalhes[i].paragrafos.map((p) => (
                    <p key={p}>{p}</p>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      </Section>

      <Section id="papeis" title={c('papeisTitulo')}>
        <div className="grid gap-4 md:grid-cols-2">
          {c('papeis').map(({ titulo, itens }, i) => {
            const Icon = ICONES_PAPEIS[i];
            return (
              <div key={titulo} className="rounded-xl border bg-card p-6">
                <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold">
                  <Icon className="size-5 text-brand-text" aria-hidden="true" />
                  {titulo}
                </h3>
                <ul className="space-y-2.5 text-[15px]">
                  {itens.map((t) => (
                    <li key={t} className="flex gap-3">
                      <Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden="true" />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </Section>

      <Section id="importacao" tone="muted" title={imp.titulo} description={imp.descricao}>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="grid content-start gap-4">
            <div className="rounded-xl border bg-card p-6">
              <h3 className="mb-3 font-semibold">{imp.importado}</h3>
              <ul className="space-y-2.5 text-[15px]">
                {imp.itensImportados.map((texto) => (
                  <li key={texto} className="flex gap-3">
                    <Check className="mt-0.5 size-4 shrink-0 text-brand-text" aria-hidden="true" />
                    {texto}
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border bg-card p-6">
              <h3 className="mb-3 font-semibold">{imp.naoImportado}</h3>
              <ul className="space-y-2.5 text-[15px] text-muted-foreground">
                {imp.itensNaoImportados.map((texto) => (
                  <li key={texto} className="flex gap-3">
                    <Minus className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {texto}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="space-y-3">
            <h3 className="font-semibold">{imp.comandosTitulo}</h3>
            <p className="text-sm text-muted-foreground">{imp.comandosTexto}</p>
            <ScriptPreview script={SCRIPT_EXPORTACAO} titulo={imp.console} />
          </div>
        </div>
      </Section>

      <Section id="exemplo" title={ex.titulo} description={ex.descricao}>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            <h3 className="font-semibold">{ex.pedidoRegra}</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-xl border bg-card p-5 text-sm">
              <dt className="text-muted-foreground">{ex.campos.localidade}</dt>
              <dd>{regra.localidade}</dd>
              <dt className="text-muted-foreground">{ex.campos.interfaces}</dt>
              <dd className="font-code">
                {regra.origem.interface} → {regra.destino.interface}
              </dd>
              <dt className="text-muted-foreground">{ex.campos.origem}</dt>
              <dd className="font-code">{regra.origem.objetos.join(', ')}</dd>
              <dt className="text-muted-foreground">{ex.campos.destino}</dt>
              <dd className="font-code">{regra.destino.objetos.join(', ')}</dd>
              <dt className="text-muted-foreground">{ex.campos.servico}</dt>
              <dd className="font-code">{regra.portas.join(', ')}</dd>
              <dt className="text-muted-foreground">{ex.campos.acao}</dt>
              <dd>{ex.permitirComNat}</dd>
              <dt className="text-muted-foreground">{ex.campos.descricao}</dt>
              <dd>{regra.descricao}</dd>
            </dl>
            <ScriptPreview script={scriptRegra} titulo={ex.scriptGerado} />
          </div>
          <div className="space-y-3">
            <h3 className="font-semibold">{ex.pedidoObjeto}</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-xl border bg-card p-5 text-sm">
              <dt className="text-muted-foreground">{ex.campos.nome}</dt>
              <dd className="font-code">{objeto.nome}</dd>
              <dt className="text-muted-foreground">{ex.campos.ip}</dt>
              <dd className="font-code">
                {objeto.ip}
                {objeto.prefixo}
              </dd>
              <dt className="text-muted-foreground">{ex.campos.descricao}</dt>
              <dd>{objeto.descricao}</dd>
            </dl>
            <ScriptPreview script={scriptObjeto} titulo={ex.scriptGerado} />
          </div>
        </div>
      </Section>

      <section aria-labelledby="cf-cta" className="pb-20">
        <Container>
          <div className="flex flex-col items-start justify-between gap-6 rounded-2xl border bg-muted/50 p-8 md:flex-row md:items-center">
            <div className="space-y-1">
              <h2 id="cf-cta" className="text-2xl font-semibold tracking-tight">
                {c('cta.titulo')}
              </h2>
              <p className="text-muted-foreground">{c('cta.texto', { dias: DIAS_TESTE_PRO })}</p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <CtaLink to={contatoCom('teste-pro')}>{t('comum.cta.testarPro', { dias: DIAS_TESTE_PRO })}</CtaLink>
              <CtaLink to="/precos" variant="secondary">
                {c('cta.verPrecos')}
              </CtaLink>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
