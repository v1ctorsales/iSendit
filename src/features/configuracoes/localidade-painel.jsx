import { useId, useRef, useState } from 'react';
import { ArrowLeft, FileUp, Loader2, Network, Save, Settings2, Trash2, TriangleAlert } from 'lucide-react';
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
import { useInventarioStatus } from '@/features/rede/hooks';
import { estadoDoCentralNat } from '@/lib/nat';
import { useAtualizarLocalidade, useExcluirItem } from '@/features/rede/mutations';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { MAX_NOME_LOCALIDADE } from './adicionar-localidade-dialog';
import { AvisoAmbar } from './aviso-ambar';
import { FilhaSelect } from './filha-select';
import { ImportarConfig } from './importar-config';
import { InterfacesSecao } from './interfaces-secao';

/**
 * T0 fase 2: localidade sem serviços no inventário (importada antes da 016, ou nunca importada) = o cliente não
 * consegue abrir regras até a importação com os comandos novos. Aviso com o atalho para Importar config.
 */
function AvisoReimportar({ localidade, onImportar }) {
  const { t } = useI18n();
  const { data } = useInventarioStatus(localidade);
  if (!data || data.temServicos) return null;
  return (
    <div className="border-b px-4 py-3 sm:px-6">
      <AvisoAmbar
        acao={
          <Button type="button" size="sm" variant="outline" onClick={onImportar} className="shrink-0">
            <FileUp aria-hidden="true" />
            {t('configuracoes.localidades.reimportarBotao')}
          </Button>
        }
      >
        {t('configuracoes.localidades.reimportarAviso')}
      </AvisoAmbar>
    </div>
  );
}

/**
 * T1: o modo NGFW lido na última importação (`localidades.ngfw_modo`). Null = ainda não importada com os comandos da
 * T1: os clientes não conseguem usar perfis de segurança até reimportar. policy-based: perfis por regra fora do escopo.
 */
function ModoNgfw({ localidade }) {
  const { t } = useI18n();
  const { data } = useInventarioStatus(localidade);
  if (!data) return null;
  const modo = data.ngfwModo;
  return (
    <p className="border-b px-4 py-2 text-xs text-muted-foreground sm:px-6">
      {t('configuracoes.localidades.ngfw.rotulo')}{' '}
      <span className="font-mono text-foreground">{modo ?? t('configuracoes.localidades.ngfw.desconhecido')}</span>
      {modo === 'policy-based' && ` · ${t('configuracoes.localidades.ngfw.policyBased')}`}
      {(!modo || !data.temPerfis) && modo !== 'policy-based' && ` · ${t('configuracoes.localidades.ngfw.reimportar')}`}
      <br />
      {t('configuracoes.localidades.centralNat.rotulo')}{' '}
      <span className="text-foreground">
        {t(`configuracoes.localidades.centralNat.${estadoDoCentralNat(data.centralNat)}`)}
      </span>
      <br />
      {t('configuracoes.localidades.vpns.rotulo')}{' '}
      <span className="text-foreground">
        {t(`configuracoes.localidades.vpns.${data.vpnImportada ? 'importadas' : 'reimportar'}`)}
      </span>
    </p>
  );
}

/** Seções do painel (?secao=). Desconhecida = geral. */
const SECOES = [
  { value: 'geral', icon: Settings2 },
  { value: 'interfaces', icon: Network },
  { value: 'importar', icon: FileUp },
];

const mesmoNome = (a, b) => a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');

/** Aviso âmbar (troca de Filha, sem Filha). */
function Aviso({ children }) {
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1">{children}</p>
    </div>
  );
}

/**
 * Seção Geral: nome e empresa Filha num Salvar só (`localidades.update`, uma transação), e a zona de perigo.
 * O estado da edição fica no painel (sobrevive à troca de seção e permite perguntar antes de fechar).
 */
