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
import { useEsqueciSenha } from '@/features/conta/mutations';
import { useI18n } from '@/i18n';

/** "Esqueci minha senha": account/forgotPassword, resultado mostrado no próprio Dialog. */
export function ForgotPasswordDialog({ open, onOpenChange, defaultEmail = '' }) {
  const { t } = useI18n();
  const e = (chave) => t(`auth.esqueci.${chave}`);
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
  // "Pronto! Se <strong>email</strong> estiver cadastrado…": o {email} fica sem valor e marca onde entra o <strong>.
  const [prontoAntes, prontoDepois] = e('pronto').split('{email}');

  const { mutateAsync: esqueciSenha } = useEsqueciSenha();

  const handleSubmit = async (evento) => {
    evento.preventDefault();
    if (!email.trim()) return;
    setStatus('sending');
    setErrorMessage('');

    try {
      await esqueciSenha(email.trim());
      setStatus('success');
    } catch (error) {
      setStatus('error');
      setErrorMessage(error.status === 0 ? e('erroConexao') : error.message || e('erroPadrao'));
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{e('titulo')}</DialogTitle>
          <DialogDescription>{e('descricao')}</DialogDescription>
        </DialogHeader>

        {status === 'success' ? (
          <div className="space-y-4">
            <div role="status" className="flex items-start gap-3 rounded-md bg-success/10 p-3 text-sm text-foreground">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
              <p>
                {prontoAntes}
                <strong className="font-semibold">{email.trim()}</strong>
                {prontoDepois}
              </p>
            </div>
            <DialogFooter>
              <Button className="h-10" onClick={() => handleOpenChange(false)}>
                {e('voltar')}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-2">
              <Label htmlFor="forgot-email">{e('email')}</Label>
              <Input
                id="forgot-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                className="h-10"
                value={email}
                onChange={(evento) => setEmail(evento.target.value)}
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
                {e('cancelar')}
              </Button>
              <Button type="submit" className="h-10" disabled={!email.trim() || status === 'sending'}>
                {status === 'sending' && <Loader2 className="animate-spin" aria-hidden="true" />}
                {status === 'sending' ? e('enviando') : e('enviar')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
