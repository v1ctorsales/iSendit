// src/contexts/AuthContext.jsx
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { api, AUTH_EXPIRED_EVENT } from '@/lib/api';
import { queryClient } from '@/lib/query-client';

const AuthContext = createContext();

const STORAGE_KEYS = ['authToken', 'uuid', 'destinataria', 'empresaPai_uuid'];

const EMPTY_SESSION = {
  isAuthenticated: false,
  token: null,
  uuid: null,
  destinataria: false,
  empresaPai: null,
};

/** Lê a sessão do localStorage de forma síncrona (antes do primeiro render). */
function readStoredSession() {
  try {
    const token = localStorage.getItem('authToken');
    const uuid = localStorage.getItem('uuid');
    const destinataria = localStorage.getItem('destinataria');
    const empresaPai = localStorage.getItem('empresaPai_uuid');

    if (token && uuid && destinataria) {
      return {
        isAuthenticated: true,
        token,
        uuid,
        destinataria: destinataria === 'true',
        empresaPai: empresaPai && empresaPai !== 'null' && empresaPai !== 'undefined' ? empresaPai : null,
      };
    }
  } catch {
    // localStorage indisponível: segue sem sessão
  }
  return EMPTY_SESSION;
}

function clearStoredSession() {
  try {
    STORAGE_KEYS.forEach((key) => localStorage.removeItem(key));
  } catch {
    // ignora
  }
}

/**
 * Só a sessão (token no localStorage, papel, uuid), login e logout. Dados do servidor (inclusive
 * account/me) ficam no TanStack Query: ver useMe() em features/conta/queries.js.
 */
export const AuthProvider = ({ children }) => {
  const navigate = useNavigate();
  // A sessão é lida na inicialização do estado, então o primeiro render já sabe se há login
  // e o refresh numa rota protegida não redireciona para /login.
  const [session, setSession] = useState(readStoredSession);
  // Mantido para as guardas de rota. Como a leitura é síncrona, nunca fica true na prática;
  // existe para quando a sessão passar a ser validada no servidor.
  const [loading] = useState(false);

  const login = async (username, password) => {
    try {
      const data = await api(
        'account',
        'login',
        { username, password },
        { auth: false, fallback: 'Erro ao fazer login' }
      );
      // Cache limpo antes de a nova sessão existir: nada de outra conta pode aparecer.
      queryClient.clear();
      setSession({
        isAuthenticated: true,
        token: data.token,
        uuid: data.uuid,
        destinataria: data.destinataria === true,
        empresaPai: data.empresaPai_uuid ?? null,
      });

      localStorage.setItem('authToken', data.token);
      localStorage.setItem('uuid', data.uuid);
      localStorage.setItem('destinataria', String(data.destinataria === true));
      localStorage.setItem('empresaPai_uuid', data.empresaPai_uuid ?? '');

      return { success: true, uuid: data.uuid, destinataria: data.destinataria, empresaPai: data.empresaPai_uuid };
    } catch (error) {
      return { success: false, message: error.message || 'Erro ao fazer login' };
    }
  };

  /** Sai (botão Sair ou sessão expirada): storage, cache do TanStack Query e só então o login. */
  const logout = useCallback(() => {
    clearStoredSession();
    queryClient.cancelQueries();
    queryClient.clear();
    setSession(EMPTY_SESSION);
    navigate('/login', { replace: true });
  }, [navigate]);

  // Token recusado pelo servidor (expirou, ou é de antes da API nova): volta para o login.
  useEffect(() => {
    const onExpired = () => {
      if (!localStorage.getItem('authToken')) return;
      logout();
      toast.error('Sua sessão expirou. Entre novamente.', { id: 'sessao-expirada' });
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, [logout]);

  const role = session.isAuthenticated ? (session.destinataria ? 'pai' : 'filha') : null;

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: session.isAuthenticated,
        loading,
        login,
        logout,
        role,
        uuid: session.uuid,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  return useContext(AuthContext);
}