function Geral({ localidade, filhas, existentes, edicao, setEdicao, onRenomeada, onExcluida }) {
  const { t } = useI18n();
  const base = useId();
  const nomeRef = useRef(null);
  const inicial = { nome: localidade.nome, filha: localidade.filha?.uuid ?? '' };
  const valores = edicao ?? inicial;
  const [erroServidor, setErroServidor] = useState({});
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const { mutateAsync: atualizar, isPending } = useAtualizarLocalidade();
  const { mutateAsync: excluir } = useExcluirItem('localidades');

  const nome = valores.nome.trim();
  const erros = {
    nome:
      erroServidor.nome ||
      (!nome
        ? t('configuracoes.localidades.informeNome')
        : existentes.some((x) => x !== localidade.nome && mesmoNome(x, nome))
          ? t('configuracoes.localidades.duplicada')
          : ''),
    filha: erroServidor.filha || (!valores.filha ? t('configuracoes.localidades.escolhaFilhaErro') : ''),
  };
  const mudou = nome !== inicial.nome || valores.filha !== inicial.filha;
  const valido = !erros.nome && !erros.filha;
  // Erros só aparecem depois de mexer no campo (a localidade sem Filha não abre já "com erro").
  const mostrarErro = (campo) => Boolean(edicao) && Boolean(erros[campo]);

  const mudar = (campo, valor) => {
    setErroServidor(({ [campo]: _e, ...resto }) => resto);
    setEdicao({ ...valores, [campo]: valor });
  };

  const filhaAntiga = localidade.filha;
  const trocandoFilha = filhaAntiga && valores.filha && valores.filha !== filhaAntiga.uuid;
  const nomeFilhaAntiga =
    filhaAntiga?.nome || filhas.find((f) => f.uuid === filhaAntiga?.uuid)?.nome || t('app.semNome');

  const salvar = async (event) => {
    event.preventDefault();
    if (!mudou || !valido || isPending) return;
    const antigo = localidade.nome;
    // A lista muda na hora (otimista); a URL acompanha o nome novo para o painel continuar aberto.
    if (nome !== antigo) onRenomeada(nome);
    try {
      await atualizar({ nome: antigo, novoNome: nome, filha: valores.filha });
      setEdicao(null);
      toast.success(t('configuracoes.localidades.salva', { nome }));
    } catch (err) {
      if (nome !== antigo) onRenomeada(antigo);
      if (err.status === 409) {
        setErroServidor({ nome: err.message });
        nomeRef.current?.focus();
      } else if (err.code === 'filha_invalida' || err.code === 'validacao') {
        setErroServidor({ filha: err.message });
      }
      // Outros erros: toast no useAtualizarLocalidade.
    }
  };

  const confirmarExcluir = async (event) => {
    event.preventDefault(); // mantém o AlertDialog aberto enquanto exclui
    setExcluindo(true);
    try {
      await excluir({ nome: localidade.nome });
      toast.success(t('configuracoes.localidades.excluida', { nome: localidade.nome }));
      setConfirmarExclusao(false);
      onExcluida();
    } catch (err) {
      toast.error(err.message || t('configuracoes.localidades.erroExcluir'));
    } finally {
      setExcluindo(false);
    }
  };

  return (
    <form onSubmit={salvar} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto p-4 sm:p-6">
        <div className="grid gap-2">
          <Label htmlFor={`${base}-nome`}>{t('configuracoes.localidades.nome')}</Label>
          <Input
            ref={nomeRef}
            id={`${base}-nome`}
            value={valores.nome}
            maxLength={MAX_NOME_LOCALIDADE}
            onChange={(e) => mudar('nome', e.target.value)}
            autoComplete="off"
            required
            aria-invalid={mostrarErro('nome') || undefined}
            aria-describedby={mostrarErro('nome') ? `${base}-nome-erro` : `${base}-nome-ajuda`}
            className="h-11 sm:h-10"
          />
          {mostrarErro('nome') ? (
            <p id={`${base}-nome-erro`} role="alert" className="text-xs font-medium text-destructive">
              {erros.nome}
            </p>
          ) : (
            <p id={`${base}-nome-ajuda`} className="text-xs text-muted-foreground">
              {t('configuracoes.localidades.nomeAjuda')}
            </p>
          )}
        </div>

        <div className="grid gap-2">
          <Label htmlFor={`${base}-filha`}>{t('configuracoes.localidades.filha')}</Label>
          <FilhaSelect
            id={`${base}-filha`}
            filhas={filhas}
            value={valores.filha}
            onChange={(v) => mudar('filha', v)}
            invalid={mostrarErro('filha')}
            aria-describedby={`${base}-filha-ajuda`}
            className="h-11 sm:h-10"
          />
          <p
            id={`${base}-filha-ajuda`}
            className={cn('text-xs', mostrarErro('filha') ? 'font-medium text-destructive' : 'text-muted-foreground')}
            role={mostrarErro('filha') ? 'alert' : undefined}
          >
            {mostrarErro('filha') ? erros.filha : t('configuracoes.localidades.filhaAjuda')}
          </p>
          {!filhaAntiga && !valores.filha && <Aviso>{t('configuracoes.localidades.avisoSemFilha')}</Aviso>}
          {trocandoFilha && <Aviso>{t('configuracoes.localidades.avisoTrocaFilha', { filha: nomeFilhaAntiga })}</Aviso>}
        </div>

        <section
          aria-labelledby={`${base}-perigo`}
          className="mt-2 grid gap-3 rounded-lg border border-destructive/40 p-4"
        >
          <h3 id={`${base}-perigo`} className="text-sm font-semibold text-destructive">
            {t('configuracoes.localidades.zonaPerigo')}
          </h3>
          <p className="text-sm text-muted-foreground">{t('configuracoes.localidades.zonaPerigoTexto')}</p>
          <Button
            type="button"
            variant="outline"
            className="h-11 justify-self-start border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive sm:h-10"
            onClick={() => setConfirmarExclusao(true)}
          >
            <Trash2 aria-hidden="true" />
            {t('configuracoes.localidades.excluirBotao')}
          </Button>
        </section>
      </div>

      {/* Rodapé fixo: o Salvar fica sempre à vista, mesmo com o conteúdo rolando. */}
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

      <AlertDialog open={confirmarExclusao} onOpenChange={(open) => !open && !excluindo && setConfirmarExclusao(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">
              {t('configuracoes.localidades.tituloExcluir', { nome: localidade.nome })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('configuracoes.localidades.excluirDescricao', {
                nome: localidade.nome,
                filha: filhaAntiga ? nomeFilhaAntiga : t('configuracoes.localidades.nenhumaFilhaTexto'),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 sm:h-10" disabled={excluindo}>
              {t('app.cancelar')}
            </AlertDialogCancel>
            <AlertDialogAction
              className="h-11 bg-destructive text-white hover:bg-destructive/90 sm:h-10"
              onClick={confirmarExcluir}
              disabled={excluindo}
            >
              {excluindo ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
              {t('configuracoes.localidades.excluirBotao')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}

/**
 * Painel "Configurar localidade" (Sheet), aberto da aba Clientes. À direita no desktop (`sm:max-w-xl`), tela cheia no
 * celular (mesmo padrão do detalhe de tarefa). Seções Geral, Interfaces e Importar config, na URL (?lsecao=).
 * "Voltar" (topo esquerdo) volta para o painel do cliente (`onVoltar`); o X fecha tudo (`onClose`). Os dois, com
 * alterações não salvas em Geral, pedem confirmação. Excluir a localidade chama `onExcluida` (volta para o cliente).
 * O foco vai para o título ao abrir e, ao fechar, para onde `onFecharFoco` mandar.
 */
export function LocalidadePainel({
  localidade,
  secao,
  onSecao,
  onClose,
  onVoltar,
  voltarAria,
  onExcluida,
  onRenomeada,
  onFecharFoco,
  filhas,
  existentes,
}) {
  const { t } = useI18n();
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const tituloRef = useRef(null);
  const [edicao, setEdicao] = useState(null);
  // Ação esperando a confirmação de "Descartar alterações?": 'fechar' | 'voltar' | null.
  const [pendente, setPendente] = useState(null);
  // Painel fechado (inclusive pelo voltar do navegador): a edição não sobrevive para a próxima abertura.
  // Não zera no renomear: a URL troca de nome antes da resposta e, em erro, a edição tem que continuar lá.
  if (!localidade && (edicao !== null || pendente)) {
    setEdicao(null);
    setPendente(null);
  }
  const inicialFilha = localidade?.filha?.uuid ?? '';
  const sujo =
    Boolean(edicao) && localidade && (edicao.nome.trim() !== localidade.nome || edicao.filha !== inicialFilha);

  const fechar = () => {
    setEdicao(null);
    setPendente(null);
    onClose();
  };
  const voltar = () => {
    setEdicao(null);
    setPendente(null);
    (onVoltar ?? onClose)();
  };
  const pedirFechar = () => (sujo ? setPendente('fechar') : fechar());
  const pedirVoltar = () => (sujo ? setPendente('voltar') : voltar());

  const ativa = SECOES.some((s) => s.value === secao) ? secao : 'geral';
  const filhaNome = localidade?.filha
    ? localidade.filha.nome || filhas.find((f) => f.uuid === localidade.filha.uuid)?.nome || t('app.semNome')
    : null;

  return (
    <>
      <Sheet open={Boolean(localidade)} onOpenChange={(open) => !open && pedirFechar()}>
        <SheetContent
          side={isDesktop ? 'right' : 'bottom'}
          className={cn('gap-0 p-0', isDesktop ? 'w-full sm:max-w-xl' : 'h-svh max-h-svh')}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            tituloRef.current?.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            onFecharFoco?.();
          }}
        >
          {localidade && (
            <>
              <SheetHeader className="flex-row items-start gap-2 border-b p-4 pr-12 sm:gap-3 sm:p-6 sm:pr-14">
                {onVoltar && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="-my-1 -ml-2 size-11 shrink-0 px-0 sm:h-9 sm:w-auto sm:px-2.5"
                    onClick={pedirVoltar}
                    aria-label={voltarAria}
                  >
                    <ArrowLeft aria-hidden="true" />
                    <span className="hidden sm:inline">{t('configuracoes.localidades.voltar')}</span>
                  </Button>
                )}
                <div className="grid min-w-0 flex-1 gap-1">
                  {/* asChild: o SheetTitle não repassa ref; o h2 recebe o foco ao abrir (leitor de tela anuncia o título). */}
                  <SheetTitle asChild className="text-lg leading-snug [overflow-wrap:anywhere] outline-none">
                    <h2 ref={tituloRef} tabIndex={-1}>
                      {localidade.nome}
                    </h2>
                  </SheetTitle>
                  <SheetDescription className={cn(!filhaNome && 'font-medium text-amber-700 dark:text-amber-300')}>
                    {filhaNome
                      ? t('configuracoes.localidades.painelFilha', { filha: filhaNome })
                      : t('configuracoes.localidades.semFilha')}
                  </SheetDescription>
                </div>
              </SheetHeader>

              <Tabs value={ativa} onValueChange={onSecao} className="flex min-h-0 flex-1 flex-col gap-0">
                <div className="border-b px-4 py-2 sm:px-6">
                  <TabsList className="grid h-11 w-full grid-cols-3 sm:h-9">
                    {SECOES.map(({ value, icon: Icon }) => (
                      <TabsTrigger key={value} value={value} className="min-w-0 px-2">
                        <Icon aria-hidden="true" className="hidden sm:block" />
                        <span className="truncate">{t(`configuracoes.localidades.secoes.${value}`)}</span>
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </div>
                {ativa !== 'importar' && (
                  <AvisoReimportar localidade={localidade.nome} onImportar={() => onSecao('importar')} />
                )}
                <ModoNgfw localidade={localidade.nome} />

                <TabsContent value="geral" className="flex min-h-0 flex-1 flex-col">
                  <Geral
                    localidade={localidade}
                    filhas={filhas}
                    existentes={existentes}
                    edicao={edicao}
                    setEdicao={setEdicao}
                    onRenomeada={onRenomeada}
                    onExcluida={() => {
                      setEdicao(null);
                      setPendente(null);
                      (onExcluida ?? onClose)();
                    }}
                  />
                </TabsContent>
                <TabsContent value="interfaces" className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
                  <InterfacesSecao localidade={localidade.nome} />
                </TabsContent>
                <TabsContent value="importar" className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
                  <div className="grid gap-4">
                    <p className="text-sm text-muted-foreground">{t('configuracoes.importar.descricao')}</p>
                    <ImportarConfig key={localidade.nome} localidade={localidade.nome} />
                  </div>
                </TabsContent>
              </Tabs>
            </>
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog open={Boolean(pendente)} onOpenChange={(open) => !open && setPendente(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('configuracoes.localidades.descartarTitulo')}</AlertDialogTitle>
            <AlertDialogDescription>{t('configuracoes.localidades.descartarTexto')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 sm:h-10">
              {t('configuracoes.localidades.continuarEditando')}
            </AlertDialogCancel>
            <AlertDialogAction className="h-11 sm:h-10" onClick={pendente === 'voltar' ? voltar : fechar}>
              {t('configuracoes.localidades.descartar')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
