import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ArrowRight, Mail, Menu, MessageCircle, Moon, Sun } from 'lucide-react';
import '@fontsource-variable/jetbrains-mono';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/components/theme-provider';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { DIAS_TESTE_PRO } from '@/config/planos';
import { EMAIL_COMERCIAL, NAV_PUBLICA, REDES, SITE, WHATSAPP_NUMERO, whatsappUrl } from '@/config/site';
import { cn } from '@/lib/utils';
import { Container } from './components/section';
import { CtaLink } from './components/cta';
import { contatoCom } from './components/cta-classes';

const navLinkClass = ({ isActive }) =>
  cn(
    'rounded-md px-3 py-2 text-sm font-medium outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
    isActive ? 'text-foreground' : 'text-muted-foreground'
  );

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const escuro = resolvedTheme === 'dark';
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-10"
      onClick={() => setTheme(escuro ? 'light' : 'dark')}
      aria-label={escuro ? 'Usar tema claro' : 'Usar tema escuro'}
    >
      {escuro ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </Button>
  );
}

function formatarTelefone(numero) {
  // 553191173876 → +55 31 9117-3876
  const m = numero.match(/^(\d{2})(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `+${m[1]} ${m[2]} ${m[3]}-${m[4]}` : `+${numero}`;
}

function Header() {
  const { isAuthenticated } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const [prevPath, setPrevPath] = useState(location.pathname);
  if (prevPath !== location.pathname) {
    setPrevPath(location.pathname);
    setOpen(false);
  }

  const entrar = isAuthenticated ? { to: '/tarefas', label: 'Ir para o app' } : { to: '/login', label: 'Entrar' };

  return (
    <header className="sticky top-0 z-40 border-b bg-background">
      <Container className="flex h-16 items-center justify-between gap-4">
        <Link
          to="/"
          className="rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          aria-label={`${SITE.nome}: página inicial`}
        >
          <Logo decorative className="h-8 text-foreground" />
        </Link>

        <nav aria-label="Principal" className="hidden items-center gap-1 md:flex">
          {NAV_PUBLICA.map((item) => (
            <NavLink key={item.to} to={item.to} className={navLinkClass}>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <ThemeToggle />
          <Link to={entrar.to} className={cn(navLinkClass({ isActive: false }), 'text-foreground')}>
            {entrar.label}
          </Link>
          <CtaLink to={contatoCom('teste-pro')} size="default" className="h-10 px-4 text-sm">
            Testar o Pro
          </CtaLink>
        </div>

        <div className="flex items-center gap-1 md:hidden">
          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon"
            className="size-10"
            onClick={() => setOpen(true)}
            aria-label="Abrir menu"
            aria-expanded={open}
          >
            <Menu className="size-6" aria-hidden="true" />
          </Button>
        </div>
      </Container>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-72 max-w-[85vw] gap-0 p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SheetDescription className="sr-only">Navegação do site do {SITE.nome}</SheetDescription>
          <div className="flex h-16 items-center border-b px-5">
            <Logo decorative className="h-7 text-foreground" />
          </div>
          <nav aria-label="Principal (celular)" className="flex flex-col gap-1 p-3">
            {NAV_PUBLICA.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(navLinkClass({ isActive }), 'flex h-11 items-center text-base', isActive && 'bg-accent')
                }
              >
                {item.label}
              </NavLink>
            ))}
            <Link to={entrar.to} className={cn(navLinkClass({ isActive: false }), 'flex h-11 items-center text-base')}>
              {entrar.label}
            </Link>
          </nav>
          <div className="mt-auto border-t p-4">
            <CtaLink to={contatoCom('teste-pro')} className="w-full">
              Testar o Pro por {DIAS_TESTE_PRO} dias
            </CtaLink>
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}

function Footer() {
  const ano = new Date().getFullYear();
  return (
    <footer className="border-t bg-muted/40">
      <Container className="grid gap-10 py-12 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-3 lg:col-span-2">
          <Logo decorative className="h-8 text-foreground" />
          <p className="max-w-sm text-sm text-muted-foreground">{SITE.slogan}</p>
        </div>

        <nav aria-label="Rodapé" className="space-y-3">
          <h2 className="text-sm font-semibold">Produto</h2>
          <ul className="space-y-2 text-sm">
            {[{ to: '/', label: 'Início' }, ...NAV_PUBLICA, { to: '/login', label: 'Entrar' }].map((item) => (
              <li key={item.to}>
                <Link
                  to={item.to}
                  className="rounded-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="space-y-3">
          <h2 className="text-sm font-semibold">Contato</h2>
          <ul className="space-y-2 text-sm">
            <li>
              <a
                href={whatsappUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <MessageCircle className="size-4" aria-hidden="true" />
                WhatsApp {formatarTelefone(WHATSAPP_NUMERO)}
              </a>
            </li>
            <li>
              <a
                href={`mailto:${EMAIL_COMERCIAL}`}
                className="inline-flex items-center gap-2 rounded-sm break-all text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <Mail className="size-4 shrink-0" aria-hidden="true" />
                {EMAIL_COMERCIAL}
              </a>
            </li>
            {REDES.map((rede) => (
              <li key={rede.id}>
                <a
                  href={rede.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-sm text-muted-foreground hover:text-foreground"
                >
                  <ArrowRight className="size-4" aria-hidden="true" />
                  {rede.nome}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </Container>
      <Container className="flex flex-col gap-2 border-t py-6 text-xs text-muted-foreground sm:flex-row sm:justify-between">
        <p>
          © {ano} {SITE.nome}
        </p>
        <p>{SITE.avisoFortinet}</p>
      </Container>
    </footer>
  );
}

/** Layout das páginas públicas: cabeçalho, conteúdo e rodapé. */
export function PublicLayout() {
  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <a
        href="#conteudo"
        className="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:ring-[3px] focus:ring-ring/50"
      >
        Pular para o conteúdo
      </a>
      <Header />
      <main id="conteudo" className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}
