import { Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import {
  AjudaPage,
  AppShell,
  ComoFuncionaPage,
  ConfiguracoesPage,
  ContatoPage,
  EnviosPage,
  FirewallPage,
  LandingPage,
  LoginPage,
  NotFoundPage,
  ObjetosPage,
  PrecosPage,
  PublicLayout,
  ResetPW,
} from './router';
import { useAuth } from './contexts/AuthContext';
import { ProtectedRoute, PublicOnlyRoute } from './components/auth/protected-route';
import { FullPageSpinner } from './components/layout/full-page-spinner';
import { Toaster } from './components/ui/sonner';

/** Suspense por página: dentro do AppShell, só o conteúdo mostra o carregando (o menu fica). */
const ConteudoCarregando = () => (
  <div role="status" className="flex min-h-[50svh] items-center justify-center">
    <span className="size-8 animate-spin rounded-full border-2 border-muted border-t-primary" aria-hidden="true" />
    <span className="sr-only">Carregando…</span>
  </div>
);
const page = (el) => <Suspense fallback={<ConteudoCarregando />}>{el}</Suspense>;

/** `/`: logado vai direto para as tarefas; visitante vê a landing. */
function Home() {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <Navigate to="/tarefas" replace /> : page(<LandingPage />);
}

function App() {
  return (
    <>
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
          <Route path="/signup" element={<Navigate to="/precos" replace />} />

          {/* Acesso */}
          <Route
            path="/login"
            element={
              <PublicOnlyRoute>
                <LoginPage />
              </PublicOnlyRoute>
            }
          />
          <Route path="/reset-password" element={<ResetPW />} />

          {/* Logadas: dentro do AppShell */}
          <Route
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          >
            <Route path="/firewall" element={<ProtectedRoute role="filha">{page(<FirewallPage />)}</ProtectedRoute>} />
            <Route path="/objetos" element={<ProtectedRoute role="filha">{page(<ObjetosPage />)}</ProtectedRoute>} />
            <Route path="/tarefas" element={page(<EnviosPage />)} />
            <Route path="/configuracoes" element={page(<ConfiguracoesPage />)} />
            <Route path="/ajuda" element={page(<AjudaPage />)} />
          </Route>
        </Routes>
      </Suspense>
      {/* Embaixo para não cobrir o cabeçalho e o botão fechar dos painéis laterais */}
      <Toaster position="bottom-right" richColors closeButton />
    </>
  );
}

export default App;
