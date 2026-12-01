import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Mail, MessageCircle } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DIAS_TESTE_PRO } from '@/config/planos';
import { EMAIL_COMERCIAL, INTERESSES, SITE, WHATSAPP_NUMERO, mailtoUrl, whatsappUrl } from '@/config/site';
import { cn } from '@/lib/utils';
import { usePageMeta } from '../seo';
import { Container } from '../components/section';
import { ctaClasses } from '../components/cta-classes';

const ROTULO_INTERESSE = Object.fromEntries(INTERESSES.map((i) => [i.value, i.label]));

/** Texto da mensagem montado a partir do formulário (o mesmo para WhatsApp e e-mail). */
function montarMensagem({ nome, empresa, firewalls, interesse, mensagem }) {
  const dados = [
    `Nome: ${nome.trim()}`,
    empresa.trim() && `Empresa: ${empresa.trim()}`,
    firewalls && `Firewalls gerenciados: ${firewalls}`,
    `Interesse: ${ROTULO_INTERESSE[interesse] ?? interesse}`,
  ].filter(Boolean);
  const partes = [`Olá! Vim pelo site do ${SITE.nome}.`, dados.join('\n')];
  if (mensagem.trim()) partes.push(mensagem.trim());
  return partes.join('\n\n');
}

const ASSUNTO = {
  'teste-pro': `Teste do Pro por ${DIAS_TESTE_PRO} dias`,
  enterprise: 'Plano Enterprise',
  duvida: 'Dúvida sobre o iSendIt',
};

export function ContatoPage() {
  usePageMeta({
    title: 'Contato',
    description: `Fale com o ${SITE.nome} pelo WhatsApp ou por e-mail: teste do Pro, plano Enterprise ou dúvidas.`,
    path: '/contato',
  });

  const [params] = useSearchParams();
  const inicial = INTERESSES.some((i) => i.value === params.get('interesse')) ? params.get('interesse') : 'teste-pro';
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
      setErro('Informe seu nome.');
      document.getElementById('contato-nome')?.focus();
      return false;
    }
    return true;
  };

  const enviarWhatsApp = (e) => {
    e.preventDefault();
    if (!validar()) return;
    window.open(whatsappUrl(montarMensagem(form)), '_blank', 'noopener,noreferrer');
  };

  const enviarEmail = () => {
    if (!validar()) return;
    window.location.href = mailtoUrl(EMAIL_COMERCIAL, {
      assunto: ASSUNTO[form.interesse] ?? 'Contato pelo site',
      corpo: montarMensagem(form),
    });
  };

  return (
    <Container className="grid gap-12 py-14 sm:py-20 lg:grid-cols-[1fr_1.2fr]">
      <div className="space-y-6">
        <div className="space-y-4">
          <p className="text-sm font-semibold tracking-wide text-brand-text uppercase">Contato</p>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Fale com a gente</h1>
          <p className="text-lg text-muted-foreground">
            Para liberar o teste do Pro por {DIAS_TESTE_PRO} dias, falar do Enterprise ou tirar uma dúvida. Ainda não há
            cadastro automático: o teste é liberado por aqui.
          </p>
        </div>
        <ul className="grid gap-3">
          <li>
            <a
              href={whatsappUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-4 rounded-xl border bg-card p-4 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                <MessageCircle className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold">WhatsApp</span>
                <span className="block text-sm text-muted-foreground">+{WHATSAPP_NUMERO}</span>
              </span>
            </a>
          </li>
          <li>
            <a
              href={`mailto:${EMAIL_COMERCIAL}`}
              className="flex items-center gap-4 rounded-xl border bg-card p-4 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                <Mail className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block font-semibold">E-mail</span>
                <span className="block text-sm break-all text-muted-foreground">{EMAIL_COMERCIAL}</span>
              </span>
            </a>
          </li>
        </ul>
      </div>

      <form
        onSubmit={enviarWhatsApp}
        noValidate
        aria-labelledby="contato-form-titulo"
        className="grid content-start gap-5 rounded-2xl border bg-card p-5 shadow-sm sm:p-8"
      >
        <div className="space-y-1">
          <h2 id="contato-form-titulo" className="text-xl font-semibold">
            Monte sua mensagem
          </h2>
          <p className="text-sm text-muted-foreground">
            Nada é enviado por este site: ao final, abrimos o WhatsApp ou o seu e-mail com o texto pronto.
          </p>
        </div>

        <div className="grid gap-2">
          <Label htmlFor="contato-nome">
            Nome{' '}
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
            <Label htmlFor="contato-empresa">Empresa</Label>
            <Input
              id="contato-empresa"
              autoComplete="organization"
              value={form.empresa}
              onChange={set('empresa')}
              className="h-11"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="contato-firewalls">Nº de firewalls</Label>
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
          <legend className="mb-2 text-sm font-medium">Interesse</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {INTERESSES.map((op) => (
              <label
                key={op.value}
                className={cn(
                  'flex h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm transition-colors has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50',
                  form.interesse === op.value
                    ? 'border-brand-solid bg-secondary text-secondary-foreground'
                    : 'hover:bg-muted/60'
                )}
              >
                <input
                  type="radio"
                  name="interesse"
                  value={op.value}
                  checked={form.interesse === op.value}
                  onChange={set('interesse')}
                  className="size-4 accent-[var(--brand-solid)]"
                />
                {op.label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-2">
          <Label htmlFor="contato-mensagem">Mensagem (opcional)</Label>
          <Textarea id="contato-mensagem" rows={4} value={form.mensagem} onChange={set('mensagem')} />
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <button type="submit" className={ctaClasses({ className: 'sm:flex-1' })}>
            <MessageCircle aria-hidden="true" />
            Enviar pelo WhatsApp
          </button>
          <button
            type="button"
            onClick={enviarEmail}
            className={ctaClasses({ variant: 'secondary', className: 'sm:flex-1' })}
          >
            <Mail aria-hidden="true" />
            Enviar por e-mail
          </button>
        </div>
      </form>
    </Container>
  );
}
