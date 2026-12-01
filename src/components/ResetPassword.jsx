import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, CheckCircle2, Circle, Loader2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { AuthLayout } from '@/components/auth/auth-layout';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const MIN_LENGTH = 6;
const REDIRECT_MS = 2000;

function Regra({ ok, children }) {
    return (
        <li className={cn('flex items-center gap-2 text-sm', ok ? 'text-success' : 'text-muted-foreground')}>
            {ok ? <Check className="size-4" aria-hidden="true" /> : <Circle className="size-4" aria-hidden="true" />}
            <span>{children}</span>
            <span className="sr-only">{ok ? '(atendida)' : '(pendente)'}</span>
        </li>
    );
}

function LinkLogin({ variant = 'outline' }) {
    return (
        <Link to="/login" className={cn(buttonVariants({ variant }), 'h-10 w-full')}>
            <ArrowLeft aria-hidden="true" />
            Voltar para o login
        </Link>
    );
}

const ResetPassword = () => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const token = searchParams.get('token');

    // Resultado da validação, com o token a que se refere: enquanto não bate com o da URL, está validando.
    const [checked, setChecked] = useState({ token: null, status: null });
    const tokenStatus = !token ? 'invalid' : checked.token === token ? checked.status : 'validating'; // validating | valid | invalid
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [done, setDone] = useState(false);
    const redirectTimer = useRef(null);

    useEffect(() => {
        if (!token) return undefined;
        let cancelled = false;

        (async () => {
            try {
                const response = await fetch('/api/handleAccount', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'validateToken', token }),
                });
                const data = await response.json().catch(() => ({}));
                if (!cancelled) setChecked({ token, status: response.ok && data.valid ? 'valid' : 'invalid' });
            } catch (error) {
                console.error('Erro na verificação do token:', error);
                if (!cancelled) setChecked({ token, status: 'invalid' });
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [token]);

    useEffect(() => () => clearTimeout(redirectTimer.current), []);

    const temTamanho = password.length >= MIN_LENGTH;
    const saoIguais = password.length > 0 && password === confirmPassword;
    const podeEnviar = temTamanho && saoIguais && !isSubmitting;

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!temTamanho) return toast.error(`A senha deve ter pelo menos ${MIN_LENGTH} caracteres.`);
        if (!saoIguais) return toast.error('As senhas não coincidem.');

        setIsSubmitting(true);
        try {
            const response = await fetch('/api/handleAccount', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'setNewPassword', token, newPassword: password }),
            });
            const data = await response.json().catch(() => ({}));

            if (response.ok) {
                setDone(true);
                toast.success('Senha redefinida com sucesso!');
                redirectTimer.current = setTimeout(() => navigate('/login', { replace: true }), REDIRECT_MS);
            } else {
                toast.error(data.message || 'Erro ao redefinir a senha.');
                setIsSubmitting(false);
            }
        } catch (error) {
            console.error('Erro ao redefinir a senha:', error);
            toast.error('Ocorreu um erro ao redefinir a senha.');
            setIsSubmitting(false);
        }
    };

    let conteudo;

    if (tokenStatus === 'validating') {
        conteudo = (
            <div role="status" aria-live="polite" className="space-y-5">
                <span className="sr-only">Validando o link…</span>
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
                        <p className="font-medium">Link inválido ou expirado</p>
                        <p className="text-foreground/80">
                            Solicite um novo link em “Esqueci minha senha”, na tela de login. O link vale por 30 minutos.
                        </p>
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
                        <p className="font-medium">Senha redefinida</p>
                        <p className="text-muted-foreground">Levando você para o login…</p>
                    </div>
                </div>
                <LinkLogin />
            </div>
        );
    } else {
        conteudo = (
            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                <div className="space-y-2">
                    <Label htmlFor="reset-senha">Nova senha</Label>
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
                    <Label htmlFor="reset-confirmar">Confirme a senha</Label>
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
                    <Regra ok={temTamanho}>Pelo menos {MIN_LENGTH} caracteres</Regra>
                    <Regra ok={saoIguais}>As duas senhas são iguais</Regra>
                </ul>

                <Button type="submit" className="h-10 w-full" disabled={!podeEnviar}>
                    {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
                    {isSubmitting ? 'Redefinindo…' : 'Redefinir senha'}
                </Button>

                <p className="text-center text-sm">
                    <Link
                        to="/login"
                        className="rounded-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    >
                        Voltar para o login
                    </Link>
                </p>
            </form>
        );
    }

    return (
        <AuthLayout>
            <div className="mb-8 space-y-2 text-center lg:text-left">
                <h1 className="text-2xl font-semibold tracking-tight">Redefinir senha</h1>
                <p className="text-sm text-muted-foreground">Crie uma nova senha para acessar o iSendIt.</p>
            </div>
            {conteudo}
        </AuthLayout>
    );
};

export default ResetPassword;
