import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Loader2, LogIn } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useI18n } from '@/i18n';
import { normalizarCodigo } from '@/lib/mfa';

/**
 * Segunda etapa do login (022): o código do app (envia sozinho ao completar 6 dígitos, uma vez por valor) ou um código
 * de recuperação. O desafio só existe no estado da página. `onVoltar(aviso?)` volta para a senha.
 */
export function CodigoLoginForm({ desafio, onVoltar }) {
  const { confirmarMfa } = useAuth();
  const { t } = useI18n();
  const l = (chave) => t(`auth.login.mfa.${chave}`);
  const [recuperacao, setRecuperacao] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const campo = useRef(null);
  const enviadoSozinho = useRef(new Set());

  const valido = normalizarCodigo(codigo)?.tipo === (recuperacao ? 'recuperacao' : 'totp');

  const enviar = async (texto) => {
    if (enviando) return;
    setEnviando(true);
    setErro('');
    const r = await confirmarMfa(desafio, normalizarCodigo(texto).valor);
    if (r.success) {
      // O PublicOnlyRoute leva para a rota pedida (ou /tarefas).
      toast.success(t('auth.login.sucesso'));
      return;
    }
    if (r.code === 'mfa_desafio_invalido') {
      onVoltar(r.message);
      return;
    }
    setEnviando(false);
    // Sem conexão ou erro do servidor: o código continua no campo para tentar de novo.
    if (r.status >= 400 && r.status < 500) setCodigo('');
    setErro(r.status === 0 ? t('comum.erros.conexao') : r.message);
    campo.current?.focus();
  };

  const mudar = (e) => {
    const texto = e.target.value;
    setCodigo(texto);
    setErro('');
    const lido = normalizarCodigo(texto);
    if (recuperacao || lido?.tipo !== 'totp' || enviadoSozinho.current.has(lido.valor)) return;
    enviadoSozinho.current.add(lido.valor);
    enviar(texto);
  };

  const trocarTipo = () => {
    setRecuperacao((v) => !v);
    setCodigo('');
    setErro('');
  };

  return (
    <>
      <div className="space-y-2 text-center lg:text-left">
        <h1 className="text-2xl font-semibold tracking-tight">{l('titulo')}</h1>
        <p className="text-sm text-muted-foreground">{l(recuperacao ? 'subtituloRecuperacao' : 'subtitulo')}</p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valido) enviar(codigo);
        }}
        className="mt-8 space-y-5"
        noValidate
      >
        <div className="space-y-2">
          <Label htmlFor="login-codigo">{l(recuperacao ? 'codigoRecuperacao' : 'codigo')}</Label>
          {/* `readOnly` no envio, e não `disabled`: o foco fica no campo. A `key` refoca ao trocar de tipo. */}
          <Input
            key={recuperacao ? 'recuperacao' : 'app'}
            ref={campo}
            id="login-codigo"
            type="text"
            inputMode={recuperacao ? 'text' : 'numeric'}
            autoComplete={recuperacao ? 'off' : 'one-time-code'}
            autoCapitalize={recuperacao ? 'characters' : 'off'}
            spellCheck={false}
            maxLength={40}
            placeholder={recuperacao ? 'XXXX-XXXX-XXXX-XXXX' : '000000'}
            className={recuperacao ? 'h-11 font-mono' : 'h-11 text-center font-mono text-lg tracking-[0.4em]'}
            value={codigo}
            onChange={mudar}
            readOnly={enviando}
            autoFocus
            required
            aria-invalid={Boolean(erro) || undefined}
            aria-describedby={erro ? 'login-codigo-erro' : undefined}
          />
          {erro && (
            <p id="login-codigo-erro" role="alert" className="text-xs font-medium text-destructive">
              {erro}
            </p>
          )}
        </div>

        <Button type="submit" className="h-10 w-full" disabled={!valido || enviando}>
          {enviando ? <Loader2 className="animate-spin" aria-hidden="true" /> : <LogIn aria-hidden="true" />}
          {t(enviando ? 'auth.login.verificando' : 'auth.login.entrar')}
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="ghost" className="h-10 px-2" onClick={() => onVoltar()} disabled={enviando}>
            <ArrowLeft aria-hidden="true" />
            {l('voltar')}
          </Button>
          <Button type="button" variant="link" className="h-10 px-2" onClick={trocarTipo} disabled={enviando}>
            {l(recuperacao ? 'usarApp' : 'usarRecuperacao')}
          </Button>
        </div>
      </form>

      <p className="mt-6 text-sm text-muted-foreground">
        {l('ajuda')}{' '}
        <Link
          to="/contato"
          className="rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {l('suporte')}
        </Link>
        .
      </p>
    </>
  );
}
