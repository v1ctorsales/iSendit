import { Suspense, lazy, useEffect, useId, useState } from 'react';
import { Copy, Loader2, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { FormField } from '@/components/forms/form-layout';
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
import { Skeleton } from '@/components/ui/skeleton';
import { useMfaConfirmar, useMfaIniciar } from '@/features/conta/mutations';
import { useI18n } from '@/i18n';
import { copyText } from '@/lib/clipboard';
import { agruparSegredo, normalizarCodigo } from '@/lib/mfa';
import { CodigosRecuperacao } from './mfa-codigos';
import { TRAVADO } from './mfa-travado';

// Desenhado aqui no navegador (o segredo nunca vai a um serviço de QR). Se o arquivo não baixar, resta o segredo escrito.
const QRCodeSVG = lazy(() =>
  import('qrcode.react').then((m) => ({ default: m.QRCodeSVG })).catch(() => ({ default: () => null }))
);

function Rodape({ onCancelar, enviando, desabilitado, rotulo }) {
  const { t } = useI18n();
  return (
    <DialogFooter>
      <Button type="button" variant="outline" className="h-11 sm:h-10" onClick={onCancelar} disabled={enviando}>
        {t('app.cancelar')}
      </Button>
      <Button type="submit" className="h-11 sm:h-10" disabled={desabilitado || enviando}>
        {enviando && <Loader2 className="animate-spin" aria-hidden="true" />}
        {rotulo}
      </Button>
    </DialogFooter>
  );
}

function PassoSenha({ iniciar, enviando, onPronto, onFechar }) {
  const { t } = useI18n();
  const s = (chave) => t(`configuracoes.seguranca.${chave}`);
  const id = useId();
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');

  const enviar = async (e) => {
    e.preventDefault();
    if (!senha || enviando) return;
    try {
      onPronto(await iniciar(senha));
    } catch (err) {
      if (err.code === 'mfa_ja_ativa') {
        toast.info(err.message);
        onFechar();
      } else setErro(err.message);
    }
  };

  return (
    <form onSubmit={enviar} className="grid gap-4" noValidate>
      <FormField id={id} label={s('senhaAtual')} error={erro}>
        <Input
          id={id}
          type="password"
          autoComplete="current-password"
          className="h-10"
          value={senha}
          onChange={(e) => {
            setSenha(e.target.value);
            setErro('');
          }}
          autoFocus
          aria-invalid={Boolean(erro) || undefined}
          aria-describedby={erro ? `${id}-erro` : undefined}
        />
      </FormField>
      <Rodape onCancelar={onFechar} enviando={enviando} desabilitado={!senha} rotulo={s('mfa.continuar')} />
    </form>
  );
}

function PassoQr({ dados, confirmar, enviando, onPronto, onReiniciar, onFechar }) {
  const { t } = useI18n();
  const f = (chave) => t(`configuracoes.seguranca.mfa.${chave}`);
  const id = useId();
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState('');
  const valido = normalizarCodigo(codigo)?.tipo === 'totp';

  const copiar = async () => {
    try {
      await copyText(dados.segredo);
      toast.success(f('copiado'));
    } catch {
      toast.error(f('copiarErro'));
    }
  };

  const enviar = async (e) => {
    e.preventDefault();
    if (!valido || enviando) return;
    try {
      onPronto(await confirmar(normalizarCodigo(codigo).valor));
    } catch (err) {
      if (err.code === 'mfa_reinicie') {
        toast.error(err.message);
        onReiniciar();
      } else if (err.code === 'mfa_ja_ativa') {
        toast.info(err.message);
        onFechar();
      } else {
        setErro(err.message);
        if (err.code === 'mfa_codigo_invalido') setCodigo('');
        document.getElementById(id)?.focus();
      }
    }
  };

  return (
    <form onSubmit={enviar} className="grid min-w-0 gap-4" noValidate>
      {/* Fundo branco também no tema escuro: sem contraste, a câmera não lê. */}
      <div className="justify-self-center rounded-lg border bg-white p-3">
        <Suspense fallback={<Skeleton className="size-44" />}>
          <QRCodeSVG value={dados.otpauth} size={176} bgColor="#ffffff" fgColor="#000000" title={f('qrTitulo')} />
        </Suspense>
      </div>
      <Button asChild variant="outline" className="h-11 md:hidden">
        <a href={dados.otpauth}>
          <Smartphone aria-hidden="true" />
          {f('abrirNoApp')}
        </a>
      </Button>
      <details className="min-w-0 rounded-md border px-3 py-2 text-sm">
        <summary className="cursor-pointer rounded-sm py-1 font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {f('semQr')}
        </summary>
        <p className="mt-2 text-muted-foreground">{f('semQrTexto')}</p>
        <div className="mt-2 flex items-center gap-2">
          <code className="min-w-0 flex-1 font-mono text-sm">{agruparSegredo(dados.segredo)}</code>
          <Button type="button" variant="outline" className="h-11 shrink-0 sm:h-9" onClick={copiar}>
            <Copy aria-hidden="true" />
            {f('copiar')}
          </Button>
        </div>
      </details>
      <FormField id={id} label={f('codigoApp')} help={f('codigoAppAjuda')} error={erro}>
        <Input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={40}
          placeholder="000000"
          className="h-11 text-center font-mono text-lg tracking-[0.4em]"
          value={codigo}
          onChange={(e) => {
            setCodigo(e.target.value);
            setErro('');
          }}
          readOnly={enviando}
          aria-invalid={Boolean(erro) || undefined}
          aria-describedby={`${id}-${erro ? 'erro' : 'ajuda'}`}
        />
      </FormField>
      <Rodape onCancelar={onFechar} enviando={enviando} desabilitado={!valido} rotulo={f('ativar')} />
    </form>
  );
}

/** Montado só com o diálogo aberto: fechar descarta o segredo, os códigos e as respostas das mutations. */
function Conteudo({ onFechar, onTravar }) {
  const { t } = useI18n();
  const f = (chave) => t(`configuracoes.seguranca.mfa.${chave}`);
  const { mutateAsync: iniciar, isPending: iniciando, reset: esquecerInicio } = useMfaIniciar();
  const { mutateAsync: confirmar, isPending: confirmando, reset: esquecerCodigos } = useMfaConfirmar();
  const [dados, setDados] = useState(null);
  const [codigos, setCodigos] = useState(null);
  const passo = codigos ? 3 : dados ? 2 : 1;

  // Durante a confirmação também: fechar ali ligaria a verificação sem mostrar os códigos.
  const travado = confirmando || passo === 3;
  useEffect(() => onTravar(travado), [travado, onTravar]);
  useEffect(
    () => () => {
      esquecerInicio();
      esquecerCodigos();
    },
    [esquecerInicio, esquecerCodigos]
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>{f(`passo${passo}Titulo`)}</DialogTitle>
        <DialogDescription>{f(`passo${passo}Texto`)}</DialogDescription>
      </DialogHeader>
      {passo === 1 && <PassoSenha iniciar={iniciar} enviando={iniciando} onPronto={setDados} onFechar={onFechar} />}
      {passo === 2 && (
        <PassoQr
          dados={dados}
          confirmar={confirmar}
          enviando={confirmando}
          onPronto={(r) => {
            setCodigos(r.codigos);
            setDados(null);
          }}
          onReiniciar={() => setDados(null)}
          onFechar={onFechar}
        />
      )}
      {passo === 3 && (
        <CodigosRecuperacao
          codigos={codigos}
          onConcluir={() => {
            toast.success(f('ativada'));
            onFechar();
          }}
        />
      )}
    </>
  );
}

/** Ativar a verificação em duas etapas (022): senha, QR code e código, e os códigos de recuperação. */
export function MfaAtivarDialog({ open, onOpenChange }) {
  const [travado, setTravado] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(aberto) => (aberto || !travado) && onOpenChange(aberto)}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md" {...(travado ? TRAVADO : {})}>
        <Conteudo onFechar={() => onOpenChange(false)} onTravar={setTravado} />
      </DialogContent>
    </Dialog>
  );
}
