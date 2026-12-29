import { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/query-client';
import {
  AjudaPage,
  AppShell,
  CadastroPage,
  ComoFuncionaPage,
  ConfiguracoesPage,
  ContatoPage,
  ConvitePage,
  EnviosPage,
  FirewallPage,
  LandingPage,
  LoginPage,
  NotFoundPage,
  ObjetosPage,
  PrecosPage,
  PublicLayout,
  ResetPW,
  PedirComIaPage,
  VpnPage,
} from './router';
import { useAuth } from './contexts/AuthContext';
import { ProtectedRoute, PublicOnlyRoute } from './components/auth/protected-route';
import { FullPageSpinner } from './components/layout/full-page-spinner';
import { useI18n } from './i18n';

// Toasts só existem no app (login, reset e telas logadas). Fora das páginas públicas,
// para a landing não baixar nem avaliar o sonner.
const Toaster = lazy(() => import('./components/ui/sonner').then((m) => ({ default: m.Toaster })));
// Devtools do TanStack Query só no `npm run dev`: no build de produção `import.meta.env.DEV` é false,
// o import some e o pacote não entra no bundle.
const QueryDevtools = import.meta.env.DEV
  ? lazy(() => import('@tanstack/react-query-devtools').then((m) => ({ default: m.ReactQueryDevtools })))
  : null;
const ROTAS_PUBLICAS = new Set(['/', '/como-funciona', '/precos', '/contato']);

/** Suspense por página: dentro do AppShell, só o conteúdo mostra o carregando (o menu fica). */
function ConteudoCarregando() {
  const { t } = useI18n();
  return (
    <div role="status" className="flex min-h-[50svh] items-center justify-center">
      <span className="size-8 animate-spin rounded-full border-2 border-muted border-t-primary" aria-hidden="true" />
      <span className="sr-only">{t('comum.carregando')}</span>
    </div>
  );
}
const page = (el) => <Suspense fallback={<ConteudoCarregando />}>{el}</Suspense>;

/** `/`: logado vai direto para as tarefas; visitante vê a landing. */
function Home() {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <Navigate to="/tarefas" replace /> : page(<LandingPage />);
}

function App() {
  const { pathname } = useLocation();
  const comToasts = !ROTAS_PUBLICAS.has(pathname);
  return (
    <QueryClientProvider client={queryClient}>
      <Suspense fallback={<FullPageSpinner />}>
        <Routes>
          {/* Site público */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<Home />} />
            <Route path="/como-funciona" element={page(<ComoFuncionaPage />)} />
            <Route path="/precos" element={page(<PrecosPage />)} />
            <Route path="/contato" element={page(<ContatoPage />)} />
            <Route path="*" element={page(<NotFoundPage />)} />
          </Route>
          <Route path="/signup" element={<Navigate to="/cadastro" replace />} />

          {/* Acesso */}
          <Route
            path="/login"
            element={
              <PublicOnlyRoute>
                <LoginPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/cadastro"
            element={
              <PublicOnlyRoute>
                <CadastroPage />
              </PublicOnlyRoute>
            }
          />
          <Route path="/reset-password" element={<ResetPW />} />
          {/* Convite do cliente: público (a página trata quem já está logado). */}
          <Route path="/convite" element={<ConvitePage />} />

          {/* Logadas: dentro do AppShell */}
          <Route
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          >
            <Route
              path="/pedir-com-ia"
              element={<ProtectedRoute role="filha">{page(<PedirComIaPage />)}</ProtectedRoute>}
            />
            <Route path="/firewall" element={<ProtectedRoute role="filha">{page(<FirewallPage />)}</ProtectedRoute>} />
            <Route path="/objetos" element={<ProtectedRoute role="filha">{page(<ObjetosPage />)}</ProtectedRoute>} />
            <Route path="/vpn" element={<ProtectedRoute role="filha">{page(<VpnPage />)}</ProtectedRoute>} />
            <Route path="/tarefas" element={page(<EnviosPage />)} />
            <Route path="/configuracoes" element={page(<ConfiguracoesPage />)} />
            <Route path="/ajuda" element={page(<AjudaPage />)} />
          </Route>
        </Routes>
      </Suspense>
      {/* Embaixo para não cobrir o cabeçalho e o botão fechar dos painéis laterais */}
      {comToasts && (
        <Suspense fallback={null}>
          <Toaster position="bottom-right" richColors closeButton />
        </Suspense>
      )}
      {QueryDevtools && (
        <Suspense fallback={null}>
          <QueryDevtools buttonPosition="bottom-left" />
        </Suspense>
      )}
    </QueryClientProvider>
  );
}

export default App;
