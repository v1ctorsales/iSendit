import { useId, useState } from 'react';
import { Copy, Eye, EyeOff, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useI18n } from '@/i18n';
import { copyText } from '@/lib/clipboard';
import { ehLinhaPskPendente, gerarPsk, inserirPsk, problemaDaPsk } from '@/lib/psk';
import { cn } from '@/lib/utils';
import { ScriptBlock } from './script-block';

/**
 * Esconder com CSS num campo de texto, e não com type="password": assim o navegador não oferece salvar a chave (ele ignora
 * o autocomplete="off" em campo de senha). Sem suporte ao CSS, type="password".
 */
const ESCONDE_COM_CSS = typeof CSS !== 'undefined' && CSS.supports('-webkit-text-security', 'disc');

/** Gerenciadores de senha: 1Password, LastPass, Bitwarden e Dashlane. */
const SEM_GERENCIADOR = {
  'data-1p-ignore': 'true',
  'data-lpignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
};

/**
 * Script de um chamado de VPN (T2): a chave pré-compartilhada é informada aqui e entra só no texto copiado.
 *
 * SEGURANÇA: a chave vive APENAS neste useState e some ao desmontar (fechar o painel ou trocar de chamado). Nunca a passe
 * para URL, armazenamento, cache, contexto, console, toast ou requisição, nem ponha este campo dentro de um <form>.
 */
export function ScriptDaVpn({ script, formato }) {
  const { t } = useI18n();
  const id = useId();
  const [psk, setPsk] = useState('');
  const [visivel, setVisivel] = useState(false);
  const p = (chave, vars) => t(`tarefas.psk.${chave}`, vars);

  const problema = problemaDaPsk(psk);
  const erro = psk && problema ? p(`problemas.${problema.motivo}`, problema.vars) : null;

  const gerar = () => {
    setPsk(gerarPsk());
    toast.success(p('gerada'));
  };
  const copiarChave = async () => {
    try {
      await copyText(psk);
      toast.success(p('copiada'));
    } catch {
      toast.error(p('erroCopiar'));
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-2 rounded-lg border bg-muted/40 p-3">
        <Label htmlFor={`${id}-psk`}>{p('rotulo')}</Label>
        <div className="flex gap-2">
          <Input
            id={`${id}-psk`}
            type={visivel || ESCONDE_COM_CSS ? 'text' : 'password'}
            value={psk}
            onChange={(e) => setPsk(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck="false"
            {...SEM_GERENCIADOR}
            aria-invalid={Boolean(erro) || undefined}
            aria-describedby={cn(erro && `${id}-erro`, `${id}-aviso`)}
            className={cn('h-10 min-w-0 flex-1 font-mono', !visivel && '[-webkit-text-security:disc]')}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-10 shrink-0"
            onClick={() => setVisivel((v) => !v)}
            aria-label={p(visivel ? 'ocultar' : 'mostrar')}
          >
            {visivel ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          </Button>
        </div>
        <p
          id={`${id}-erro`}
          aria-live="polite"
          className={cn('text-xs font-medium break-words text-destructive', !erro && 'sr-only')}
        >
          {erro}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="h-10" onClick={gerar}>
            <KeyRound aria-hidden="true" />
            {p('gerar')}
          </Button>
          <Button type="button" variant="outline" className="h-10" onClick={copiarChave} disabled={Boolean(problema)}>
            <Copy aria-hidden="true" />
            {p('copiar')}
          </Button>
        </div>
        <p id={`${id}-aviso`} className="text-xs text-muted-foreground">
          {p('aviso')}
        </p>
      </div>
      <ScriptBlock
        script={script}
        formato={formato}
        transformar={(texto) => inserirPsk(texto, psk)}
        impedimento={problema && p(`impedimento.${psk ? 'invalida' : 'vazia'}`)}
        copiado={p('scriptCopiado')}
        destacar={ehLinhaPskPendente}
      />
    </div>
  );
}
