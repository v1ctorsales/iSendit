import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, CheckCircle2, Circle, Loader2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { useNovaSenha, useValidarReset } from '@/features/conta/mutations';
import { AuthLayout } from '@/components/auth/auth-layout';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

const MIN_LENGTH = 6;
const REDIRECT_MS = 2000;

function Regra({ ok, children }) {
  const { t } = useI18n();
  return (
    <li className={cn('flex items-center gap-2 text-sm', ok ? 'text-success' : 'text-muted-foreground')}>
      {ok ? <Check className="size-4" aria-hidden="true" /> : <Circle className="size-4" aria-hidden="true" />}
      <span>{children}</span>
      <span className="sr-only">{ok ? t('auth.reset.atendida') : t('auth.reset.pendente')}</span>
    </li>
  );
}

function LinkLogin({ variant = 'outline' }) {
  const { t } = useI18n();
  return (
    <Link to="/login" className={cn(buttonVariants({ variant }), 'h-10 w-full')}>
      <ArrowLeft aria-hidden="true" />
      {t('auth.reset.voltarLogin')}
    </Link>
  );
}

const ResetPassword = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t } = useI18n();
  const r = (chave, vars) => t(`auth.reset.${chave}`, vars);
  const token = searchParams.get('token');

  const validacao = useValidarReset(token);
  // validating | valid | invalid (erro definitivo ou de rede depois dos retries = inválido, como antes)
  const tokenStatus = !token
    ? 'invalid'
    : validacao.isPending
      ? 'validating'
      : validacao.data === true
        ? 'valid'
        : 'invalid';
  const { mutateAsync: gravarSenha } = useNovaSenha();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const redirectTimer = useRef(null);

  useEffect(() => () => clearTimeout(redirectTimer.current), []);

  const temTamanho = password.length >= MIN_LENGTH;
  const saoIguais = password.length > 0 && password === confirmPassword;
  const podeEnviar = temTamanho && saoIguais && !isSubmitting;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!temTamanho) return toast.error(r('erroTamanho', { n: MIN_LENGTH }));
    if (!saoIguais) return toast.error(r('erroIguais'));

    setIsSubmitting(true);
    try {
      await gravarSenha({ token, newPassword: password });
      setDone(true);
      toast.success(r('sucesso'));
      redirectTimer.current = setTimeout(() => navigate('/login', { replace: true }), REDIRECT_MS);
    } catch (error) {
      // Erros conhecidos no idioma ativo; os de validação do servidor ainda vêm em pt-BR (fase 2).
      const mensagem =
        error.code === 'reset_invalido'
          ? r('invalidoToast')
          : error.status === 0
            ? t('comum.erros.conexao')
            : error.message || r('erroPadrao');
      toast.error(mensagem);
      setIsSubmitting(false);
    }
  };

  let conteudo;

  if (tokenStatus === 'validating') {
    conteudo = (
      <div role="status" aria-live="polite" className="space-y-5">
        <span className="sr-only">{r('validando')}</span>
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  } else if (tokenStatus === 'invalid') {
    conteudo = (
      <div className="space-y-6">
        <div role="alert" className="flex items-start gap-3 rounded-md bg-destructive/10 p-4 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-medium">{r('invalidoTitulo')}</p>
            <p className="text-foreground/80">{r('invalidoTexto')}</p>
          </div>
        </div>
        <LinkLogin variant="default" />
      </div>
    );
  } else if (done) {
    conteudo = (
      <div className="space-y-6">
        <div role="status" className="flex items-start gap-3 rounded-md bg-success/10 p-4 text-sm">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-medium">{r('redefinida')}</p>
            <p className="text-muted-foreground">{r('levando')}</p>
          </div>
        </div>
        <LinkLogin />
      </div>
    );
  } else {
    conteudo = (
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div className="space-y-2">
          <Label htmlFor="reset-senha">{r('novaSenha')}</Label>
          <Input
            id="reset-senha"
            type="password"
            autoComplete="new-password"
            className="h-10"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-describedby="reset-regras"
            disabled={isSubmitting}
            autoFocus
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="reset-confirmar">{r('confirmar')}</Label>
          <Input
            id="reset-confirmar"
            type="password"
            autoComplete="new-password"
            className="h-10"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            aria-describedby="reset-regras"
            aria-invalid={confirmPassword.length > 0 && !saoIguais ? true : undefined}
            disabled={isSubmitting}
            required
          />
        </div>

        <ul id="reset-regras" aria-live="polite" className="space-y-1.5 rounded-md bg-muted p-3">
          <Regra ok={temTamanho}>{r('regraTamanho', { n: MIN_LENGTH })}</Regra>
          <Regra ok={saoIguais}>{r('regraIguais')}</Regra>
        </ul>

        <Button type="submit" className="h-10 w-full" disabled={!podeEnviar}>
          {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
          {isSubmitting ? r('redefinindo') : r('redefinir')}
        </Button>

        <p className="text-center text-sm">
          <Link
            to="/login"
            className="rounded-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {r('voltarLogin')}
          </Link>
        </p>
      </form>
    );
  }

  return (
    <AuthLayout>
      <div className="mb-8 space-y-2 text-center lg:text-left">
        <h1 className="text-2xl font-semibold tracking-tight">{r('titulo')}</h1>
        <p className="text-sm text-muted-foreground">{r('subtitulo')}</p>
      </div>
      {conteudo}
    </AuthLayout>
  );
};

export default ResetPassword;
