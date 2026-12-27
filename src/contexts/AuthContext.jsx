// src/contexts/AuthContext.jsx
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useI18n } from '@/i18n';
import { api, AUTH_CONTA_INATIVA_EVENT, AUTH_EXPIRED_EVENT, AUTH_PERFIL_EVENT } from '@/lib/api';
import { normalizarConta } from '@/lib/conta';
import { queryClient } from '@/lib/query-client';
import { chaves } from '@/lib/query-keys';

const AuthContext = createContext();

// `idiomaEmpresa`: idioma salvo (pt-BR | en; ausente = automático). Desde a 012 é o do USUÁRIO (o nome da chave ficou):
// lido também por src/i18n/regiao.js antes do primeiro render, para o app abrir direto no idioma da pessoa.
// `usuario`: { id, nome, perfil, dono } da pessoa logada (JSON).
// `conta` (013): o estado da conta da resposta do login (JSON), para a tela certa antes do `me` chegar.
const STORAGE_KEYS = ['authToken', 'uuid', 'destinataria', 'empresaPai_uuid', 'idiomaEmpresa', 'usuario', 'conta'];
const PERFIS = ['admin', 'analista'];

/** `{ id, nome, perfil, dono }` válido ou null. */
function usuarioValido(u) {
  if (!u || typeof u !== 'object' || typeof u.id !== 'string' || !PERFIS.includes(u.perfil)) return null;
  return {
    id: u.id,
    nome: typeof u.nome === 'string' && u.nome ? u.nome : null,
    perfil: u.perfil,
    dono: u.dono === true,
  };
}

function lerUsuario() {
  try {
    return usuarioValido(JSON.parse(localStorage.getItem('usuario') || 'null'));
  } catch {
    return null;
  }
}

function gravarUsuario(usuario) {
  try {
    if (usuario) localStorage.setItem('usuario', JSON.stringify(usuario));
    else localStorage.removeItem('usuario');
  } catch {
    // ignora
  }
}
function lerConta() {
  try {
    return normalizarConta(JSON.parse(localStorage.getItem('conta') || 'null'));
  } catch {
    return null;
  }
}

