import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { FullPageSpinner } from '@/components/layout/full-page-spinner';

/**
 * Guarda de rota.
 * - Sem sessão → /login (guarda a rota pedida em state.from).
 * - `role` ('pai' | 'filha') diferente da empresa → /tarefas.
 * - `perfil` ('admin' | 'analista', migration 012) diferente do usuário → /tarefas.
 * Renderiza `children` ou, se não houver, o <Outlet/> das rotas filhas.
 */
export function ProtectedRoute({ role, perfil, children }) {
  const { isAuthenticated, loading, role: userRole, perfil: userPerfil } = useAuth();
  const location = useLocation();

  if (loading) return <FullPageSpinner />;

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }

  if ((role && role !== userRole) || (perfil && perfil !== userPerfil)) {
    return <Navigate to="/tarefas" replace />;
  }

  return children ?? <Outlet />;
}

/**
 * Rotas só para quem NÃO está logado (ex.: /login).
 * Logado → volta para a rota que pediu o login (state.from) ou /tarefas.
 * É isto que leva o usuário adiante depois do login.
 */
export function PublicOnlyRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageSpinner />;
  if (isAuthenticated) {
    const from = location.state?.from;
    const destino =
      typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/login')
        ? from
        : '/tarefas';
    return <Navigate to={destino} replace />;
  }
  return children;
}
