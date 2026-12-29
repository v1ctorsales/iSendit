import { Suspense, lazy, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useMatch } from 'react-router-dom';
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useMe } from '@/features/conta/queries';
import { useI18n } from '@/i18n';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { precisaAtivarMfa } from '@/lib/mfa';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/brand/logo';
import '@/i18n/textos-app';
import { PageContainer, PageHeader } from './page-header';
import { navItemsFor } from './nav-items';
import { ContaInativa, FaixaTeste, PrimeirosPassos } from './conta-avisos';
import { PontoPendente } from './ponto-pendente';
import { PrimeiroAcessoNome } from './primeiro-acesso-nome';

// Conta inativa (013): só as Preferências e a Segurança (a senha) continuam; carregadas só quando abertas nesse estado.
const PreferenciasTab = lazy(() =>
  import('@/features/configuracoes/preferencias-tab').then((m) => ({ default: m.PreferenciasTab }))
);
const SegurancaTab = lazy(() =>
  import('@/features/configuracoes/seguranca-tab').then((m) => ({ default: m.SegurancaTab }))
);

/** Menu com a conta inativa: só Preferências (e Sair, no rodapé). */
const ITENS_CONTA_INATIVA = [{ to: '/configuracoes', chave: 'preferencias', icon: SlidersHorizontal }];

function PreferenciasContaInativa() {
  const { t } = useI18n();
  return (
    <PageContainer size="md">
      <PageHeader title={t('app.nav.itens.preferencias')} />
      <Suspense fallback={null}>
        <div className="grid gap-4">
          <PreferenciasTab />
          <SegurancaTab />
        </div>
      </Suspense>
    </PageContainer>
  );
}

const COLLAPSED_KEY = 'isendit-sidebar-collapsed';

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Classes de cada modo da navegação:
 * - 'sheet': gaveta do celular, sempre com texto.
 * - 'rail':  sidebar fixa (md+). Entre md e lg só ícones; no lg depende de `collapsed`.
 */
function railClasses(mode, collapsed) {
  if (mode === 'sheet') {
    return { label: '', iconOnly: '', tooltip: 'hidden', showWide: '', showNarrow: 'hidden' };
  }
  if (collapsed) {
    return { label: 'sr-only', iconOnly: 'justify-center px-0', tooltip: '', showWide: 'hidden', showNarrow: '' };
  }
  return {
    label: 'md:max-lg:sr-only',
    iconOnly: 'md:max-lg:justify-center md:max-lg:px-0',
    tooltip: 'lg:hidden',
    showWide: 'md:max-lg:hidden',
    showNarrow: 'lg:hidden',
  };
}

/** `pendente`: bolinha âmbar no ícone (aparece também com o menu recolhido) e o motivo no tooltip. */
function NavItem({ item, classes, pendente = false, onNavigate }) {
  const { t } = useI18n();
  const label = t(`app.nav.itens.${item.chave}`);
  const Icon = item.icon;
  // Ativo pela URL (inclui subrotas). Usa Link + useMatch porque o Slot do Tooltip
  // não aceita className em função (a do NavLink).
  const isActive = Boolean(useMatch({ path: item.to, end: false }));
  return (
    <li>
      <Tooltip>
        <TooltipTrigger asChild>
          <Link
            to={item.to}
            onClick={onNavigate}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium text-sidebar-foreground/80 outline-none transition-colors',
              'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
              'focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50',
              isActive && 'bg-sidebar-accent text-sidebar-accent-foreground',
              classes.iconOnly
            )}
          >
            <span className="relative shrink-0">
              <Icon className={cn('size-5', isActive && 'text-sidebar-primary')} aria-hidden="true" />
              {pendente && <PontoPendente className="absolute -top-0.5 -right-0.5 ring-2 ring-sidebar" />}
            </span>
            <span className={cn('truncate', classes.label)}>{label}</span>
          </Link>
        </TooltipTrigger>
        {/* Com pendência, o tooltip aparece também com o menu aberto (menos na gaveta do celular). */}
        <TooltipContent side="right" className={pendente && classes.tooltip !== 'hidden' ? '' : classes.tooltip}>
          {label}
          {pendente && <span className="block">{t('app.nav.mfaPendente')}</span>}
        </TooltipContent>
      </Tooltip>
    </li>
  );
}

