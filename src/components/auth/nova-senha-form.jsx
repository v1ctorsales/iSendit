import { useState } from 'react';
import { Check, Circle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useI18n } from '@/i18n';
import { SENHA_ESPECIAL, SENHA_MIN } from '@/lib/senha';
import { cn } from '@/lib/utils';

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

/**
 * Nova senha + confirmação, com as regras à vista (redefinir senha, aceitar convite e trocar a senha logado).
 * `onSubmit(senha)`: async; se lançar, o formulário volta a aceitar envio (a tela mostra o erro).
 * `antes`: campos extras no topo (ex.: o e-mail só leitura do convite, o nome, a senha atual). Com campos que a pessoa
 * preenche antes, `focarSenha={false}` (o foco fica no primeiro deles) e `extrasValidos` diz se eles estão prontos.
 */
export function NovaSenhaForm({
  idPrefix,
  onSubmit,
  rotuloEnviar,
  rotuloEnviando,
  antes,
  depois,
  focarSenha = true,
  extrasValidos = true,
}) {
  const { t } = useI18n();
  const r = (chave, vars) => t(`auth.reset.${chave}`, vars);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const temTamanho = password.length >= SENHA_MIN;
  const temEspecial = SENHA_ESPECIAL.test(password);
  const saoIguais = password.length > 0 && password === confirmPassword;
  const podeEnviar = temTamanho && temEspecial && saoIguais && extrasValidos && !isSubmitting;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!temTamanho) return toast.error(r('erroTamanho', { n: SENHA_MIN }));
    if (!temEspecial) return toast.error(r('erroEspecial'));
    if (!saoIguais) return toast.error(r('erroIguais'));
    setIsSubmitting(true);
    try {
      await onSubmit(password);
    } catch {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {antes}
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-senha`}>{r('novaSenha')}</Label>
        <Input
          id={`${idPrefix}-senha`}
          type="password"
          autoComplete="new-password"
          className="h-10"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-describedby={`${idPrefix}-regras`}
          disabled={isSubmitting}
          autoFocus={focarSenha}
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-confirmar`}>{r('confirmar')}</Label>
        <Input
          id={`${idPrefix}-confirmar`}
          type="password"
          autoComplete="new-password"
          className="h-10"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          aria-describedby={`${idPrefix}-regras`}
          aria-invalid={confirmPassword.length > 0 && !saoIguais ? true : undefined}
          disabled={isSubmitting}
          required
        />
      </div>

      <ul id={`${idPrefix}-regras`} aria-live="polite" className="space-y-1.5 rounded-md bg-muted p-3">
        <Regra ok={temTamanho}>{r('regraTamanho', { n: SENHA_MIN })}</Regra>
        <Regra ok={temEspecial}>{r('regraEspecial')}</Regra>
        <Regra ok={saoIguais}>{r('regraIguais')}</Regra>
      </ul>

      <Button type="submit" className="h-10 w-full" disabled={!podeEnviar}>
        {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
        {isSubmitting ? rotuloEnviando : rotuloEnviar}
      </Button>
      {depois}
    </form>
  );
}
