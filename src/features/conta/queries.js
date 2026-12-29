import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { normalizarConta } from '@/lib/conta';
import { chaves } from '@/lib/query-keys';

const CINCO_MINUTOS = 5 * 60_000;

/**
 * account/me normalizado: { propria: { nome, email }, usuario, filhas: [], pai: { nome, email } | null, idioma,
 * emailMensagens, emailTarefas, localidades }.
 * - `usuario` (012): a pessoa logada, { id, nome, email, perfil, dono, mfa } (null num servidor de antes da 012).
 *   `mfa` (022): verificação em duas etapas, { ativa, ativadaEm, codigosRestantes } (null num servidor de antes dela).
 * - `filhas` (Pai): [{ uuid, nome, email, status, localidades: número de localidades, usuarios: número de usuários }].
 * - `idioma`, `emailMensagens`, `emailTarefas`: preferências da PESSOA (desde a 012).
 * - `localidades` (Filha): nomes das localidades dela; [] para a Pai.
 * - `idioma`: 'pt-BR' | 'en' | null (automático); `undefined` se o servidor ainda não manda o campo.
 * - `ia` (025), Pedir com IA: { disponivel, provedor } valem para a Administradora (dá para ligar, e o nome a mostrar) e
 *   { ativa } para o cliente (pode usar).
 * - `conta` (013): o estado da conta da Administradora (`normalizarConta`); null num servidor de antes da 013.
 */
export { normalizarConta };

function normalizar(data) {
  return {
    propria: { nome: data?.nome, email: data?.email },
    usuario: data?.usuario
      ? {
          id: data.usuario.id,
          nome: data.usuario.nome || null,
          email: data.usuario.email,
          perfil: data.usuario.perfil,
          dono: data.usuario.dono === true,
          mfa: data.usuario.mfa
            ? {
                ativa: data.usuario.mfa.ativa === true,
                ativadaEm: data.usuario.mfa.ativadaEm ?? null,
                codigosRestantes: Number(data.usuario.mfa.codigosRestantes) || 0,
              }
            : null,
        }
      : null,
    filhas: Array.isArray(data?.filhas)
      ? data.filhas.map((f) => ({
          ...f,
          localidades: Number(f?.localidades) || 0,
          usuarios: Number(f?.usuarios) || 0,
        }))
      : [],
    pai: data?.pai || null,
    idioma: data && 'idioma' in data ? (data.idioma ?? null) : undefined,
    // Avisos por e-mail de mensagens nos chamados (padrão ligado).
    emailMensagens: (data?.usuario?.emailMensagens ?? data?.emailMensagens) !== false,
    // Avisos de chamado novo (só faz sentido na Administradora).
    emailTarefas: data?.usuario?.emailTarefas !== false,
    localidades: Array.isArray(data?.localidades) ? data.localidades : [],
    conta: normalizarConta(data?.conta),
    // Campo ausente (servidor de antes da 025) = desligado.
    ia: {
      disponivel: data?.ia?.disponivel === true,
      provedor: data?.ia?.provedor || null,
      ativa: data?.ia?.ativa === true,
    },
  };
}

/**
 * Dados da empresa logada (account/me). Também é a verificação da sessão: o AppShell chama este hook, o
 * app abre na hora com a sessão do localStorage e, se o token não vale mais, o 401 dispara `auth:expired`
 * (src/lib/api.js) e o AuthContext faz logout.
 */
export function useMe() {
  const { uuid } = useAuth();
  return useQuery({
    queryKey: chaves.me(uuid),
    queryFn: ({ signal }) => api('account', 'me', {}, { fallback: 'app.erros.buscarEmpresa', signal }).then(normalizar),
    enabled: Boolean(uuid),
    staleTime: CINCO_MINUTOS,
  });
}

/**
 * Atividade recente da própria pessoa (account/atividadeSeguranca, 022): até 10, da mais nova para a mais velha,
 * [{ id, tipo, navegador, pais, em }].
 */
export function useAtividadeSeguranca() {
  const { uuid } = useAuth();
  return useQuery({
    queryKey: chaves.atividade(uuid),
    queryFn: ({ signal }) =>
      api('account', 'atividadeSeguranca', {}, { fallback: 'app.erros.buscarAtividade', signal }).then((data) =>
        Array.isArray(data) ? data : []
      ),
    enabled: Boolean(uuid),
  });
}

/**
 * Texto da Filha quando nenhuma localidade é dela, com o nome da Pai (do `me`, já em cache
 * pelo AppShell). Sem o nome ainda, a versão genérica.
 */
export function useSemLocalidadesTexto() {
  const { t } = useI18n();
  const { data } = useMe();
  const nome = data?.pai?.nome;
  return nome ? t('formularios.semLocalidades', { pai: nome }) : t('formularios.semLocalidadesSemNome');
}
