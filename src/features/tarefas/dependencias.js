/**
 * T1 fase 2: frases de dependência entre chamados, sem React (testadas em dependencias.test.js).
 *
 * O texto vem do dicionário com `{chamado}` e `{objeto}` (e `{alvo}` no aviso de bloqueio); aqui ele vira uma lista de
 * partes para o componente desenhar: `{ texto }`, `{ link: id, texto: '#12' }` (o chamado referido, link para
 * `/tarefas?chamado=<id>`) e `{ negrito }` (o nome do objeto). `textoDasPartes` junta tudo em texto puro (aria e testes).
 */

/** Tipos de chamado de grupo (o aviso diz "este grupo" em vez de "esta regra"). */
const GRUPOS = new Set(['addressGroup', 'grupoServico']);

/** Link do chamado na lista de tarefas (o painel abre pela URL). */
export const linkDoChamado = (id) => `/tarefas?chamado=${encodeURIComponent(id)}`;

/** Dependências cujo chamado ainda não foi concluído (aberto, em andamento, aguardando ou cancelado). */
export const dependenciasPendentes = (dependencias) => (dependencias ?? []).filter((d) => d.status !== 'concluido');

/** O chamado está bloqueado? (o servidor também manda `bloqueado`; isto vale para os dados em cache) */
export const estaBloqueado = (task) => Boolean(task?.bloqueado) || dependenciasPendentes(task?.dependencias).length > 0;

/** Troca os marcadores do modelo pelas partes (`{chamado}` = link, `{objeto}` = negrito, o resto = texto). */
function montar(modelo, { chamado, objeto, alvo }) {
  const partes = [];
  for (const pedaco of String(modelo).split(/(\{\w+\})/)) {
    if (!pedaco) continue;
    if (pedaco === '{chamado}') partes.push(chamado);
    else if (pedaco === '{objeto}') partes.push({ negrito: objeto });
    else if (pedaco === '{alvo}' && alvo !== undefined) partes.push({ texto: alvo });
    else partes.push({ texto: pedaco });
  }
  return partes;
}

const parteDoChamado = (dep, t) => ({
  link: dep.id,
  texto: dep.numero ? `#${dep.numero}` : `(${t('tarefas.dependencias.semNumero')})`,
});

/**
 * Uma dependência ainda não concluída, para o aviso do detalhe. Cancelada: "O objeto X foi cancelado (chamado #N)…";
 * senão: "Este chamado depende do chamado #N (criação do objeto X)… antes de aplicar esta regra / este grupo".
 * `tipo` = o tipo do chamado bloqueado (o que mostra o aviso).
 */
export function partesDaDependencia(dep, tipo, t) {
  const chamado = parteDoChamado(dep, t);
  const objeto = dep.nome ?? '';
  if (dep.status === 'cancelado') return montar(t('tarefas.dependencias.cancelada'), { chamado, objeto });
  const alvo = t(GRUPOS.has(tipo) ? 'tarefas.dependencias.alvoGrupo' : 'tarefas.dependencias.alvoRegra');
  return montar(t('tarefas.dependencias.pendente'), { chamado, objeto, alvo });
}

/** Evento `dependencia` da conversa (`cancelada | religada | desbloqueada`) com o chamado referido. */
export function partesDoEvento(evento, t) {
  const dep = evento.dependencia ?? { id: null, numero: null, nome: '' };
  const tipo = ['cancelada', 'religada', 'desbloqueada'].includes(evento.evento) ? evento.evento : 'desbloqueada';
  const chamado = dep.id == null ? { texto: '' } : parteDoChamado(dep, t);
  return montar(t(`tarefas.dependencias.evento.${tipo}`), { chamado, objeto: dep.nome ?? '' });
}

/** As partes em texto puro. */
export const textoDasPartes = (partes) => partes.map((p) => p.texto ?? p.negrito ?? '').join('');
