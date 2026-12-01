import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, Loader2, LogIn } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { AuthLayout } from '@/components/auth/auth-layout';
import { ForgotPasswordDialog } from '@/components/auth/forgot-password-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

function PageLogin() {
    const { login } = useAuth();
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [forgotOpen, setForgotOpen] = useState(false);

    const isButtonDisabled = username.trim() === '' || password.trim() === '';

    // Depois do login, o PublicOnlyRoute leva para a rota pedida (ou /tarefas).
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (isButtonDisabled) return;
        setIsLoading(true);
        try {
            const result = await login(username.trim(), password);
            if (result.success) {
                toast.success('Login realizado com sucesso!');
            } else {
                toast.error(result.message || 'Usuário ou senha incorretos');
                setIsLoading(false);
            }
        } catch (error) {
            console.error('Erro na autenticação:', error);
            toast.error('Erro na autenticação');
            setIsLoading(false);
        }
    };

    return (
        <AuthLayout>
            <div className="space-y-2 text-center lg:text-left">
                <h1 className="text-2xl font-semibold tracking-tight">Entrar</h1>
                <p className="text-sm text-muted-foreground">Use o e-mail e a senha da sua empresa.</p>
            </div>

            <form onSubmit={handleSubmit} className="mt-8 space-y-5" noValidate>
                <div className="space-y-2">
                    <Label htmlFor="login-email">E-mail</Label>
                    <Input
                        id="login-email"
                        type="email"
                        inputMode="email"
                        autoComplete="username"
                        className="h-10"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        disabled={isLoading}
                        required
                    />
                </div>

                <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="login-senha">Senha</Label>
                        <Button
                            type="button"
                            variant="link"
                            className="h-auto p-0 text-sm"
                            onClick={() => setForgotOpen(true)}
                        >
                            Esqueci minha senha
                        </Button>
                    </div>
                    <div className="relative">
                        <Input
                            id="login-senha"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            className="h-10 pr-11"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            disabled={isLoading}
                            required
                        />
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="absolute top-0.5 right-0.5 text-muted-foreground"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                            aria-pressed={showPassword}
                        >
                            {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                        </Button>
                    </div>
                </div>

                <Button type="submit" className="h-10 w-full" disabled={isButtonDisabled || isLoading}>
                    {isLoading ? (
                        <Loader2 className="animate-spin" aria-hidden="true" />
                    ) : (
                        <LogIn aria-hidden="true" />
                    )}
                    {isLoading ? 'Verificando…' : 'Entrar'}
                </Button>
            </form>

            <p className="mt-8 text-center text-sm text-muted-foreground">
                Ainda não tem conta?{' '}
                <Link
                    to="/precos"
                    className="rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                    Criar uma conta
                </Link>
            </p>

            <ForgotPasswordDialog open={forgotOpen} onOpenChange={setForgotOpen} defaultEmail={username.trim()} />
        </AuthLayout>
    );
}

export default PageLogin;
