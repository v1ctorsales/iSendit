import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Mail, MessageCircle } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DIAS_TESTE_PRO } from '@/config/planos';
import { EMAIL_COMERCIAL, INTERESSES, SITE, WHATSAPP_NUMERO, mailtoUrl, whatsappUrl } from '@/config/site';
import { adicionarTextos, useI18n } from '@/i18n';
import { TEXTOS_CONTATO } from '@/i18n/dicionarios/pt-BR/paginas';
import { cn } from '@/lib/utils';
import { usePageMeta } from '../seo';
import { Container } from '../components/section';
import { ctaClasses } from '../components/cta-classes';

adicionarTextos('pt-BR', TEXTOS_CONTATO);

/** Texto da mensagem montado a partir do formulário (o mesmo para WhatsApp e e-mail), no idioma ativo. */
function montarMensagem(t, { nome, empresa, firewalls, interesse, mensagem }) {
  const m = (chave, valor) => t(`site.contato.mensagem.${chave}`, { valor });
  const dados = [
    m('nome', nome.trim()),
    empresa.trim() && m('empresa', empresa.trim()),
    firewalls && m('firewalls', firewalls),
    m('interesse', t(`site.contato.interesses.${interesse}`)),
  ].filter(Boolean);
  const partes = [t('site.contato.mensagem.saudacao', { nome: SITE.nome }), dados.join('\n')];
  if (mensagem.trim()) partes.push(mensagem.trim());
  return partes.join('\n\n');
}