function gravarConta(conta) {
  try {
    if (conta) localStorage.setItem('conta', JSON.stringify(conta));
    else localStorage.removeItem('conta');
  } catch {
    // ignora
  }
}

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
  usuario: null,
  conta: null,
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
        // Sessão de antes da 012 não tem usuário: o token também é antigo, o servidor dá 401 e a pessoa entra de novo.
        usuario: lerUsuario(),
        conta: lerConta(),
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
   * { token, uuid, destinataria, empresaPai_uuid, idioma, usuario: { id, nome, perfil, dono } }.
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
        usuario: usuarioValido(data.usuario),
        conta: normalizarConta(data.conta),
      });

      localStorage.setItem('authToken', data.token);
      gravarUsuario(usuarioValido(data.usuario));
      gravarConta(normalizarConta(data.conta));
      localStorage.setItem('uuid', data.uuid);
      localStorage.setItem('destinataria', String(data.destinataria === true));
      localStorage.setItem('empresaPai_uuid', data.empresaPai_uuid ?? '');
      gravarIdiomaEmpresa(idiomaValido(data.idioma));
      // A partir daqui vale o idioma da empresa (null = automático: escolha manual ou região).
      definirIdiomaDaEmpresa(idiomaValido(data.idioma));
    },
    [definirIdiomaDaEmpresa]
  );

  // code/status deixam a tela de login mostrar o erro no idioma ativo (login_invalido, sem conexão).
  const falhaDoLogin = (error) => ({
    success: false,
    message: error.message || t('comum.erros.generico'),
    code: error.code,
    status: error.status,
  });

  const login = async (username, password) => {
    try {
      const data = await api(
        'account',
        'login',
        { username, password },
        { auth: false, fallback: 'comum.erros.generico' }
      );
      // 022: a senha está certa, falta o código (nenhuma sessão ainda). O desafio fica só no estado da página.
      if (data?.mfa) return { success: false, mfa: true, desafio: data.desafio };
      entrarComSessao(data);

      return { success: true, uuid: data.uuid, destinataria: data.destinataria, empresaPai: data.empresaPai_uuid };
    } catch (error) {
      return falhaDoLogin(error);
    }
  };

  /** Segunda etapa do login (022): código do app ou de recuperação. Mesma resposta do `login`. */
  const confirmarMfa = async (desafio, codigo) => {
    try {
      const data = await api(
        'account',
        'loginMfa',
        { desafio, codigo },
        { auth: false, fallback: 'comum.erros.generico' }
      );
      entrarComSessao(data);
      return { success: true };
    } catch (error) {
      return falhaDoLogin(error);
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

  /**
   * O usuário logado mudou no servidor (o `me` trouxe outro nome ou perfil, ou a pessoa salvou o próprio nome): guarda
   * com a sessão. `parcial` = campos de `{ nome, perfil, dono }`.
   */
  const atualizarUsuario = useCallback((parcial) => {
    setSession((s) => {
      if (!s.isAuthenticated || !s.usuario) return s;
      const usuario = usuarioValido({ ...s.usuario, ...parcial });
      if (!usuario) return s;
      const igual =
        usuario.nome === s.usuario.nome && usuario.perfil === s.usuario.perfil && usuario.dono === s.usuario.dono;
      if (igual) return s;
      gravarUsuario(usuario);
      return { ...s, usuario };
    });
  }, []);

  /** Estado da conta (013) mudou no servidor (o `me` trouxe outro): guarda com a sessão. */
  const atualizarConta = useCallback((valor) => {
    const conta = normalizarConta(valor);
    setSession((s) => {
      if (!s.isAuthenticated || JSON.stringify(s.conta) === JSON.stringify(conta)) return s;
      gravarConta(conta);
      return { ...s, conta };
    });
  }, []);

  /** Token novo da mesma pessoa (troca de senha: as outras sessões dela caem, esta continua). */
  const trocarToken = useCallback((token) => {
    if (!token) return;
    localStorage.setItem('authToken', token);
    setSession((s) => (s.isAuthenticated ? { ...s, token } : s));
  }, []);

  // Ação só de Admin (403 perfil): o toast do servidor e a sessão continua.
  useEffect(() => {
    const onPerfil = (e) => {
      toast.error(e.detail?.message || t('comum.erros.semPermissao'), { id: 'sem-permissao' });
    };
    window.addEventListener(AUTH_PERFIL_EVENT, onPerfil);
    return () => window.removeEventListener(AUTH_PERFIL_EVENT, onPerfil);
  }, [t]);

  // Conta da Administradora expirada (403 conta_inativa em qualquer chamada, 013): a sessão continua, a tela troca para
  // o aviso (AppShell) e o `me` é relido. Sem toast de erro: os que a chamada recusada tiver mostrado saem.
  useEffect(() => {
    const onContaInativa = (e) => {
      setSession((s) => {
        if (!s.isAuthenticated) return s;
        const conta = normalizarConta({
          ...(s.conta ?? {}),
          estado: 'expirada',
          diasRestantes: null,
          motivo: e.detail?.motivo ?? s.conta?.motivo ?? null,
          administradora: e.detail?.administradora ?? s.conta?.administradora ?? null,
        });
        gravarConta(conta);
        // O `me` em cache já mostra a conta expirada (a tela troca na hora) e é relido do servidor.
        queryClient.setQueryData(chaves.me(s.uuid), (antigo) => (antigo ? { ...antigo, conta } : antigo));
        queryClient.invalidateQueries({ queryKey: chaves.me(s.uuid) });
        return { ...s, conta };
      });
      setTimeout(() => toast.dismiss(), 50);
    };
    window.addEventListener(AUTH_CONTA_INATIVA_EVENT, onContaInativa);
    return () => window.removeEventListener(AUTH_CONTA_INATIVA_EVENT, onContaInativa);
  }, []);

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
  // Sem usuário na sessão (sessão de antes da 012, até o 401): o menos permissivo.
  const perfil = session.isAuthenticated ? (session.usuario?.perfil ?? 'analista') : null;

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated: session.isAuthenticated,
        loading,
        login,
        confirmarMfa,
        entrarComSessao,
        logout,
        role,
        uuid: session.uuid,
        idioma: session.idioma,
        setIdiomaDaEmpresa,
        usuario: session.usuario,
        perfil,
        isAdmin: perfil === 'admin',
        atualizarUsuario,
        trocarToken,
        conta: session.conta,
        atualizarConta,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  return useContext(AuthContext);
}
