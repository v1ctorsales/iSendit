/**
 * Cliente da API. Todos os endpoints são `POST /api/<endpoint>` com `{ type, ...payload }`.
 * Chamadas autenticadas levam `Authorization: Bearer <token da sessão>`; o tenant (empresa)
 * vem do token no servidor, então o front nunca manda uuid/empresa.
 *
 * Toda chamada leva `X-Idioma` com o idioma ativo (pt-BR | en): o servidor responde as mensagens nele.
 *
 * Em 401 de uma chamada autenticada dispara `auth:expired` (o AuthContext faz logout e avisa). Em 403 `perfil` (ação só
 * de Admin, migration 012) dispara `auth:perfil` com a mensagem: o AuthContext mostra o toast e NÃO desloga. Em 403
 * `conta_inativa` (conta da Administradora expirada, 013) dispara `auth:conta-inativa` com `{ motivo, administradora }`:
 * o AuthContext marca a sessão e o AppShell troca a tela (sem toast).
 * Erros lançam Error com `message` (da API, ou o texto da chave `fallback` no idioma ativo) e `status` HTTP.
 */
import { idiomaAtivo, traduzirAgora } from '@/i18n/nucleo';

export const AUTH_EXPIRED_EVENT = 'auth:expired';
export const AUTH_PERFIL_EVENT = 'auth:perfil';
export const AUTH_CONTA_INATIVA_EVENT = 'auth:conta-inativa';

function tokenDaSessao() {
  try {
    return localStorage.getItem('authToken');
  } catch {
    return null;
  }
}

/** `fallback`: chave do dicionário (ex.: 'app.erros.buscarTarefas'), usada quando a API não manda mensagem. */
export async function api(
  endpoint,
  type,
  payload = {},
  { fallback = 'comum.erros.generico', auth = true, signal } = {}
) {
  const headers = { 'Content-Type': 'application/json', 'X-Idioma': idiomaAtivo() };
  const token = auth ? tokenDaSessao() : null;
  if (auth && !token) {
    // Sessão já encerrada (logout ou sessão expirada): uma consulta que ainda estava montada não vai ao
    // servidor só para ouvir 401. Também não dispara `auth:expired` de novo.
    const error = new Error(traduzirAgora('comum.erros.sessaoTerminou'));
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
    const error = new Error(traduzirAgora('comum.erros.conexao'));
    error.status = 0;
    throw error;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && auth) window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
    if (response.status === 403 && data?.code === 'perfil') {
      window.dispatchEvent(new CustomEvent(AUTH_PERFIL_EVENT, { detail: { message: data?.message } }));
    }
    if (response.status === 403 && data?.code === 'conta_inativa') {
      window.dispatchEvent(
        new CustomEvent(AUTH_CONTA_INATIVA_EVENT, {
          detail: { motivo: data?.motivo ?? null, administradora: data?.administradora ?? null },
        })
      );
    }
    const error = new Error(data?.message || traduzirAgora(fallback));
    error.status = response.status;
    error.code = data?.code;
    // 429 aguarde_reenvio: quantos segundos faltam para poder reenviar o convite.
    if (typeof data?.segundos === 'number') error.segundos = data.segundos;
    // Campos recusados pelo servidor (`[{ campo, nomes }]`): o formulário de VPN leva a mensagem ao campo certo (T2).
    if (Array.isArray(data?.campos)) error.campos = data.campos;
    throw error;
  }
  return data;
}
