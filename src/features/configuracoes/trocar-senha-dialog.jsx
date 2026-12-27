import { useId, useState } from 'react';
import { toast } from 'sonner';
import { NovaSenhaForm } from '@/components/auth/nova-senha-form';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTrocarSenha } from '@/features/conta/mutations';
import { useI18n } from '@/i18n';

/** "Trocar senha" (Dialog): senha atual, nova e confirmar. Sucesso: o token salvo vira o novo. */
export function TrocarSenhaDialog({ open, onOpenChange }) {
  const { t } = useI18n();
  const m = (chave) => t(`configuracoes.seguranca.${chave}`);
  const base = useId();
  const [atual, setAtual] = useState('');
  const [erro, setErro] = useState('');
  const { mutateAsync: trocar } = useTrocarSenha();

  // Cada abertura começa limpa.
  const [abertoAntes, setAbertoAntes] = useState(open);
  if (open !== abertoAntes) {
    setAbertoAntes(open);
    if (open) {
      setAtual('');
      setErro('');
    }
  }

  const enviar = async (novaSenha) => {
    try {
      const r = await trocar({ senhaAtual: atual, novaSenha });
      toast.success(r?.message || m('senhaAlterada'));
      onOpenChange(false);
    } catch (err) {
      setErro(err.message || t('app.erros.trocarSenha'));
      throw err;
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{m('trocarSenha')}</DialogTitle>
          <DialogDescription>{m('trocarSenhaDescricao')}</DialogDescription>
        </DialogHeader>
        {open && (
          <NovaSenhaForm
            idPrefix={`${base}-trocar`}
            focarSenha={false}
            extrasValidos={atual.length > 0}
            onSubmit={enviar}
            rotuloEnviar={m('trocarSenha')}
            rotuloEnviando={t('configuracoes.preferencias.salvando')}
            antes={
              <div className="space-y-2">
                <Label htmlFor={`${base}-atual`}>{m('senhaAtual')}</Label>
                <Input
                  id={`${base}-atual`}
                  type="password"
                  autoComplete="current-password"
                  className="h-10"
                  value={atual}
                  onChange={(e) => {
                    setAtual(e.target.value);
                    setErro('');
                  }}
                  autoFocus
                  required
                  aria-invalid={Boolean(erro) || undefined}
                  aria-describedby={erro ? `${base}-atual-erro` : undefined}
                />
                {erro && (
                  <p id={`${base}-atual-erro`} role="alert" className="text-xs font-medium text-destructive">
                    {erro}
                  </p>
                )}
              </div>
            }
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
