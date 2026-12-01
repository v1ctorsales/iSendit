// src/contexts/AuthContext.jsx
import { createContext, useCallback, useContext, useState } from 'react';
import { useNavigate } from 'react-router-dom';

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
            const response = await fetch('/api/handleAccount', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'login', username, password }),
            });

            const data = await response.json();
            if (data.success) {
                setSession({
                    isAuthenticated: true,
                    token: data.token,
                    uuid: data.uuid,
                    destinataria: data.destinataria === true || data.destinataria === 'true',
                    empresaPai: data.empresaPai_uuid ?? null,
                });

                localStorage.setItem('authToken', data.token);
                localStorage.setItem('uuid', data.uuid);
                localStorage.setItem('destinataria', data.destinataria);
                localStorage.setItem('empresaPai_uuid', data.empresaPai_uuid);

                return { success: true, uuid: data.uuid, destinataria: data.destinataria, empresaPai: data.empresaPai_uuid };
            }
            return { success: false, message: data.message };
        } catch (error) {
            console.error('Erro ao fazer login:', error);
            return { success: false, message: 'Erro ao fazer login' };
        }
    };

    const logout = useCallback(() => {
        clearStoredSession();
        setSession(EMPTY_SESSION);
        navigate('/login', { replace: true });
    }, [navigate]);

    // Compatibilidade com quem ainda usa os setters antigos.
    const setIsAuthenticated = (value) => setSession((s) => ({ ...s, isAuthenticated: Boolean(value) }));
    const setUuid = (value) => setSession((s) => ({ ...s, uuid: value }));

    const role = session.isAuthenticated ? (session.destinataria ? 'pai' : 'filha') : null;

    return (
        <AuthContext.Provider
            value={{
                isAuthenticated: session.isAuthenticated,
                setIsAuthenticated,
                loading,
                login,
                logout,
                role,
                destinataria: session.destinataria,
                uuid: session.uuid,
                setUuid,
                empresaPai: session.empresaPai,
                token: session.token,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
};

export function useAuth() {
    return useContext(AuthContext);
}
