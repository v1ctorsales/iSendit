/**
 * Cliente da API. Todos os endpoints são `POST /api/<endpoint>` com `{ type, ...payload }`.
 * Chamadas autenticadas levam `Authorization: Bearer <token da sessão>`; o tenant (empresa)
 * vem do token no servidor, então o front nunca manda uuid/empresa.
 *
 * Em 401 de uma chamada autenticada dispara `auth:expired` (o AuthContext faz logout e avisa).
 * Erros lançam Error com `message` (da API ou `fallback`) e `status` HTTP.
 */

export const AUTH_EXPIRED_EVENT = 'auth:expired';

function tokenDaSessao() {
  try {
    return localStorage.getItem('authToken');
  } catch {
    return null;
  }
}

export async function api(endpoint, type, payload = {}, { fallback = 'Houve um erro.', auth = true, signal } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = auth ? tokenDaSessao() : null;
  if (auth && !token) {
    // Sessão já encerrada (logout ou sessão expirada): uma consulta que ainda estava montada não vai ao
    // servidor só para ouvir 401. Também não dispara `auth:expired` de novo.
    const error = new Error('Sua sessão terminou. Entre novamente.');
    error.status = 401;
    error.code = 'sem_token';
    throw error;
  }
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`/api/${endpoint}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...payload, type }),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    const error = new Error('Não foi possível falar com o servidor. Verifique sua conexão.');
    error.status = 0;
    throw error;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && auth) window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
    const error = new Error(data?.message || fallback);
    error.status = response.status;
    error.code = data?.code;
    throw error;
  }
  return data;
}
