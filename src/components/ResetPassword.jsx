import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { useNovaSenha, useValidarReset } from '@/features/conta/mutations';
import { AuthLayout } from '@/components/auth/auth-layout';
import { NovaSenhaForm } from '@/components/auth/nova-senha-form';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

const REDIRECT_MS = 2000;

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
  const [done, setDone] = useState(false);
  const redirectTimer = useRef(null);

  useEffect(() => () => clearTimeout(redirectTimer.current), []);

  const gravar = async (password) => {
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
      throw error;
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
      <NovaSenhaForm
        idPrefix="reset"
        onSubmit={gravar}
        rotuloEnviar={r('redefinir')}
        rotuloEnviando={r('redefinindo')}
        depois={
          <p className="text-center text-sm">
            <Link
              to="/login"
              className="rounded-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {r('voltarLogin')}
            </Link>
          </p>
        }
      />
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
