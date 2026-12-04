import { useId, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Plus, Settings2 } from 'lucide-react';
import { toast } from 'sonner';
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
import { useCriarItem } from '@/features/rede/mutations';
import { useI18n } from '@/i18n';
import { FilhaSelect } from './filha-select';

/** Mesmo limite do servidor (`texto('nomeLocalidade')`, 200). */
export const MAX_NOME_LOCALIDADE = 200;

const mesmoNome = (a, b) => a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');

function Erro({ id, children }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="text-xs font-medium text-destructive">
      {children}
    </p>
  );
}

/**
 * Formulário do diálogo. Montado a cada abertura (estado limpo). Com uma Filha só, ela já vem escolhida.
 * Depois de criar, o diálogo mostra o sucesso com "Configurar interfaces e importar" (abre o painel da localidade nova)
 * em vez de fechar sozinho: o atalho fica à vista e acessível pelo teclado, o que um toast com ação não garante.
 */
function Conteudo({ filhas, existentes, filhaInicial, onClose, onConfigurar }) {
  const { t } = useI18n();
  const base = useId();
  const nomeRef = useRef(null);
  const filhaRef = useRef(null);
  const [nome, setNome] = useState('');
  const [filha, setFilha] = useState(
    filhaInicial && filhas.some((f) => f.uuid === filhaInicial)
      ? filhaInicial
      : filhas.length === 1
        ? filhas[0].uuid
        : ''
  );
  const [erros, setErros] = useState({});
  const [criada, setCriada] = useState(null);
  const { mutateAsync: criar, isPending } = useCriarItem('localidades');

  const validar = () => {
    const e = {};
    const n = nome.trim();
    if (!n) e.nome = t('configuracoes.localidades.informeNome');
    else if (existentes.some((x) => mesmoNome(x, n))) e.nome = t('configuracoes.localidades.duplicada');
    if (!filha) e.filha = t('configuracoes.localidades.escolhaFilhaErro');
    return e;
  };

  const focar = (e) => {
    if (e.nome) nomeRef.current?.focus();
    else if (e.filha) filhaRef.current?.querySelector('button')?.focus();
  };

  const enviar = async (event) => {
    event.preventDefault();
    if (isPending) return;
    const e = validar();
    setErros(e);
    if (Object.keys(e).length) {
      focar(e);
      return;
    }
    const n = nome.trim();
    try {
      await criar({ nome: n, filha });
      toast.success(t('configuracoes.localidades.adicionada', { nome: n }));
      setCriada(n);
    } catch (err) {
      const campo = err.status === 409 ? 'nome' : err.code === 'filha_invalida' ? 'filha' : 'geral';
      const novos = { [campo]: err.message || t('app.erros.adicionar.localidades') };
      setErros(novos);
      focar(novos);
    }
  };

  if (criada) {
    const filhaNome = filhas.find((f) => f.uuid === filha)?.nome;
    return (
      <>
        <DialogHeader>
          <DialogTitle>{t('configuracoes.localidades.criadaTitulo')}</DialogTitle>
          <DialogDescription>{t('configuracoes.localidades.criadaDescricao')}</DialogDescription>
        </DialogHeader>
        <div className="flex items-start gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2.5 text-sm">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
          <p className="min-w-0 [overflow-wrap:anywhere]">
            {t('configuracoes.localidades.criadaTexto', { nome: criada, filha: filhaNome || t('app.semNome') })}
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11 sm:h-10" onClick={onClose}>
            {t('configuracoes.localidades.concluir')}
          </Button>
          <Button type="button" className="h-11 sm:h-10" onClick={() => onConfigurar(criada)} autoFocus>
            <Settings2 aria-hidden="true" />
            {t('configuracoes.localidades.configurarInterfaces')}
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <form onSubmit={enviar} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t('configuracoes.localidades.adicionarTitulo')}</DialogTitle>
        <DialogDescription>{t('configuracoes.localidades.adicionarDescricao')}</DialogDescription>
      </DialogHeader>

      <div className="grid gap-2">
        <Label htmlFor={`${base}-nome`}>
          {t('configuracoes.localidades.nome')}
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        </Label>
        <Input
          ref={nomeRef}
          id={`${base}-nome`}
          value={nome}
          maxLength={MAX_NOME_LOCALIDADE}
          onChange={(e) => {
            setNome(e.target.value);
            if (erros.nome) setErros(({ nome: _n, ...resto }) => resto);
          }}
          placeholder={t('configuracoes.localidades.placeholder')}
          autoComplete="off"
          required
          aria-invalid={Boolean(erros.nome) || undefined}
          aria-describedby={erros.nome ? `${base}-nome-erro` : undefined}
          className="h-11 sm:h-10"
        />
        <Erro id={`${base}-nome-erro`}>{erros.nome}</Erro>
      </div>

      <div className="grid gap-2" ref={filhaRef}>
        <Label htmlFor={`${base}-filha`}>
          {t('configuracoes.localidades.filha')}
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        </Label>
        <FilhaSelect
          id={`${base}-filha`}
          filhas={filhas}
          value={filha}
          onChange={(v) => {
            setFilha(v);
            if (erros.filha) setErros(({ filha: _f, ...resto }) => resto);
          }}
          invalid={Boolean(erros.filha)}
          aria-describedby={erros.filha ? `${base}-filha-erro` : `${base}-filha-ajuda`}
          className="h-11 sm:h-10"
        />
        {erros.filha ? (
          <Erro id={`${base}-filha-erro`}>{erros.filha}</Erro>
        ) : (
          <p id={`${base}-filha-ajuda`} className="text-xs text-muted-foreground">
            {t('configuracoes.localidades.filhaAjuda')}
          </p>
        )}
      </div>

      {erros.geral && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {erros.geral}
        </p>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" className="h-11 sm:h-10" onClick={onClose} disabled={isPending}>
          {t('app.cancelar')}
        </Button>
        <Button type="submit" className="h-11 sm:h-10" disabled={isPending}>
          {isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {t('configuracoes.localidades.adicionar')}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Diálogo "Adicionar localidade": nome e cliente (empresa Filha), os dois obrigatórios. `filhaInicial` já escolhe o
 * cliente (painel do cliente > "Nova localidade para este cliente").
 */
export function AdicionarLocalidadeDialog({ open, onOpenChange, filhas, existentes, filhaInicial, onConfigurar }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        {open && (
          <Conteudo
            filhas={filhas}
            existentes={existentes}
            filhaInicial={filhaInicial}
            onClose={() => onOpenChange(false)}
            onConfigurar={onConfigurar}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