export function ContatoPage() {
  const { t, idioma } = useI18n();
  const c = (chave, vars) => t(`site.contato.${chave}`, vars);
  usePageMeta({ title: c('seo.titulo'), description: c('seo.descricao', { nome: SITE.nome }), path: '/contato' });
  // Em inglês, e-mail é o canal principal e WhatsApp o secundário (fora do Brasil, WhatsApp é menos comum).
  const emailPrimeiro = idioma !== 'pt-BR';

  const [params] = useSearchParams();
  const inicial = INTERESSES.includes(params.get('interesse')) ? params.get('interesse') : 'teste-pro';
  const [form, setForm] = useState({ nome: '', empresa: '', firewalls: '', interesse: inicial, mensagem: '' });
  const [erro, setErro] = useState('');

  // Se a query mudar (outro CTA do cabeçalho), acompanha.
  const [prevInicial, setPrevInicial] = useState(inicial);
  if (inicial !== prevInicial) {
    setPrevInicial(inicial);
    setForm((f) => ({ ...f, interesse: inicial }));
  }

  const set = (campo) => (e) => {
    setForm((f) => ({ ...f, [campo]: e.target.value }));
    if (campo === 'nome' && erro) setErro('');
  };

  const validar = () => {
    if (!form.nome.trim()) {
      setErro(c('form.erroNome'));
      document.getElementById('contato-nome')?.focus();
      return false;
    }
    return true;
  };

  const enviarWhatsApp = () => {
    if (!validar()) return;
    window.open(whatsappUrl(montarMensagem(t, form)), '_blank', 'noopener,noreferrer');
  };

  const enviarEmail = () => {
    if (!validar()) return;
    window.location.href = mailtoUrl(EMAIL_COMERCIAL, {
      assunto: c(`assuntos.${form.interesse}`, { dias: DIAS_TESTE_PRO }),
      corpo: montarMensagem(t, form),
    });
  };

  const onSubmit = (e) => {
    e.preventDefault();
    if (emailPrimeiro) enviarEmail();
    else enviarWhatsApp();
  };

  const canais = [
    {
      id: 'whatsapp',
      href: whatsappUrl(),
      externo: true,
      icone: MessageCircle,
      titulo: c('whatsapp'),
      detalhe: `+${WHATSAPP_NUMERO}`,
    },
    {
      id: 'email',
      href: `mailto:${EMAIL_COMERCIAL}`,
      externo: false,
      icone: Mail,
      titulo: c('email'),
      detalhe: EMAIL_COMERCIAL,
    },
  ];
  if (emailPrimeiro) canais.reverse();

  const botaoWhatsapp = (
    <>
      <MessageCircle aria-hidden="true" />
      {c('form.enviarWhatsapp')}
    </>
  );
  const botaoEmail = (
    <>
      <Mail aria-hidden="true" />
      {c('form.enviarEmail')}
    </>
  );

  return (
    <Container className="grid gap-12 py-14 sm:py-20 lg:grid-cols-[1fr_1.2fr]">
      <div className="space-y-6">
        <div className="space-y-4">
          <p className="text-sm font-semibold tracking-wide text-brand-text uppercase">{c('eyebrow')}</p>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">{c('titulo')}</h1>
          <p className="text-lg text-muted-foreground">{c('texto', { dias: DIAS_TESTE_PRO })}</p>
        </div>
        <ul className="grid gap-3">
          {canais.map(({ id, href, externo, icone: Icone, titulo, detalhe }) => (
            <li key={id}>
              <a
                href={href}
                {...(externo ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                className="flex items-center gap-4 rounded-xl border bg-card p-4 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                  <Icone className="size-5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold">{titulo}</span>
                  <span className="block text-sm break-all text-muted-foreground">{detalhe}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>

      <form
        onSubmit={onSubmit}
        noValidate
        aria-labelledby="contato-form-titulo"
        className="grid content-start gap-5 rounded-2xl border bg-card p-5 shadow-sm sm:p-8"
      >
        <div className="space-y-1">
          <h2 id="contato-form-titulo" className="text-xl font-semibold">
            {c('form.titulo')}
          </h2>
          <p className="text-sm text-muted-foreground">{c('form.texto')}</p>
        </div>

        <div className="grid gap-2">
          <Label htmlFor="contato-nome">
            {c('form.nome')}{' '}
            <span className="text-destructive" aria-hidden="true">
              *
            </span>
          </Label>
          <Input
            id="contato-nome"
            autoComplete="name"
            value={form.nome}
            onChange={set('nome')}
            required
            aria-invalid={Boolean(erro) || undefined}
            aria-describedby={erro ? 'contato-nome-erro' : undefined}
            className="h-11"
          />
          {erro && (
            <p id="contato-nome-erro" role="alert" className="text-xs font-medium text-destructive">
              {erro}
            </p>
          )}
        </div>

        <div className="grid gap-5 sm:grid-cols-[1fr_10rem]">
          <div className="grid gap-2">
            <Label htmlFor="contato-empresa">{c('form.empresa')}</Label>
            <Input
              id="contato-empresa"
              autoComplete="organization"
              value={form.empresa}
              onChange={set('empresa')}
              className="h-11"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="contato-firewalls">{c('form.firewalls')}</Label>
            <Input
              id="contato-firewalls"
              type="number"
              inputMode="numeric"
              min={1}
              value={form.firewalls}
              onChange={set('firewalls')}
              className="h-11"
            />
          </div>
        </div>

        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">{c('form.interesse')}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {INTERESSES.map((valor) => (
              <label
                key={valor}
                className={cn(
                  'flex h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm transition-colors has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50',
                  form.interesse === valor
                    ? 'border-brand-solid bg-secondary text-secondary-foreground'
                    : 'hover:bg-muted/60'
                )}
              >
                <input
                  type="radio"
                  name="interesse"
                  value={valor}
                  checked={form.interesse === valor}
                  onChange={set('interesse')}
                  className="size-4 accent-[var(--brand-solid)]"
                />
                {c(`interesses.${valor}`)}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-2">
          <Label htmlFor="contato-mensagem">{c('form.mensagem')}</Label>
          <Textarea id="contato-mensagem" rows={4} value={form.mensagem} onChange={set('mensagem')} />
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <button type="submit" className={ctaClasses({ className: 'sm:flex-1' })}>
            {emailPrimeiro ? botaoEmail : botaoWhatsapp}
          </button>
          <button
            type="button"
            onClick={emailPrimeiro ? enviarWhatsApp : enviarEmail}
            className={ctaClasses({ variant: 'secondary', className: 'sm:flex-1' })}
          >
            {emailPrimeiro ? botaoWhatsapp : botaoEmail}
          </button>
        </div>
      </form>
    </Container>
  );
}
