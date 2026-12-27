import { useEffect, useId, useState } from 'react';
import { Loader2 } from 'lucide-react';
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
import { useMfaDesativar, useMfaNovosCodigos } from '@/features/conta/mutations';
import { useI18n } from '@/i18n';
import { normalizarCodigo } from '@/lib/mfa';
import { CodigosRecuperacao } from './mfa-codigos';
import { TRAVADO } from './mfa-travado';

const DO_CODIGO = new Set(['mfa_codigo_invalido', 'mfa_codigo_usado']);

/** Montado só com o diálogo aberto: fechar descarta senha, código e a resposta das mutations. */
function Conteudo({ acao, onFechar, onTravar }) {
  const { t } = useI18n();
  const s = (chave) => t(`configuracoes.seguranca.${chave}`);
  const f = (chave) => s(`mfa.${chave}`);
  const base = useId();
  const desativar = useMfaDesativar();
  const novosCodigos = useMfaNovosCodigos();
  const { mutateAsync: executar, isPending, reset: esquecer } = acao === 'desativar' ? desativar : novosCodigos;
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState({});
  const [codigos, setCodigos] = useState(null);
  const valido = senha && normalizarCodigo(codigo);

  // Enquanto gera, também: fechar ali trocaria os códigos sem mostrar os novos.
  const travado = isPending || Boolean(codigos);
  useEffect(() => onTravar(travado), [travado, onTravar]);
  useEffect(() => () => esquecer(), [esquecer]);

  const enviar = async (e) => {
    e.preventDefault();
    if (!valido || isPending) return;
    try {
      const r = await executar({ senha, codigo: normalizarCodigo(codigo).valor });
      if (acao === 'codigos') {
        setCodigos(r.codigos);
        return;
      }
      toast.success(f('desativada'));
      onFechar();
    } catch (err) {
      if (err.code === 'mfa_inativa') {
        toast.info(err.message);
        onFechar();
      } else if (DO_CODIGO.has(err.code)) {
        setCodigo('');
        setErro({ codigo: err.message });
        document.getElementById(`${base}-codigo`)?.focus();
      } else if (err.code === 'senha_atual_incorreta') {
        setErro({ senha: err.message });
        document.getElementById(`${base}-senha`)?.focus();
      } else setErro({ geral: err.message });
    }
  };

  const prefixo = codigos ? 'passo3' : acao === 'desativar' ? 'desativar' : 'novosCodigos';
  return (
    <>
      <DialogHeader>
        <DialogTitle>{f(`${prefixo}Titulo`)}</DialogTitle>
        <DialogDescription>{f(`${prefixo}Texto`)}</DialogDescription>
      </DialogHeader>
      {codigos ? (
        <CodigosRecuperacao codigos={codigos} onConcluir={onFechar} />
      ) : (
        <form onSubmit={enviar} className="grid gap-4" noValidate>
          <FormField id={`${base}-senha`} label={s('senhaAtual')} error={erro.senha}>
            <Input
              id={`${base}-senha`}
              type="password"
              autoComplete="current-password"
              className="h-10"
              value={senha}
              onChange={(e) => {
                setSenha(e.target.value);
                setErro({});
              }}
              autoFocus
              aria-invalid={Boolean(erro.senha) || undefined}
              aria-describedby={erro.senha ? `${base}-senha-erro` : undefined}
            />
          </FormField>
          <FormField
            id={`${base}-codigo`}
            label={f('codigoQualquer')}
            help={f('codigoQualquerAjuda')}
            error={erro.codigo}
          >
            <Input
              id={`${base}-codigo`}
              type="text"
              autoComplete="one-time-code"
              spellCheck={false}
              maxLength={40}
              className="h-10 font-mono"
              value={codigo}
              onChange={(e) => {
                setCodigo(e.target.value);
                setErro({});
              }}
              aria-invalid={Boolean(erro.codigo) || undefined}
              aria-describedby={`${base}-codigo-${erro.codigo ? 'erro' : 'ajuda'}`}
            />
          </FormField>
          {erro.geral && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {erro.geral}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11 sm:h-10" onClick={onFechar} disabled={isPending}>
              {t('app.cancelar')}
            </Button>
            <Button
              type="submit"
              variant={acao === 'desativar' ? 'destructive' : 'default'}
              className="h-11 sm:h-10"
              disabled={!valido || isPending}
            >
              {isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {f(acao === 'desativar' ? 'desativar' : 'gerarCodigos')}
            </Button>
          </DialogFooter>
        </form>
      )}
    </>
  );
}

/**
 * Pede a senha e um código (do app ou de recuperação) para `acao`: 'desativar' a verificação ou gerar novos 'codigos'
 * de recuperação, que aparecem no próprio diálogo. `acao` null = fechado.
 */
export function MfaSenhaCodigoDialog({ acao, onFechar }) {
  const [travado, setTravado] = useState(false);
  return (
    <Dialog open={Boolean(acao)} onOpenChange={(aberto) => !aberto && !travado && onFechar()}>
      {acao && (
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md" {...(travado ? TRAVADO : {})}>
          <Conteudo acao={acao} onFechar={onFechar} onTravar={setTravado} />
        </DialogContent>
      )}
    </Dialog>
  );
}
