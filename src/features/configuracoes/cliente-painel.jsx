import { useEffect, useId, useRef, useState } from 'react';
import { ChevronRight, Loader2, MapPin, Plus, RotateCw, Save, Settings2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  erroDeCampoCliente,
  useAtualizarCliente,
  useExcluirCliente,
  useReenviarConvite,
} from '@/features/clientes/mutations';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { MAX_EMAIL, MAX_NOME_CLIENTE, emailValido } from '@/features/clientes/regras';
import { StatusCliente } from './clientes-status';

/** Seções do painel (?secao=). Desconhecida = geral. */
const SECOES = [
  { value: 'geral', icon: Settings2 },
  { value: 'localidades', icon: MapPin },
];

/** Mesmo intervalo do servidor entre dois convites (INTERVALO_REENVIO_S). */
const INTERVALO_REENVIO_S = 60;

const segundosRestantes = (enviadoEm, agora) => {
  if (!enviadoEm) return 0;
  const passou = (agora - new Date(enviadoEm).getTime()) / 1000;
  return Math.max(0, Math.ceil(INTERVALO_REENVIO_S - passou));
};

/** Contagem regressiva do "Reenviar convite": pelo último envio e pelo 429 do servidor (`segundos`). */
function useEspera(enviadoEm) {
  const [agora, setAgora] = useState(() => Date.now());
  const [ate, setAte] = useState(0);
  const restante = Math.max(segundosRestantes(enviadoEm, agora), Math.ceil((ate - agora) / 1000), 0);
  useEffect(() => {
    if (restante <= 0) return undefined;
    const id = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(id);
  }, [restante]);
  return { restante, esperar: (s) => setAte(Date.now() + s * 1000) };
}

function Convite({ cliente }) {
  const { t, formatarData } = useI18n();
  const c = (chave, vars) => t(`configuracoes.clientes.${chave}`, vars);
  const { mutateAsync: reenviar, isPending } = useReenviarConvite();
  const { restante, esperar } = useEspera(cliente.conviteEnviadoEm);
  const base = useId();

  if (cliente.status === 'ativo') {
    return <p className="text-sm text-muted-foreground">{c('conviteAtivo')}</p>;
  }
  const data = cliente.conviteEnviadoEm
    ? formatarData(cliente.conviteEnviadoEm, { dateStyle: 'short', timeStyle: 'short' })
    : null;
  const texto = !data
    ? c('conviteNunca')
    : cliente.status === 'expirado'
      ? c('conviteExpiradoEm', { data })
      : c('conviteEnviadoEm', { data });

  const clicar = async () => {
    try {
      const r = await reenviar(cliente.uuid);
      if (r?.convite?.enviado) {
        toast.success(r.message);
        esperar(INTERVALO_REENVIO_S);
      } else toast.warning(r?.message || c('erros.reenviar'));
    } catch (err) {
      if (err.segundos) esperar(err.segundos);
      toast.error(err.message || c('erros.reenviar'));
    }
  };

  return (
    <div className="grid gap-3">
      <p id={`${base}-texto`} className="text-sm text-muted-foreground">
        {texto}
      </p>
      <Button
        type="button"
        variant="outline"
        className="h-11 justify-self-start sm:h-10"
        onClick={clicar}
        disabled={isPending || restante > 0}
        aria-describedby={`${base}-texto`}
      >
        {isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RotateCw aria-hidden="true" />}
        {restante > 0 ? c('reenviarEm', { s: restante }) : c('reenviarConvite')}
      </Button>
    </div>
  );
}

