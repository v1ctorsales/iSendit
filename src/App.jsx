import { Routes, Route, Navigate } from 'react-router-dom';
import PageLogin from './components/PageLogin';
import { FirewallPage, ObjetosPage, EnviosPage, ConfiguracoesPage, AjudaPage, ResetPW, SignUp } from './router';
import { ProtectedRoute, PublicOnlyRoute } from './components/auth/protected-route';
import { AppShell } from './components/layout/app-shell';
import { Toaster } from './components/ui/sonner';

function App() {
  return (
    <>
      <Routes>
        {/* Públicas */}
        <Route path="/login" element={<PublicOnlyRoute><PageLogin /></PublicOnlyRoute>} />
        <Route path="/reset-password" element={<ResetPW />} />
        <Route path="/signup" element={<SignUp />} />

        {/* Logadas: dentro do AppShell */}
        <Route element={<ProtectedRoute><AppShell /></ProtectedRoute>}>
          <Route path="/" element={<Navigate to="/tarefas" replace />} />
          <Route path="/firewall" element={<ProtectedRoute role="filha"><FirewallPage /></ProtectedRoute>} />
          <Route path="/objetos" element={<ProtectedRoute role="filha"><ObjetosPage /></ProtectedRoute>} />
          <Route path="/tarefas" element={<EnviosPage />} />
          <Route path="/configuracoes" element={<ConfiguracoesPage />} />
          <Route path="/ajuda" element={<AjudaPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/tarefas" replace />} />
      </Routes>
      {/* Embaixo para não cobrir o cabeçalho e o botão fechar dos painéis laterais */}
      <Toaster position="bottom-right" richColors closeButton />
    </>
  );
}

export default App;