function SidebarNav({ mode, collapsed = false, inativa = false, mfaPendente = false, onToggleCollapsed, onNavigate }) {
  const { role, logout } = useAuth();
  const { t } = useI18n();
  const { data: me } = useMe();
  const classes = railClasses(mode, collapsed);
  const items = inativa ? ITENS_CONTA_INATIVA : navItemsFor(role, { ia: me?.ia?.ativa });

  return (
    <div className="flex h-full flex-col gap-2 bg-sidebar text-sidebar-foreground">
      {/* Logo */}
      <div className={cn('flex h-16 shrink-0 items-center px-4', classes.iconOnly)}>
        <Link
          to="/tarefas"
          onClick={onNavigate}
          className="rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50"
          aria-label={t('app.nav.irParaTarefas')}
        >
          <Logo decorative className={cn('h-8 text-sidebar-foreground', classes.showWide)} />
          <Logo decorative variant="mark" className={cn('size-8', classes.showNarrow)} />
        </Link>
      </div>

      {/* Itens */}
      <nav aria-label={t('app.nav.principal')} className="flex-1 overflow-y-auto px-3">
        <ul className="flex flex-col gap-1">
          {items.map((item) => (
            <NavItem
              key={item.to}
              item={item}
              classes={classes}
              pendente={mfaPendente && item.to === '/configuracoes'}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      </nav>

      {/* Rodapé */}
      <div className="flex flex-col gap-1 border-t border-sidebar-border px-3 py-3">
        {role && (
          <div className={cn('mb-1 px-3', classes.showWide)}>
            <p className="text-xs font-semibold uppercase tracking-wide text-sidebar-primary">
              {t(`app.papel.empresa.${role}`)}
            </p>
            <p className="text-xs text-muted-foreground">{t(`app.papel.descricao.${role}`)}</p>
          </div>
        )}
        {role && mode === 'rail' && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                className={cn(
                  'mx-auto mb-1 rounded-sm bg-sidebar-accent px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sidebar-accent-foreground',
                  classes.showNarrow
                )}
              >
                {t(`app.papel.${role}`)}
              </span>
            </TooltipTrigger>
            <TooltipContent side="right" className={classes.tooltip}>
              {t(`app.papel.empresa.${role}`)}
            </TooltipContent>
          </Tooltip>
        )}

        {mode === 'rail' && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                onClick={onToggleCollapsed}
                aria-expanded={!collapsed}
                aria-label={t(collapsed ? 'app.nav.expandir' : 'app.nav.recolher')}
                className={cn(
                  'hidden h-10 w-full justify-start gap-3 px-3 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground lg:flex',
                  classes.iconOnly
                )}
              >
                {collapsed ? (
                  <PanelLeftOpen className="size-5" aria-hidden="true" />
                ) : (
                  <PanelLeftClose className="size-5" aria-hidden="true" />
                )}
                <span className={cn('truncate', classes.label)}>
                  {t(collapsed ? 'app.nav.expandir' : 'app.nav.recolher')}
                </span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right" className={collapsed ? '' : 'hidden'}>
              {t('app.nav.expandir')}
            </TooltipContent>
          </Tooltip>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              onClick={logout}
              className={cn(
                'h-10 w-full justify-start gap-3 px-3 text-destructive hover:bg-destructive/10 hover:text-destructive',
                classes.iconOnly
              )}
            >
              <LogOut className="size-5" aria-hidden="true" />
              <span className={cn('truncate', classes.label)}>{t('app.nav.sair')}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right" className={classes.tooltip}>
            {t('app.nav.sair')}
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

/**
 * Layout das telas logadas.
 * - Celular (< md): barra superior com logo e menu em Sheet.
 * - Tablet (md–lg): sidebar de 64px só com ícones.
 * - Desktop (≥ lg): sidebar de 240px, recolhível para 64px (preferência no localStorage).
 */
export function AppShell() {
  // Valida a sessão do localStorage em segundo plano (o app já abriu): um 401 aqui dispara
  // `auth:expired` e o AuthContext faz logout. Os dados ficam em cache para a aba Informações.
  const me = useMe();
  const { idioma, setIdiomaDaEmpresa, atualizarUsuario, conta: contaDaSessao, atualizarConta, role } = useAuth();
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(readCollapsed);

  // Idioma salvo da empresa: o login já trouxe, mas outra pessoa no mesmo login pode ter mudado.
  // `undefined` = servidor sem o campo (antes da migration 005): não mexe.
  const idiomaDoServidor = me.data?.idioma;
  useEffect(() => {
    if (idiomaDoServidor !== undefined && idiomaDoServidor !== idioma) setIdiomaDaEmpresa(idiomaDoServidor);
  }, [idiomaDoServidor, idioma, setIdiomaDaEmpresa]);

  // Usuário logado (012): o perfil ou o nome podem ter mudado desde o login (outro Admin trocou, ou a pessoa salvou o
  // nome em outra aba). O `me` é a verdade; a sessão acompanha (menus e abas por perfil).
  const usuarioDoServidor = me.data?.usuario;
  useEffect(() => {
    if (usuarioDoServidor) {
      atualizarUsuario({
        nome: usuarioDoServidor.nome,
        perfil: usuarioDoServidor.perfil,
        dono: usuarioDoServidor.dono,
      });
    }
  }, [usuarioDoServidor, atualizarUsuario]);
  // Estado da conta (013): o do `me` é a verdade; antes dele chegar, o do login (sessão).
  const contaDoServidor = me.data?.conta;
  useEffect(() => {
    if (contaDoServidor !== undefined) atualizarConta(contaDoServidor);
  }, [contaDoServidor, atualizarConta]);
  const conta = me.data ? (contaDoServidor ?? null) : contaDaSessao;
  const inativa = conta?.estado === 'expirada';

  // Verificação em duas etapas desligada (022): bolinha em Configurações até a pessoa ligar.
  const mfaPendente = precisaAtivarMfa(me.data);

  // Primeiro acesso sem nome (usuários migrados): pede o nome antes de seguir.
  const semNome = Boolean(usuarioDoServidor) && !usuarioDoServidor.nome;

  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0');
    } catch {
      // ignora
    }
  }, [collapsed]);

  // Fecha a gaveta ao trocar de rota (inclusive pelo botão voltar). Ajuste durante o render, sem efeito.
  const [prevPath, setPrevPath] = useState(location.pathname);
  if (location.pathname !== prevPath) {
    setPrevPath(location.pathname);
    setMobileOpen(false);
  }

  return (
    <div className="min-h-svh bg-background text-foreground">
      {/* Barra superior (celular) */}
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between gap-2 border-b bg-sidebar px-3 md:hidden">
        <Link
          to="/tarefas"
          className="rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          aria-label={t('app.nav.irParaTarefas')}
        >
          <Logo decorative className="h-7 text-sidebar-foreground" />
        </Link>
        <Button
          variant="ghost"
          size="icon-lg"
          onClick={() => setMobileOpen(true)}
          aria-label={t('app.nav.abrirMenu')}
          aria-expanded={mobileOpen}
        >
          <Menu className="size-6" aria-hidden="true" />
        </Button>
      </header>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 max-w-[85vw] gap-0 p-0 md:hidden">
          <SheetTitle className="sr-only">{t('app.nav.menu')}</SheetTitle>
          <SheetDescription className="sr-only">{t('app.nav.menuDescricao')}</SheetDescription>
          <SidebarNav
            mode="sheet"
            inativa={inativa}
            mfaPendente={mfaPendente}
            onNavigate={() => setMobileOpen(false)}
          />
        </SheetContent>
      </Sheet>

      {/* Sidebar fixa (md+) */}
      <aside
        aria-label={t('app.nav.menuLateral')}
        className={cn(
          'fixed inset-y-0 left-0 z-30 hidden w-16 border-r border-sidebar-border transition-[width] duration-200 md:block',
          collapsed ? 'lg:w-16' : 'lg:w-60'
        )}
      >
        <SidebarNav
          mode="rail"
          collapsed={collapsed}
          inativa={inativa}
          mfaPendente={mfaPendente}
          onToggleCollapsed={() => setCollapsed((c) => !c)}
        />
      </aside>

      {/* Conteúdo: começa depois da sidebar */}
      <main
        id="conteudo"
        className={cn(
          'flex min-h-[calc(100svh-3.5rem)] min-w-0 flex-col transition-[padding] duration-200 md:min-h-svh md:pl-16',
          collapsed ? 'lg:pl-16' : 'lg:pl-60'
        )}
      >
        {inativa ? (
          location.pathname === '/configuracoes' ? (
            <PreferenciasContaInativa />
          ) : (
            <ContaInativa conta={conta} />
          )
        ) : (
          <>
            {/* Faixa do teste: só os usuários da Administradora (os clientes não veem). */}
            {role === 'pai' && <FaixaTeste conta={conta} />}
            {role === 'pai' && location.pathname === '/tarefas' && <PrimeirosPassos />}
            <Outlet />
          </>
        )}
      </main>
      <PrimeiroAcessoNome open={semNome} />
    </div>
  );
}
