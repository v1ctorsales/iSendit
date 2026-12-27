/**
 * T1 fase 2: frases de dependência entre chamados, sem React (testadas em dependencias.test.js).
 *
 * O texto vem do dicionário com `{chamado}` e `{objeto}` (e `{alvo}` no aviso de bloqueio); aqui ele vira uma lista de
 * partes para o componente desenhar: `{ texto }`, `{ link: id, texto: '#12' }` (o chamado referido, link para
 * `/tarefas?chamado=<id>`) e `{ negrito }` (o nome do objeto). `textoDasPartes` junta tudo em texto puro (aria e testes).
 */

/** Como o aviso chama o chamado bloqueado (`tarefas.dependencias.*`); os outros tipos = "esta regra". */
const ALVOS = { addressGroup: 'alvoGrupo', grupoServico: 'alvoGrupo', vpn: 'alvoVpn' };

/** T2: quando o chamado referido é de VPN, a frase diz "VPN" em vez de "objeto" (`tarefas.dependencias.vpn.*`). */
const frase = (dep, chave) => `tarefas.dependencias.${dep?.type === 'vpn' ? 'vpn.' : ''}${chave}`;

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
  if (dep.status === 'cancelado') return montar(t(frase(dep, 'cancelada')), { chamado, objeto });
  const alvo = t(`tarefas.dependencias.${ALVOS[tipo] ?? 'alvoRegra'}`);
  return montar(t(frase(dep, 'pendente')), { chamado, objeto, alvo });
}

/** Eventos `dependencia` que o front sabe desenhar (021: `cancelada_cascata`). */
export const EVENTOS_DE_DEPENDENCIA = ['cancelada', 'cancelada_cascata', 'religada', 'desbloqueada'];

/**
 * Evento `dependencia` da conversa (`cancelada | cancelada_cascata | religada | desbloqueada`) com o chamado referido.
 * `cancelada_cascata` (021): "Cancelado automaticamente porque o chamado #10 (objeto X), do qual este dependia, foi
 * cancelado." (grupo e serviço também são "objeto").
 */
export function partesDoEvento(evento, t) {
  const dep = evento.dependencia ?? { id: null, numero: null, nome: '' };
  const tipo = EVENTOS_DE_DEPENDENCIA.includes(evento.evento) ? evento.evento : 'desbloqueada';
  const chamado = dep.id == null ? { texto: '' } : parteDoChamado(dep, t);
  return montar(t(frase(dep, `evento.${tipo}`)), { chamado, objeto: dep.nome ?? '' });
}

/**
 * 021: aviso do diálogo de cancelar um chamado com dependentes: "O chamado #11 depende deste objeto e também será
 * cancelado." / "Os chamados #11 e #12 dependem…". A lista usa `Intl.ListFormat` no idioma da interface e cada `#N` é
 * link. Vazia = nenhuma parte (o diálogo não mostra o aviso). `tipo` = o do chamado cancelado (T2: "desta VPN").
 */
export function partesDaCascata(cascata, t, locale, tipo) {
  const itens = (cascata ?? []).map((c) => parteDoChamado(c, t));
  if (!itens.length) return [];
  let lista;
  try {
    lista = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).formatToParts(
      itens.map((i) => i.texto)
    );
  } catch {
    lista = new Intl.ListFormat('pt-BR', { style: 'long', type: 'conjunction' }).formatToParts(
      itens.map((i) => i.texto)
    );
  }
  let i = 0;
  const chamados = lista.map((p) => (p.type === 'element' ? itens[i++] : { texto: p.value }));
  const partes = [];
  const modelo = tipo === 'vpn' ? 'tarefas.mudarStatus.cascataVpn' : 'tarefas.mudarStatus.cascata';
  for (const pedaco of String(t(modelo, { n: itens.length })).split(/(\{chamados\})/)) {
    if (!pedaco) continue;
    if (pedaco === '{chamados}') partes.push(...chamados);
    else partes.push({ texto: pedaco });
  }
  return partes;
}

/** As partes em texto puro. */
export const textoDasPartes = (partes) => partes.map((p) => p.texto ?? p.negrito ?? '').join('');
