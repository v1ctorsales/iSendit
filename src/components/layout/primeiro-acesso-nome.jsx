import { useId, useState } from 'react';
import { Loader2 } from 'lucide-react';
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
import { useAtualizarMeusDados } from '@/features/conta/mutations';
import { MAX_NOME_USUARIO } from '@/features/usuarios/regras';
import { useI18n } from '@/i18n';

/**
 * Primeiro acesso sem nome (os usuários migrados na 012): um Dialog que só fecha depois de salvar o nome
 * (account/updateMeusDados). O nome aparece nas conversas dos chamados.
 */
export function PrimeiroAcessoNome({ open }) {
  const { t } = useI18n();
  const p = (chave) => t(`app.primeiroAcesso.${chave}`);
  const base = useId();
  const [nome, setNome] = useState('');
  const [erro, setErro] = useState('');
  const { mutateAsync: salvar, isPending } = useAtualizarMeusDados();

  const enviar = async (event) => {
    event.preventDefault();
    if (isPending) return;
    if (!nome.trim()) return setErro(p('informeNome'));
    try {
      await salvar(nome.trim());
    } catch (err) {
      setErro(err.message || t('app.erros.salvarDados'));
    }
  };

  return (
    <Dialog open={open}>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        className="sm:max-w-sm"
      >
        <form onSubmit={enviar} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{p('titulo')}</DialogTitle>
            <DialogDescription>{p('descricao')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor={`${base}-nome`}>{p('nome')}</Label>
            <Input
              id={`${base}-nome`}
              value={nome}
              maxLength={MAX_NOME_USUARIO}
              onChange={(e) => {
                setNome(e.target.value);
                setErro('');
              }}
              autoComplete="name"
              autoFocus
              required
              aria-invalid={Boolean(erro) || undefined}
              aria-describedby={erro ? `${base}-erro` : undefined}
              className="h-11 sm:h-10"
            />
            {erro && (
              <p id={`${base}-erro`} role="alert" className="text-xs font-medium text-destructive">
                {erro}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="submit" className="h-11 w-full sm:h-10 sm:w-auto" disabled={isPending}>
              {isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {t('app.salvar')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
