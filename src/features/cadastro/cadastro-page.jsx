import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, MailCheck, RotateCw, Send } from 'lucide-react';
import { toast } from 'sonner';
import { AuthLayout } from '@/components/auth/auth-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DIAS_TESTE_PRO, PLANOS } from '@/config/planos';
import { useCadastrar } from '@/features/conta/mutations';
import { useI18n } from '@/i18n';
import { useRegiaoDoServidor } from '@/i18n/use-regiao-do-servidor';
import { cn } from '@/lib/utils';

/*
 * /cadastro (migration 013): uma Administradora se cadastra pelo site e testa o Pro por 14 dias. Sem senha aqui: o
 * servidor manda um link de confirmação (a página /convite), e criar a senha por ele confirma o e-mail e começa o teste.
 * A resposta do servidor é sempre a mesma (não diz se o e-mail já existe); a tela vira "Confira seu e-mail".
 */

const MAX_NOME = 100;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const REENVIO_S = 60;
const PRO = PLANOS.find((p) => p.id === 'pro');

const linkClasses =
  'rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50';

/** O que vem no teste (números do planos.js). `claro`: no painel colorido da marca (desktop). */
function BlocoTeste({ claro = false, className }) {
  const { t } = useI18n();
  const itens = [
    t('auth.cadastro.teste.firewalls', { n: PRO?.firewallsIncluidos ?? 20 }),
    t('auth.cadastro.teste.ilimitados'),
    t('auth.cadastro.teste.historico'),
  ];
  return (
    <div className={cn('space-y-4', className)}>
      <p
        className={cn(
          'font-semibold',
          claro ? 'text-3xl leading-tight text-[#4a1d63] dark:text-[#ecdcf7]' : 'text-base text-foreground'
        )}
      >
        {t('auth.cadastro.testeTitulo', { dias: DIAS_TESTE_PRO })}
      </p>
      <ul className={cn(claro ? 'space-y-4' : 'space-y-2')}>
        {itens.map((texto) => (
          <li
            key={texto}
            className={cn(
              'flex items-start gap-2 text-sm',
              claro ? 'text-[#4a1d63]/90 dark:text-[#ecdcf7]/85' : 'text-muted-foreground'
            )}
          >
            <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{texto}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function validar({ empresa, nome, email }) {
  const erros = {};
  const e = empresa.trim();
  if (e.length < 2 || e.length > MAX_NOME) erros.empresa = 'empresa';
  const n = nome.trim();
  if (!n || n.length > MAX_NOME) erros.nome = 'nome';
  const m = email.trim();
  if (!EMAIL.test(m) || m.length > 254) erros.email = 'email';
  return erros;
}

/** Segundos que faltam até `ate` (atualiza a cada segundo enquanto > 0). */
function useContagem(ate) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    if (!ate) return undefined;
    const id = setInterval(() => {
      const n = Date.now();
      setAgora(n);
      if (n >= ate) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [ate]);
  return ate ? Math.max(0, Math.ceil((ate - agora) / 1000)) : 0;
}

export function CadastroPage() {
  const { t, idioma } = useI18n();
  const c = (chave, vars) => t(`auth.cadastro.${chave}`, vars);
  useRegiaoDoServidor();
  // Quando o formulário abriu (anti-robô: o servidor descarta envios em menos de 3 s).
  const [abertoEm] = useState(() => Date.now());
  const refs = { empresa: useRef(null), nome: useRef(null), email: useRef(null) };
  const [form, setForm] = useState({ empresa: '', nome: '', email: '' });
  const [site, setSite] = useState('');
  const [erros, setErros] = useState({});
  const [tentou, setTentou] = useState(false);
  const [enviadoPara, setEnviadoPara] = useState(null);
  const [reenviarApos, setReenviarApos] = useState(null);
  const faltam = useContagem(reenviarApos);
  const { mutateAsync: cadastrar, isPending } = useCadastrar();
  const tituloConfira = useRef(null);

  useEffect(() => {
    if (enviadoPara) tituloConfira.current?.focus();
  }, [enviadoPara]);

  const mudar = (campo) => (e) => {
    const valor = e.target.value;
    setForm((f) => {
      const novo = { ...f, [campo]: valor };
      if (tentou) setErros(validar(novo));
      return novo;
    });
  };

  const enviar = async (dados) => {
    try {
      await cadastrar({
        empresa: dados.empresa.trim(),
        nome: dados.nome.trim(),
        email: dados.email.trim(),
        idioma,
        site,
        abertoHa: Date.now() - abertoEm,
      });
      setReenviarApos(Date.now() + REENVIO_S * 1000);
      return true;
    } catch (error) {
      toast.error(
        error.code === 'limite_cadastros'
          ? c('limite')
          : error.status === 0
            ? t('comum.erros.conexao')
            : error.status === 400 && error.message
              ? error.message
              : c('erroPadrao')
      );
      return false;
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setTentou(true);
    const encontrados = validar(form);
    setErros(encontrados);
    const primeiro = ['empresa', 'nome', 'email'].find((campo) => encontrados[campo]);
    if (primeiro) {
      refs[primeiro].current?.focus();
      return;
    }
    if (await enviar(form)) setEnviadoPara(form.email.trim().toLowerCase());
  };

  const reenviar = async () => {
    if (faltam > 0 || isPending) return;
    if (await enviar(form)) toast.success(c('confira.reenviado', { email: enviadoPara }));
  };

  const outroEmail = () => {
    setEnviadoPara(null);
    setReenviarApos(null);
    setTimeout(() => refs.email.current?.focus(), 0);
  };

  const campo = (nome, props) => {
    const erroId = `cadastro-${nome}-erro`;
    const ajudaId = props.ajuda ? `cadastro-${nome}-ajuda` : null;
    return (
      <div className="space-y-2">
        <Label htmlFor={`cadastro-${nome}`}>{c(nome)}</Label>
        <Input
          ref={refs[nome]}
          id={`cadastro-${nome}`}
          name={nome}
          className="h-10"
          value={form[nome]}
          onChange={mudar(nome)}
          disabled={isPending}
          aria-invalid={Boolean(erros[nome])}
          aria-describedby={[ajudaId, erros[nome] ? erroId : null].filter(Boolean).join(' ') || undefined}
          required
          {...props.input}
        />
        {props.ajuda && (
          <p id={ajudaId} className="text-xs text-muted-foreground">
            {props.ajuda}
          </p>
        )}
        {erros[nome] && (
          <p id={erroId} className="text-sm text-destructive">
            {c(`erros.${nome}`)}
          </p>
        )}
      </div>
    );
  };

  return (
    <AuthLayout painel={<BlocoTeste claro className="max-w-md" />}>
      {enviadoPara ? (
        <div className="space-y-6" aria-live="polite">
          <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <MailCheck className="size-6" aria-hidden="true" />
          </span>
          <div className="space-y-2">
            <h1 ref={tituloConfira} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
              {c('confira.titulo')}
            </h1>
            <p className="text-sm [overflow-wrap:anywhere]">{c('confira.texto', { email: enviadoPara })}</p>
            <p className="text-sm text-muted-foreground">{c('confira.spam')}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-10 w-full"
            onClick={reenviar}
            disabled={faltam > 0 || isPending}
          >
            {isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RotateCw aria-hidden="true" />}
            {faltam > 0 ? c('confira.reenviarEm', { s: faltam }) : c('confira.reenviar')}
          </Button>
          <p className="text-center text-sm">
            <button type="button" className={linkClasses} onClick={outroEmail}>
              {c('confira.outroEmail')}
            </button>
          </p>
        </div>
      ) : (
        <>
          <div className="space-y-2 text-center lg:text-left">
            <h1 className="text-2xl font-semibold tracking-tight">{c('titulo')}</h1>
            <p className="text-sm text-muted-foreground">{c('subtitulo')}</p>
          </div>

          {/* Celular e tablet: o painel da marca some, então o que vem no teste fica aqui. */}
          <BlocoTeste className="mt-6 rounded-lg border bg-muted/40 p-4 lg:hidden" />

          <form onSubmit={handleSubmit} className="mt-8 space-y-5" noValidate>
            {campo('empresa', {
              ajuda: c('empresaAjuda'),
              input: { autoComplete: 'organization', maxLength: MAX_NOME, autoFocus: true },
            })}
            {campo('nome', { input: { autoComplete: 'name', maxLength: MAX_NOME } })}
            {campo('email', {
              ajuda: c('semSenha'),
              input: { type: 'email', inputMode: 'email', autoComplete: 'email', maxLength: 254 },
            })}

            {/* Honeypot: fora da tela (não display:none, que alguns robôs pulam), fora do Tab e dos leitores de tela. */}
            <div className="sr-only" aria-hidden="true">
              <label htmlFor="cadastro-site">{c('site')}</label>
              <input
                id="cadastro-site"
                name="site"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={site}
                onChange={(e) => setSite(e.target.value)}
              />
            </div>

            <Button type="submit" className="h-10 w-full" disabled={isPending}>
              {isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
              {isPending ? c('enviando') : c('enviar')}
            </Button>
          </form>

          <div className="mt-8 space-y-3 text-center text-sm text-muted-foreground">
            <p>{c('cliente')}</p>
            <p>
              {c('jaTem')}{' '}
              <Link to="/login" className={linkClasses}>
                {c('entrar')}
              </Link>
            </p>
          </div>
        </>
      )}
    </AuthLayout>
  );
}
