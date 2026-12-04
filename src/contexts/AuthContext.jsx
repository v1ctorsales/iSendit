// src/contexts/AuthContext.jsx
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useI18n } from '@/i18n';
import { api, AUTH_EXPIRED_EVENT } from '@/lib/api';
import { queryClient } from '@/lib/query-client';

const AuthContext = createContext();

// `idiomaEmpresa`: idioma salvo da empresa (pt-BR | en; ausente = automático). Lido também por src/i18n/regiao.js
// antes do primeiro render, para o app abrir direto no idioma da empresa.
const STORAGE_KEYS = ['authToken', 'uuid', 'destinataria', 'empresaPai_uuid', 'idiomaEmpresa'];
const IDIOMAS_EMPRESA = ['pt-BR', 'en'];
const idiomaValido = (v) => (IDIOMAS_EMPRESA.includes(v) ? v : null);

function gravarIdiomaEmpresa(idioma) {
  try {
    if (idioma) localStorage.setItem('idiomaEmpresa', idioma);
    else localStorage.removeItem('idiomaEmpresa');
  } catch {
    // ignora
  }
}

const EMPTY_SESSION = {
  isAuthenticated: false,
  token: null,
  uuid: null,
  destinataria: false,
  empresaPai: null,
  idioma: null,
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
        idioma: idiomaValido(localStorage.getItem('idiomaEmpresa')),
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
  const { t, definirIdiomaDaEmpresa } = useI18n();
  // A sessão é lida na inicialização do estado, então o primeiro render já sabe se há login
  // e o refresh numa rota protegida não redireciona para /login.
  const [session, setSession] = useState(readStoredSession);
  // Mantido para as guardas de rota. Como a leitura é síncrona, nunca fica true na prática;
  // existe para quando a sessão passar a ser validada no servidor.
  const [loading] = useState(false);

  /**
   * Abre a sessão com uma resposta no formato do login (account/login ou account/acceptConvite):
   * { token, uuid, destinataria, empresaPai_uuid, idioma }.
   */
  const entrarComSessao = useCallback(
    (data) => {
      // Cache limpo antes de a nova sessão existir: nada de outra conta pode aparecer.
      queryClient.clear();
      setSession({
        isAuthenticated: true,
        token: data.token,
        uuid: data.uuid,
        destinataria: data.destinataria === true,
        empresaPai: data.empresaPai_uuid ?? null,
        idioma: idiomaValido(data.idioma),
      });

      localStorage.setItem('authToken', data.token);
      localStorage.setItem('uuid', data.uuid);
      localStorage.setItem('destinataria', String(data.destinataria === true));
      localStorage.setItem('empresaPai_uuid', data.empresaPai_uuid ?? '');
      gravarIdiomaEmpresa(idiomaValido(data.idioma));
      // A partir daqui vale o idioma da empresa (null = automático: escolha manual ou região).
      definirIdiomaDaEmpresa(idiomaValido(data.idioma));
    },
    [definirIdiomaDaEmpresa]
  );

  const login = async (username, password) => {
    try {
      const data = await api(
        'account',
        'login',
        { username, password },
        { auth: false, fallback: 'comum.erros.generico' }
      );
      entrarComSessao(data);

      return { success: true, uuid: data.uuid, destinataria: data.destinataria, empresaPai: data.empresaPai_uuid };
    } catch (error) {
      // code/status deixam a tela de login mostrar o erro no idioma ativo (login_invalido, sem conexão).
      return {
        success: false,
        message: error.message || t('comum.erros.generico'),
        code: error.code,
        status: error.status,
      };
    }
  };

  /** Sai (botão Sair ou sessão expirada): storage, cache do TanStack Query e só então o login. */
  const logout = useCallback(() => {
    clearStoredSession();
    queryClient.cancelQueries();
    queryClient.clear();
    setSession(EMPTY_SESSION);
    // Sem login vale a regra do visitante (escolha manual neste navegador, senão a região).
    definirIdiomaDaEmpresa(null);
    navigate('/login', { replace: true });
  }, [navigate, definirIdiomaDaEmpresa]);

  /**
   * Idioma salvo da empresa mudou (account/me trouxe outro, ou as Preferências salvaram): guarda com a sessão e
   * troca o idioma da tela sem recarregar. Resolve com o `t` do idioma que ficou em uso.
   */
  const setIdiomaDaEmpresa = useCallback(
    (valor) => {
      const idioma = idiomaValido(valor);
      gravarIdiomaEmpresa(idioma);
      setSession((s) => (s.isAuthenticated ? { ...s, idioma } : s));
      return definirIdiomaDaEmpresa(idioma);
    },
    [definirIdiomaDaEmpresa]
  );

  // Token recusado pelo servidor (expirou, ou é de antes da API nova): volta para o login.
  useEffect(() => {
    const onExpired = () => {
      if (!localStorage.getItem('authToken')) return;
      logout();
      // `t` antes do logout: o aviso sai no idioma em que a pessoa estava.
      toast.error(t('comum.erros.sessaoExpirada'), { id: 'sessao-expirada' });
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, [logout, t]);

  const role = session.isAuthenticated ? (session.destinataria ? 'pai' : 'filha') : null;

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: session.isAuthenticated,
        loading,
        login,
        entrarComSessao,
        logout,
        role,
        uuid: session.uuid,
        idioma: session.idioma,
        setIdiomaDaEmpresa,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  return useContext(AuthContext);
}
