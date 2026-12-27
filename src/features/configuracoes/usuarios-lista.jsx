import { useState } from 'react';
import { MoreHorizontal, RotateCw, ShieldCheck, ShieldOff, Trash2, UserPlus, UserRound } from 'lucide-react';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useAtualizarUsuario,
  useDesligarMfaUsuario,
  useReenviarConviteUsuario,
  useRemoverUsuario,
} from '@/features/usuarios/mutations';
import { useUsuarios } from '@/features/usuarios/queries';
import { iniciais, tempoRelativo } from '@/features/usuarios/regras';
import { useI18n } from '@/i18n';
import { AdicionarUsuarioDialog } from './adicionar-usuario-dialog';
import { StatusCliente } from './clientes-status';
import { INTERVALO_REENVIO_S, useEspera } from './espera-reenvio';

/** Selo do perfil (Admin / Analista). */
export function PerfilBadge({ perfil }) {
  const { t } = useI18n();
  return (
    <Badge variant={perfil === 'admin' ? 'secondary' : 'outline'} className="font-normal">
      {perfil === 'admin' ? <ShieldCheck aria-hidden="true" /> : <UserRound aria-hidden="true" />}
      {t(`configuracoes.usuarios.perfis.${perfil === 'admin' ? 'admin' : 'analista'}`)}
    </Badge>
  );
}