function ExcluirDialog({ cliente, open, onOpenChange, onExcluido }) {
  const { t } = useI18n();
  const c = (chave, vars) => t(`configuracoes.clientes.${chave}`, vars);
  const base = useId();
  const [confirmacao, setConfirmacao] = useState('');
  const [comLocalidades, setComLocalidades] = useState(false);
  const { mutateAsync: excluir, isPending } = useExcluirCliente();
  const n = cliente.localidades.length;
  const nome = cliente.nome || cliente.email;
  const confere = confirmacao.trim() === nome.trim();

  // Cada abertura começa limpa (sem o nome digitado e com a caixa desmarcada).
  const [abertoAntes, setAbertoAntes] = useState(open);
  if (open !== abertoAntes) {
    setAbertoAntes(open);
    if (open) {
      setConfirmacao('');
      setComLocalidades(false);
    }
  }

  const confirmar = async (event) => {
    event.preventDefault(); // mantém o diálogo aberto enquanto exclui
    if (!confere || isPending) return;
    try {
      const r = await excluir({ uuid: cliente.uuid, excluirLocalidades: n > 0 && comLocalidades });
      toast.success(r.message);
      onOpenChange(false);
      onExcluido();
    } catch (err) {
      toast.error(err.message || c('erros.excluir'));
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(v) => !isPending && onOpenChange(v)}>
      <AlertDialogContent>
        <form onSubmit={confirmar} className="grid gap-4">
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">{c('tituloExcluir', { nome })}</AlertDialogTitle>
            <AlertDialogDescription>{c('excluirDescricao', { nome })}</AlertDialogDescription>
          </AlertDialogHeader>

          {n > 0 && (
            <div className="grid gap-1.5 rounded-md border p-3">
              <label htmlFor={`${base}-locs`} className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
                <input
                  id={`${base}-locs`}
                  type="checkbox"
                  checked={comLocalidades}
                  onChange={(e) => setComLocalidades(e.target.checked)}
                  className="mt-0.5 size-5 shrink-0 accent-destructive"
                  aria-describedby={`${base}-locs-ajuda`}
                />
                <span>{c('excluirLocalidades', { n })}</span>
              </label>
              <p id={`${base}-locs-ajuda`} className="pl-8 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {comLocalidades ? cliente.localidades.join(', ') : c('manterLocalidades', { n })}
              </p>
            </div>
          )}

          <div className="grid gap-2">
            <Label htmlFor={`${base}-confirmar`} className="leading-snug [overflow-wrap:anywhere]">
              {c('digiteNome', { nome })}
            </Label>
            <Input
              id={`${base}-confirmar`}
              value={confirmacao}
              onChange={(e) => setConfirmacao(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="h-11 sm:h-10"
            />
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 sm:h-10" disabled={isPending}>
              {t('app.cancelar')}
            </AlertDialogCancel>
            <Button
              type="submit"
              className="h-11 bg-destructive text-white hover:bg-destructive/90 sm:h-10"
              disabled={!confere || isPending}
            >
              {isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
              {c('excluirBotao')}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Seção Geral: nome, e-mail (só com o convite pendente), convite e zona de perigo. Edição guardada no painel. */
function Geral({ cliente, edicao, setEdicao, onExcluido }) {
  const { t } = useI18n();
  const c = (chave, vars) => t(`configuracoes.clientes.${chave}`, vars);
  const base = useId();
  const nomeRef = useRef(null);
  const emailRef = useRef(null);
  const inicial = { nome: cliente.nome ?? '', email: cliente.email ?? '' };
  const valores = edicao ?? inicial;
  const [erroServidor, setErroServidor] = useState({});
  const [excluindo, setExcluindo] = useState(false);
  const { mutateAsync: atualizar, isPending } = useAtualizarCliente();
  const emailEditavel = cliente.status !== 'ativo';

  const nome = valores.nome.trim();
  const email = valores.email.trim().toLowerCase();
  const erros = {
    nome: erroServidor.nome || (!nome ? c('informeNome') : ''),
    email: erroServidor.email || (emailEditavel && !emailValido(email) ? c('informeEmail') : ''),
  };
  const mudouNome = nome !== inicial.nome;
  const mudouEmail = emailEditavel && email !== inicial.email.toLowerCase();
  const mudou = mudouNome || mudouEmail;
  const valido = !erros.nome && !erros.email;
  const mostrarErro = (campo) => Boolean(edicao) && Boolean(erros[campo]);

  const mudar = (campo, valor) => {
    setErroServidor(({ [campo]: _e, ...resto }) => resto);
    setEdicao({ ...valores, [campo]: valor });
  };

  const salvar = async (event) => {
    event.preventDefault();
    if (!mudou || !valido || isPending) return;
    try {
      const r = await atualizar({
        uuid: cliente.uuid,
        ...(mudouNome ? { nome } : {}),
        ...(mudouEmail ? { email } : {}),
      });
      setEdicao(null);
      if (r?.convite && !r.convite.enviado) toast.warning(r.message);
      else toast.success(r?.message);
    } catch (err) {
      if (!erroDeCampoCliente(err)) return; // toast no useAtualizarCliente
      const campo =
        err.status === 409 || err.code === 'email_bloqueado' || /e-?mail/i.test(err.message) ? 'email' : 'nome';
      setErroServidor({ [campo]: err.message });
      (campo === 'email' ? emailRef : nomeRef).current?.focus();
    }
  };

  // O diálogo de exclusão fica fora do <form>: o submit dele borbulharia (pela árvore do React, mesmo no portal)
  // até o Salvar.
  return (
    <>
      <form onSubmit={salvar} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto p-4 sm:p-6">
          <div className="grid gap-2">
            <Label htmlFor={`${base}-nome`}>{c('nome')}</Label>
            <Input
              ref={nomeRef}
              id={`${base}-nome`}
              value={valores.nome}
              maxLength={MAX_NOME_CLIENTE}
              onChange={(e) => mudar('nome', e.target.value)}
              autoComplete="off"
              required
              aria-invalid={mostrarErro('nome') || undefined}
              aria-describedby={mostrarErro('nome') ? `${base}-nome-erro` : undefined}
              className="h-11 sm:h-10"
            />
            {mostrarErro('nome') && (
              <p id={`${base}-nome-erro`} role="alert" className="text-xs font-medium text-destructive">
                {erros.nome}
              </p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor={`${base}-email`}>{c('email')}</Label>
            <Input
              ref={emailRef}
              id={`${base}-email`}
              type="email"
              inputMode="email"
              value={valores.email}
              maxLength={MAX_EMAIL}
              onChange={(e) => mudar('email', e.target.value)}
              readOnly={!emailEditavel}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={mostrarErro('email') || undefined}
              aria-describedby={`${base}-email-ajuda`}
              className={cn('h-11 sm:h-10', !emailEditavel && 'bg-muted text-muted-foreground')}
            />
            <p
              id={`${base}-email-ajuda`}
              role={mostrarErro('email') ? 'alert' : undefined}
              className={cn('text-xs', mostrarErro('email') ? 'font-medium text-destructive' : 'text-muted-foreground')}
            >
              {mostrarErro('email') ? erros.email : emailEditavel ? c('emailPendenteAjuda') : c('emailBloqueado')}
            </p>
          </div>

          <section aria-labelledby={`${base}-convite`} className="grid gap-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id={`${base}-convite`} className="text-sm font-semibold">
                {c('convite')}
              </h3>
              <StatusCliente status={cliente.status} />
            </div>
            <Convite cliente={cliente} />
          </section>

          <section
            aria-labelledby={`${base}-perigo`}
            className="grid gap-3 rounded-lg border border-destructive/40 p-4"
          >
            <h3 id={`${base}-perigo`} className="text-sm font-semibold text-destructive">
              {c('zonaPerigo')}
            </h3>
            <p className="text-sm text-muted-foreground">{c('zonaPerigoTexto')}</p>
            <Button
              type="button"
              variant="outline"
              className="h-11 justify-self-start border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive sm:h-10"
              onClick={() => setExcluindo(true)}
            >
              <Trash2 aria-hidden="true" />
              {c('excluirBotao')}
            </Button>
          </section>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t bg-background p-4 sm:flex-row sm:items-center sm:justify-end sm:px-6">
          {mudou && (
            <Button
              type="button"
              variant="ghost"
              className="h-11 sm:h-10"
              onClick={() => {
                setEdicao(null);
                setErroServidor({});
              }}
              disabled={isPending}
            >
              {t('configuracoes.localidades.desfazer')}
            </Button>
          )}
          <Button type="submit" className="h-11 sm:h-10" disabled={!mudou || !valido || isPending}>
            {isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
            {t('app.salvar')}
          </Button>
        </div>
      </form>
      <ExcluirDialog cliente={cliente} open={excluindo} onOpenChange={setExcluindo} onExcluido={onExcluido} />
    </>
  );
}

/** Seção Localidades: as do cliente (Configurar abre o painel da localidade) e "Nova localidade para este cliente". */
function Localidades({ cliente, onConfigurarLocalidade, onNovaLocalidade }) {
  const { t } = useI18n();
  const c = (chave, vars) => t(`configuracoes.clientes.${chave}`, vars);
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">{c('localidadesDescricao')}</p>
      {cliente.localidades.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          {c('semLocalidades')}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border" aria-label={c('secoes.localidades')}>
          {cliente.localidades.map((nome) => (
            <li key={nome} className="flex min-h-14 items-center gap-3 px-3 py-2 sm:px-4">
              <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{nome}</span>
              <Button
                type="button"
                variant="outline"
                data-configurar-localidade={nome}
                className="size-11 shrink-0 sm:h-9 sm:w-auto sm:px-3"
                onClick={() => onConfigurarLocalidade(nome)}
                aria-label={c('configurarLocalidadeAria', { localidade: nome })}
              >
                <Settings2 aria-hidden="true" />
                <span className="hidden sm:inline">{c('configurarLocalidade')}</span>
                <ChevronRight className="hidden sm:block" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button type="button" variant="outline" className="h-11 justify-self-start sm:h-10" onClick={onNovaLocalidade}>
        <Plus aria-hidden="true" />
        {c('novaLocalidade')}
      </Button>
    </div>
  );
}

/**
 * Painel "Gerenciar cliente" (Sheet, ?cliente=<uuid>&secao=geral|localidades). À direita no desktop, tela cheia no
 * celular. Fechar com nome ou e-mail alterados e não salvos pede confirmação. Foco no título ao abrir (ou onde
 * `onAbrirFoco` mandar: ele devolve true se focou algo, como o "Configurar" da localidade de onde se voltou) e de volta
 * no "Gerenciar" da linha ao fechar (`onFecharFoco`).
 */
export function ClientePainel({
  cliente,
  secao,
  onSecao,
  onClose,
  onFecharFoco,
  onAbrirFoco,
  onConfigurarLocalidade,
  onNovaLocalidade,
}) {
  const { t } = useI18n();
  const c = (chave, vars) => t(`configuracoes.clientes.${chave}`, vars);
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const tituloRef = useRef(null);
  const [edicao, setEdicao] = useState(null);
  const [perguntar, setPerguntar] = useState(false);
  if (!cliente && (edicao !== null || perguntar)) {
    setEdicao(null);
    setPerguntar(false);
  }
  const sujo =
    Boolean(edicao) &&
    cliente &&
    (edicao.nome.trim() !== (cliente.nome ?? '') ||
      (cliente.status !== 'ativo' && edicao.email.trim().toLowerCase() !== (cliente.email ?? '').toLowerCase()));

  const fechar = () => {
    setEdicao(null);
    setPerguntar(false);
    onClose();
  };
  const pedirFechar = () => (sujo ? setPerguntar(true) : fechar());
  const ativa = SECOES.some((s) => s.value === secao) ? secao : 'geral';

  return (
    <>
      <Sheet open={Boolean(cliente)} onOpenChange={(open) => !open && pedirFechar()}>
        <SheetContent
          side={isDesktop ? 'right' : 'bottom'}
          className={cn('gap-0 p-0', isDesktop ? 'w-full sm:max-w-xl' : 'h-svh max-h-svh')}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            if (!onAbrirFoco?.()) tituloRef.current?.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            onFecharFoco?.();
          }}
        >
          {cliente && (
            <>
              <SheetHeader className="gap-1 border-b p-4 pr-12 sm:p-6 sm:pr-14">
                <SheetTitle asChild className="text-lg leading-snug [overflow-wrap:anywhere] outline-none">
                  <h2 ref={tituloRef} tabIndex={-1}>
                    {cliente.nome || t('app.semNome')}
                  </h2>
                </SheetTitle>
                <SheetDescription className="flex flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
                  <span className="min-w-0">{cliente.email}</span>
                  <StatusCliente status={cliente.status} />
                </SheetDescription>
              </SheetHeader>

              <Tabs value={ativa} onValueChange={onSecao} className="flex min-h-0 flex-1 flex-col gap-0">
                <div className="border-b px-4 py-2 sm:px-6">
                  <TabsList className="grid h-11 w-full grid-cols-2 sm:h-9">
                    {SECOES.map(({ value, icon: Icon }) => (
                      <TabsTrigger key={value} value={value} className="min-w-0 px-2">
                        <Icon aria-hidden="true" className="hidden sm:block" />
                        <span className="truncate">{c(`secoes.${value}`)}</span>
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </div>

                <TabsContent value="geral" className="flex min-h-0 flex-1 flex-col">
                  <Geral cliente={cliente} edicao={edicao} setEdicao={setEdicao} onExcluido={fechar} />
                </TabsContent>
                <TabsContent value="localidades" className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
                  <Localidades
                    cliente={cliente}
                    onConfigurarLocalidade={onConfigurarLocalidade}
                    onNovaLocalidade={onNovaLocalidade}
                  />
                </TabsContent>
              </Tabs>
            </>
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog open={perguntar} onOpenChange={setPerguntar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('configuracoes.localidades.descartarTitulo')}</AlertDialogTitle>
            <AlertDialogDescription>{c('descartarTexto')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 sm:h-10">
              {t('configuracoes.localidades.continuarEditando')}
            </AlertDialogCancel>
            <AlertDialogAction className="h-11 sm:h-10" onClick={fechar}>
              {t('configuracoes.localidades.descartar')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
