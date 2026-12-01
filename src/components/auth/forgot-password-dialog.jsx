import { useState } from 'react';
import { CheckCircle2, Loader2, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** "Esqueci minha senha": mesma chamada de antes, resultado mostrado no próprio Dialog. */
export function ForgotPasswordDialog({ open, onOpenChange, defaultEmail = '' }) {
  const [email, setEmail] = useState(defaultEmail);
  const [status, setStatus] = useState('idle'); // idle | sending | success | error
  const [errorMessage, setErrorMessage] = useState('');

  // Cada abertura começa limpa, com o e-mail já digitado no login (ajuste durante o render, sem efeito).
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setEmail(defaultEmail);
      setStatus('idle');
      setErrorMessage('');
    }
  }

  const handleOpenChange = (next) => onOpenChange(next);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim()) return;
    setStatus('sending');
    setErrorMessage('');

    try {
      const response = await fetch('/api/handleAccount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'forgetPassword', email: email.trim() }),
      });
      if (response.ok) {
        setStatus('success');
      } else {
        setStatus('error');
        setErrorMessage('Não foi possível enviar as instruções de recuperação.');
      }
    } catch (error) {
      console.error('Erro ao solicitar recuperação de senha:', error);
      setStatus('error');
      setErrorMessage('Ocorreu um erro ao enviar o e-mail de recuperação. Verifique sua conexão.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Esqueci minha senha</DialogTitle>
          <DialogDescription>
            Informe o e-mail da sua empresa. Se ele estiver cadastrado, enviaremos um link para criar uma nova senha.
          </DialogDescription>
        </DialogHeader>

        {status === 'success' ? (
          <div className="space-y-4">
            <div role="status" className="flex items-start gap-3 rounded-md bg-success/10 p-3 text-sm text-foreground">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
              <p>
                Pronto! Se <strong className="font-semibold">{email.trim()}</strong> estiver cadastrado, você vai
                receber as instruções em alguns minutos. O link vale por 30 minutos.
              </p>
            </div>
            <DialogFooter>
              <Button className="h-10" onClick={() => handleOpenChange(false)}>
                Voltar ao login
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-2">
              <Label htmlFor="forgot-email">E-mail</Label>
              <Input
                id="forgot-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                className="h-10"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={status === 'sending'}
                aria-invalid={status === 'error' || undefined}
                aria-describedby={status === 'error' ? 'forgot-error' : undefined}
                autoFocus
                required
              />
            </div>

            {status === 'error' && (
              <div
                id="forgot-error"
                role="alert"
                className="flex items-start gap-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
              >
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <p>{errorMessage}</p>
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="h-10"
                onClick={() => handleOpenChange(false)}
                disabled={status === 'sending'}
              >
                Cancelar
              </Button>
              <Button type="submit" className="h-10" disabled={!email.trim() || status === 'sending'}>
                {status === 'sending' && <Loader2 className="animate-spin" aria-hidden="true" />}
                {status === 'sending' ? 'Enviando…' : 'Enviar link'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