function Linha({ usuario, clienteUuid, onRemover, onDesligarMfa }) {
  const { t, locale } = useI18n();
  const u = (chave, vars) => t(`configuracoes.usuarios.${chave}`, vars);
  const nome = usuario.nome || usuario.email;
  const { mutate: atualizar } = useAtualizarUsuario(clienteUuid);
  const { mutateAsync: reenviar, isPending: reenviando } = useReenviarConviteUsuario(clienteUuid);
  const { restante, esperar } = useEspera(usuario.conviteEnviadoEm);
  const pendente = usuario.status !== 'ativo';
  // Proprietário e a própria pessoa: perfil fixo e sem remover (o servidor também recusa).
  const travado = usuario.dono || usuario.voce;
  const motivo = usuario.dono ? u('motivoDono') : u('motivoVoce');
  // 022: o proprietário só é desligado pela Administradora (nos clientes dela); a própria pessoa usa a aba Segurança.
  const podeDesligarMfa = usuario.mfaAtiva && !usuario.voce && (!usuario.dono || Boolean(clienteUuid));
  const outroPerfil = usuario.perfil === 'admin' ? 'analista' : 'admin';

  const clicarReenviar = async () => {
    try {
      const r = await reenviar(usuario.id);
      if (r?.convite?.enviado) {
        toast.success(r.message);
        esperar(INTERVALO_REENVIO_S);
      } else toast.warning(r?.message || u('erros.reenviar'));
    } catch (err) {
      if (err.segundos) esperar(err.segundos);
      toast.error(err.message || u('erros.reenviar'));
    }
  };

  return (
    <li className="flex items-start gap-3 px-3 py-3 sm:items-center sm:px-4">
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
      >
        {iniciais(usuario.nome, usuario.email)}
      </span>
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={usuario.nome ? 'font-medium [overflow-wrap:anywhere]' : 'italic text-muted-foreground'}>
            {usuario.nome || u('semNome')}
          </span>
          {usuario.voce && (
            <Badge variant="outline" className="font-normal">
              {u('voce')}
            </Badge>
          )}
        </div>
        <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{usuario.email}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <PerfilBadge perfil={usuario.perfil} />
          {usuario.dono && (
            <Badge variant="outline" className="border-primary/40 font-normal text-primary">
              {u('proprietario')}
            </Badge>
          )}
          {usuario.mfaAtiva && (
            <Badge
              variant="outline"
              className="border-emerald-600/40 font-normal text-emerald-800 dark:text-emerald-300"
              title={u('mfaSeloAjuda')}
            >
              <ShieldCheck aria-hidden="true" />
              {u('mfaSelo')}
            </Badge>
          )}
          {pendente && <StatusCliente status={usuario.status} />}
          {usuario.ultimoAcessoEm && (
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {u('ultimoAcesso', { quando: tempoRelativo(usuario.ultimoAcessoEm, locale) })}
            </span>
          )}
        </div>
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-11 shrink-0 sm:size-9"
            aria-label={u('acoesDe', { nome })}
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          {travado && (
            <>
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{motivo}</DropdownMenuLabel>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem
            disabled={travado}
            onSelect={() =>
              atualizar(
                { id: usuario.id, perfil: outroPerfil },
                { onSuccess: () => toast.success(u('perfilAlterado', { nome, perfil: u(`perfis.${outroPerfil}`) })) }
              )
            }
          >
            {outroPerfil === 'admin' ? <ShieldCheck aria-hidden="true" /> : <UserRound aria-hidden="true" />}
            {u(outroPerfil === 'admin' ? 'tornarAdmin' : 'tornarAnalista')}
          </DropdownMenuItem>
          {pendente && (
            <DropdownMenuItem
              disabled={reenviando || restante > 0}
              onSelect={(e) => {
                e.preventDefault();
                clicarReenviar();
              }}
            >
              <RotateCw aria-hidden="true" />
              {restante > 0
                ? t('configuracoes.clientes.reenviarEm', { s: restante })
                : t('configuracoes.clientes.reenviarConvite')}
            </DropdownMenuItem>
          )}
          {podeDesligarMfa && (
            <DropdownMenuItem onSelect={() => onDesligarMfa(usuario)}>
              <ShieldOff aria-hidden="true" />
              {u('mfaDesligar')}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" disabled={travado} onSelect={() => onRemover(usuario)}>
            <Trash2 aria-hidden="true" />
            {u('remover')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

/** Confirmação de uma ação sobre `usuario` (null = fechado). `textos` = prefixo das chaves; `acao` = o rótulo do botão. */
function ConfirmarDialog({ usuario, textos, acao, executar, isPending, erroPadrao, onFechar }) {
  const { t } = useI18n();
  const u = (chave, vars) => t(`configuracoes.usuarios.${chave}`, vars);
  const nome = usuario?.nome || usuario?.email || '';

  const confirmar = async (event) => {
    event.preventDefault(); // mantém o diálogo aberto enquanto o servidor responde
    if (!usuario || isPending) return;
    try {
      const r = await executar(usuario.id);
      toast.success(r.message);
      onFechar();
    } catch (err) {
      toast.error(err.message || u(erroPadrao));
    }
  };

  return (
    <AlertDialog open={Boolean(usuario)} onOpenChange={(aberto) => !aberto && onFechar()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{u(`${textos}Titulo`, { nome })}</AlertDialogTitle>
          <AlertDialogDescription>{u(`${textos}Texto`, { nome })}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-11 sm:h-10" disabled={isPending}>
            {t('app.cancelar')}
          </AlertDialogCancel>
          <AlertDialogAction
            className="h-11 bg-destructive text-white hover:bg-destructive/90 sm:h-10"
            onClick={confirmar}
            disabled={isPending}
          >
            {u(acao)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Usuários de uma empresa (migration 012): a aba Usuários (sem `clienteUuid`) e a seção Acesso do painel do cliente
 * (com). Adicionar, trocar perfil, reenviar o convite e remover. `descricao` troca o texto do topo.
 */
export function UsuariosLista({ clienteUuid, descricao }) {
  const { t } = useI18n();
  const u = (chave, vars) => t(`configuracoes.usuarios.${chave}`, vars);
  const { data, isPending, isError, refetch } = useUsuarios(clienteUuid);
  const [adicionando, setAdicionando] = useState(false);
  const [removendo, setRemovendo] = useState(null);
  const [desligandoMfa, setDesligandoMfa] = useState(null);
  const remover = useRemoverUsuario(clienteUuid);
  const desligarMfa = useDesligarMfaUsuario(clienteUuid);

  const criado = (r) => {
    setAdicionando(false);
    if (r?.convite?.enviado) toast.success(u('conviteEnviado', { email: r.usuario.email }));
    else toast.warning(r?.message || u('conviteNaoEnviado'));
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className="text-sm text-muted-foreground">{descricao ?? u('descricao')}</p>
        <Button type="button" className="h-11 shrink-0 sm:h-10" onClick={() => setAdicionando(true)}>
          <UserPlus aria-hidden="true" />
          {u('adicionar')}
        </Button>
      </div>

      {isPending ? (
        <ul className="divide-y rounded-lg border" aria-busy="true" aria-label={u('carregando')}>
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex items-center gap-3 px-3 py-3 sm:px-4">
              <Skeleton className="size-9 rounded-full" />
              <div className="grid flex-1 gap-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-56 max-w-full" />
              </div>
            </li>
          ))}
        </ul>
      ) : isError ? (
        <div role="alert" className="grid justify-items-start gap-3 rounded-lg border border-dashed px-4 py-6 text-sm">
          <p className="text-muted-foreground">{u('erros.listar')}</p>
          <Button type="button" variant="outline" className="h-11 sm:h-10" onClick={() => refetch()}>
            <RotateCw aria-hidden="true" />
            {t('app.tentarDeNovo')}
          </Button>
        </div>
      ) : (
        <ul className="divide-y rounded-lg border" aria-label={u('lista')}>
          {data.map((usuario) => (
            <Linha
              key={usuario.id}
              usuario={usuario}
              clienteUuid={clienteUuid}
              onRemover={setRemovendo}
              onDesligarMfa={setDesligandoMfa}
            />
          ))}
        </ul>
      )}

      <AdicionarUsuarioDialog
        clienteUuid={clienteUuid}
        open={adicionando}
        onOpenChange={setAdicionando}
        onCriado={criado}
      />
      <ConfirmarDialog
        usuario={removendo}
        textos="remover"
        acao="remover"
        executar={remover.mutateAsync}
        isPending={remover.isPending}
        erroPadrao="erros.remover"
        onFechar={() => setRemovendo(null)}
      />
      <ConfirmarDialog
        usuario={desligandoMfa}
        textos="mfaDesligar"
        acao="mfaDesligarAcao"
        executar={desligarMfa.mutateAsync}
        isPending={desligarMfa.isPending}
        erroPadrao="erros.desligarMfa"
        onFechar={() => setDesligandoMfa(null)}
      />
    </div>
  );
}
