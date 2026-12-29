/**
 * A conversa do Pedir com IA (025) no front, em funções puras (testadas em conversa-estado.test.js): o estado, os blocos de
 * cada resposta e o próximo passo. Não cita nenhum tipo de pedido: `T` é o tipo no registro (./tipos). Os textos são sempre
 * do dicionário, montados a partir das `mudancas` do servidor. O único texto livre da IA é `pergunta`, mostrado como texto puro.
 */
import { INITIAL as OBJETO_VAZIO, nomeSugerido } from '@/features/objetos/objeto-estado';
import { splitAlias } from '@/lib/interfaces';
import { chaveDoTermo, preenche } from '@/lib/preencher-ia';
import { novaLinha } from '@/lib/servico';

export const MAX_MENSAGEM = 1000;
/** Id do campo de mensagem. */
export const ID_MENSAGEM = 'ia-mensagem';
/** Interfaces em botões, como as opções do servidor: acima disso, a pessoa escolhe no campo. */
const MAX_INTERFACES = 8;

/** Uma pergunta é o termo num campo: é o que liga os botões à escolha feita. */
export const chaveDaPergunta = ({ campo, termo }) => `${campo}|${chaveDoTermo(termo)}`;

/* ------------------------------------------------------------------ */
/* Resposta do servidor → mensagem                                     */
/* ------------------------------------------------------------------ */

/** Resposta que não mexe em formulário nenhum (dúvida, outro assunto, tipo indefinido ou só sugerido). */
export const respostaSemPedido = (recebida, extra) => ({
  ...recebida,
  ativo: null,
  mudancas: [],
  removidos: [],
  tirados: [],
  mantidos: [],
  naoUsados: [],
  aviso: null,
  ...extra,
});

/**
 * A resposta de `conversarIa` pronta para o formulário do tipo `T` e para a conversa: `{ ...resposta, ativo, abriu, mudancas,
 * tirados, mantidos, acao }`.
 * - As interfaces chegam sem o alias; o formulário guarda o nome como em `interfaces.list` ("port1 (alias: WAN)").
 * - O que não foi dito (`termo: ''`) sai: o próximo passo cuida disso, a partir do formulário. Fica só o campo que `decide` o
 *   pedido, enquanto ninguém decidiu.
 * - mantidos: os campos que a pessoa preencheu à mão e a mensagem tentou mudar: a mudança não vale. O comentário já escrito
 *   também fica, sem aviso.
 * - abriu: o formulário deste tipo entrou na tela com esta resposta.
 * - acao: a da regra depois das mudanças ("libera" ou "bloqueia"). tirados: `[{ campo, nomes }]` que saem com os termos.
 */
export function prepararResposta(T, form, recebida, interfaces, abriu = false) {
  const daTela = (nome) => interfaces.find((i) => splitAlias(i.nome).nome === nome)?.nome ?? nome;
  const comAlias = (m) => ({
    ...m,
    ...(m.nomes ? { nomes: m.nomes.map(daTela) } : {}),
    ...(m.opcoes ? { opcoes: m.opcoes.map((o) => ({ ...o, nome: daTela(o.nome) })) } : {}),
  });
  const lidas = recebida.mudancas
    .filter((m) => m.termo || preenche(m) || (m.campo === T.decide && !form.tipoDecidido))
    .map((m) => (T.comAlias.includes(m.campo) ? comAlias(m) : m));
  const mudancas = lidas.filter((m) => T.mudancaVale(form, m));
  const mantidos = [...new Set(lidas.filter((m) => m.campo !== 'desc' && !T.mudancaVale(form, m)).map((m) => m.campo))];
  const saiu = ({ campo, termo }) =>
    recebida.removidos.some((r) => chaveDaPergunta(r) === `${campo}|${chaveDoTermo(termo)}`);
  const tirados = Object.entries(form.ia.termos).flatMap(([campo, termos]) => {
    const ficam = termos.filter((x) => x.daPessoa || !saiu({ campo, termo: x.termo })).map((x) => x.nome);
    const novas = mudancas.filter((m) => m.campo === campo && preenche(m));
    // Um valor novo no lugar do antigo já aparece como preenchido.
    if (novas.some((m) => !m.nomes)) return [];
    const voltam = novas.flatMap((m) => m.nomes);
    const nomes = termos.map((x) => x.nome).filter((nome) => !ficam.includes(nome) && !voltam.includes(nome));
    return nomes.length ? [{ campo, nomes: [...new Set(nomes)] }] : [];
  });
  const acao = mudancas.find((m) => m.campo === 'action')?.valor ?? form.action;
  return { ...recebida, ativo: T.id, abriu, mudancas, mantidos, acao, tirados };
}

/* ------------------------------------------------------------------ */
/* Estado                                                              */
/* ------------------------------------------------------------------ */

/**
 * - mensagens: `{ id, de: 'eu', texto }` ou, `de: 'isendit'`, uma destas: `{ resposta, escolhas, lembrados, tirouSegredo }`,
 *   `{ confirmacao: true, escolhas }`, `{ erro: { code, texto, ate } }`, `{ criado: { id, numero, varios } }` e
 *   `{ existe: nome }`.
 * - conversaId: vai no pedido (selo). encerrada: ela não aceita mais mensagem; a próxima começa outra.
 * - semCota: a cota do dia acabou; o envio só volta ao recarregar a página.
 * - semSaida: a IA não respondeu: sem formulário aberto, a tela oferece abrir um direto. naoEntendeu: quantas seguidas.
 * - naoUsados: `[{ termo, para }]`: o que foi citado e ficou fora do pedido do tipo `para`, até a pessoa dispensar.
 * - lembrouBloqueio: o lembrete do chamado bloqueado já apareceu nesta conversa.
 */
export const CONVERSA_INICIAL = Object.freeze({
  mensagens: [],
  conversaId: null,
  encerrada: false,
  semCota: false,
  semSaida: false,
  naoEntendeu: 0,
  naoUsados: [],
  lembrouBloqueio: false,
});

const SEM_IA = ['ia_cota', 'ia_limite', 'ia_indisponivel', 'ia_desativada'];
export const iaFora = (code) => SEM_IA.includes(code);

const mudarMensagem = (estado, id, mudar) => ({
  ...estado,
  mensagens: estado.mensagens.map((m) => (m.id === id ? { ...m, ...mudar(m) } : m)),
});

const mesmoTermo = (a, b) => chaveDoTermo(a) === chaveDoTermo(b);
const pedeObjeto = (m) => m.situacao === 'nao_encontrado' && Boolean(m.novoObjeto);

/** Os termos citados e não usados: os de antes, menos os que voltaram nesta resposta, e os novos. */
function juntarNaoUsados(antes, { ativo, naoUsados = [], mudancas = [] }) {
  if (!ativo) return antes;
  const novos = naoUsados.map(({ termo }) => ({ termo, para: ativo }));
  const refeito = (x) => [...novos, ...mudancas].some((y) => y.termo && mesmoTermo(x.termo, y.termo));
  return [...antes.filter((x) => x.para !== ativo || !refeito(x)), ...novos];
}

export function conversaReducer(estado, evento) {
  const nova = (mensagem) => ({ id: `${evento.id}-r`, de: 'isendit', escolhas: {}, lembrados: [], ...mensagem });
  switch (evento.type) {
    case 'enviou':
      return {
        ...estado,
        mensagens: [
          ...estado.mensagens.filter((m) => !m.erro),
          ...(evento.texto ? [{ id: evento.id, de: 'eu', texto: evento.texto }] : []),
        ],
      };
    case 'respondeu': {
      const bloqueio = !estado.lembrouBloqueio && evento.resposta.mudancas.some(pedeObjeto);
      const mensagem = nova({ resposta: { ...evento.resposta, bloqueio }, tirouSegredo: evento.tirouSegredo });
      return {
        ...estado,
        conversaId: evento.resposta.conversaId,
        encerrada: false,
        semSaida: false,
        naoEntendeu: 0,
        naoUsados: juntarNaoUsados(estado.naoUsados, evento.resposta),
        lembrouBloqueio: estado.lembrouBloqueio || bloqueio,
        mensagens: [...estado.mensagens, mensagem],
      };
    }
    case 'confirmou':
      return { ...estado, mensagens: [...estado.mensagens, nova({ confirmacao: true })] };
    case 'falhou': {
      const { code } = evento.erro;
      const naoEntendeu = code === 'ia_nao_entendeu' ? estado.naoEntendeu + 1 : 0;
      // A mensagem volta para o campo, então a bolha dela sai.
      return {
        ...estado,
        encerrada: estado.encerrada || ['conversa_longa', 'nao_encontrada'].includes(code),
        semCota: estado.semCota || code === 'ia_cota',
        semSaida: iaFora(code) || naoEntendeu > 1,
        naoEntendeu,
        mensagens: [
          ...estado.mensagens.filter((m) => m.id !== evento.id && !m.erro),
          { id: `${evento.id}-e`, de: 'isendit', erro: evento.erro },
        ],
      };
    }
    case 'escolheu':
      return mudarMensagem(estado, evento.id, (m) => ({ escolhas: { ...m.escolhas, [evento.chave]: evento.escolha } }));
    case 'lembrou':
      return mudarMensagem(estado, evento.id, (m) => ({ lembrados: [...m.lembrados, evento.chave] }));
    case 'dispensou':
      return { ...estado, naoUsados: estado.naoUsados.filter((x) => !evento.termos.includes(x.termo)) };
    case 'encerrou':
      return { ...estado, encerrada: true };
    case 'recomecar':
      // `primeira`: a mensagem que abre a conversa nova (a tarefa criada, ou o objeto que já existe).
      return {
        ...CONVERSA_INICIAL,
        semCota: estado.semCota,
        semSaida: estado.semCota,
        mensagens: evento.primeira ? [nova(evento.primeira)] : [],
      };
    default:
      return estado;
  }
}

/** Há conversa a perder? A mensagem que abre uma conversa nova não conta. */
export const temConversa = ({ mensagens }) => mensagens.some((m) => !m.criado && !m.existe);

/** Todo texto que está num campo do formulário (`desc` e `obs` não contam: citar no comentário não é usar). */
function textosDe(valor) {
  if (valor && typeof valor === 'object') return Object.values(valor).flatMap(textosDe);
  return typeof valor === 'string' ? [chaveDoTermo(valor), chaveDoTermo(splitAlias(valor).nome)] : [];
}

/**
 * Os `naoUsados` que ainda faltam no formulário do tipo: somem quando o termo entra num campo, pelo nome, pelo endereço ou
 * pela porta do objeto escolhido (`info` do inventário), ou quando a pessoa dispensa. Só avisa: nunca impede o envio.
 */
export function naoUsadosDe(naoUsados, tipo, form, objetos) {
  const { ia: _ia, desc: _desc, obs: _obs, ...campos } = form;
  const textos = new Set(textosDe(campos));
  const infos = objetos.filter((o) => textos.has(chaveDoTermo(o.nome))).map((o) => chaveDoTermo(o.info));
  const pedaco = (termo) => (info) => info.split(/[\s"·,/]+/).includes(termo);
  return naoUsados
    .filter(({ termo, para }) => {
      const chave = chaveDoTermo(termo);
      const semMascara = chave.split('/')[0];
      return para === tipo && !textos.has(chave) && !textos.has(semMascara) && !infos.some(pedaco(semMascara));
    })
    .map((x) => x.termo);
}

/** A pergunta de uma mensagem antiga já não vale: o termo saiu ou foi respondido de novo depois. */
export function perguntaSuperada(mensagens, id, pergunta) {
  const indice = mensagens.findIndex((m) => m.id === id);
  const { ativo } = mensagens[indice].resposta;
  return mensagens
    .slice(indice + 1)
    .some(
      ({ resposta: r }) =>
        r?.ativo === ativo &&
        [...r.removidos, ...r.mudancas].some((x) => chaveDaPergunta(x) === chaveDaPergunta(pergunta))
    );
}

/* ------------------------------------------------------------------ */
/* Textos                                                              */
/* ------------------------------------------------------------------ */

const doTipo = (T, chave) => `ia.tipos.${T.id}.${chave}`;
const rotuloDe = (t, T, campo) => t(doTipo(T, `campos.${campo}`));
const noCampoDe = (t, T, campo) =>
  T.comNoCampo.includes(campo) ? t(doTipo(T, `noCampo.${campo}`)) : t('ia.emCampo', { campo: rotuloDe(t, T, campo) });

function textoDoPreenchido(t, T, { campo, termo, via, nomes, valor }) {
  const rotulo = rotuloDe(t, T, campo);
  if (nomes)
    return t(`ia.como.${via}`, { campo: rotulo, nome: nomes.map((n) => T.valor(t, campo, n)).join(', '), termo });
  const exibido = T.valor(t, campo, valor);
  if (exibido === null) return null;
  if (via === 'sem_mascara') return t('ia.valor.semMascara', { valor: exibido });
  const caso = !via ? 'geral' : via === 'porta_externa' ? 'portaExterna' : 'deTermo';
  return t(`ia.valor.${caso}`, { campo: rotulo, valor: exibido, termo });
}

/** `escolher` e `nao_suportado` com opções: a pergunta e os botões. */
function blocoDeOpcoes(t, T, m, onde) {
  const vars = { termo: m.termo, noCampo: noCampoDe(t, T, m.campo), onde };
  const n = m.opcoes.length;
  const recusado = m.situacao === 'nao_suportado';
  const textoDaPergunta = () => {
    if (recusado) return t('ia.naoSuportado.opcoes', vars);
    // "internet": a única opção é `all`, que libera tudo.
    if (m.conferirInterface) {
      return t(n ? 'ia.escolher.internet' : 'ia.escolher.internetSemAll', { ...vars, nome: m.opcoes[0]?.nome });
    }
    return t('ia.escolher.pergunta', { ...vars, n: m.total });
  };
  const rotulo = (o) => {
    if (T.rotuloDaOpcao) return T.rotuloDaOpcao(t, m, o);
    return T.valor(t, m.campo, o.valor ?? o.nome);
  };
  return {
    tipo: 'escolher',
    chave: chaveDaPergunta(m),
    campo: m.campo,
    termo: m.termo,
    texto: textoDaPergunta(),
    alerta: recusado,
    semNenhuma: recusado || m.campo === T.decide,
    opcoes: m.opcoes.map((o) => ({ ...o, rotulo: rotulo(o) })),
    mais: m.total > n ? t('ia.escolher.mais', { ...vars, exibidos: n, total: m.total }) : null,
    novoObjeto: m.novoObjeto ?? null,
    ...T.blocoDaMudanca?.(t, m, vars),
  };
}

const daSituacao = (mudancas, ...situacoes) => mudancas.filter((m) => situacoes.includes(m.situacao));

/**
 * Os blocos de uma resposta, na ordem da tela: `texto`, `entendi`, `preenchido`, `tirado`, `alerta` (âmbar), `naoUsados`,
 * `escolher`, `naoEncontrado`, `jaExiste`, `pergunta`, `tipos` (um botão por tipo) e `trocar` (outro tipo no meio do
 * pedido). O próximo passo não entra aqui: ele muda com o formulário (`proximoPasso`). `onde`: "ao lado" ou "na aba Regra".
 */
export function blocosDaResposta(t, T, resposta, onde) {
  const texto = (chave, vars) => ({ tipo: 'texto', texto: t(chave, vars) });
  const pergunta = resposta.pergunta ? [{ tipo: 'pergunta', texto: resposta.pergunta }] : [];
  if (resposta.sugerido) {
    const um = t(`ia.tipos.${resposta.sugerido}.um`);
    return [{ tipo: 'trocar', chave: 'trocar', para: resposta.sugerido, texto: t('ia.trocar.pergunta', { um }) }];
  }
  if (!T) {
    if (resposta.tipoDetectado === 'duvida') return [texto('ia.duvida'), ...pergunta];
    if (resposta.tipoDetectado === 'fora') {
      const assuntos = ['vpn_outro_tipo', 'nat', 'alterar_ou_excluir'];
      const assunto = assuntos.includes(resposta.assuntoFora) ? resposta.assuntoFora : 'outro';
      return [texto(`ia.fora.${assunto}`), ...pergunta];
    }
    return [...(pergunta.length ? pergunta : [texto('ia.qualDestes')]), { tipo: 'tipos' }];
  }

  const { mudancas, tirados, mantidos, acao, abriu } = resposta;
  const alerta = (oTexto) => ({ tipo: 'alerta', texto: oTexto });
  const preenchidas = mudancas.filter(preenche);
  const qualquer = (m) => m.via === 'qualquer';
  const entrada = [];
  if (abriu) entrada.push({ tipo: 'entendi', texto: t(doTipo(T, 'entendi')) });
  if (resposta.aviso) entrada.push(alerta(T.aviso(t, resposta)));
  if (abriu && T.aoAbrir) entrada.push({ tipo: 'texto', texto: T.aoAbrir(t) });

  const blocos = [
    ...preenchidas
      .filter((m) => !qualquer(m))
      .map((m) => ({ tipo: 'preenchido', texto: textoDoPreenchido(t, T, m) }))
      .filter((b) => b.texto),
    ...tirados
      .map(({ campo, nomes }) => [campo, nomes.map((n) => T.valor(t, campo, n)).filter(Boolean)])
      .filter(([, nomes]) => nomes.length)
      .map(([campo, nomes]) => ({
        tipo: 'tirado',
        texto: t('ia.tirado', { campo: rotuloDe(t, T, campo), nomes: nomes.join(', ') }),
      })),
    ...preenchidas.filter(qualquer).map((m) => alerta(textoDoQualquer(t, T, m.campo, m.nomes[0], acao))),
    ...daSituacao(mudancas, 'valor_invalido').map((m) =>
      alerta(
        t('ia.invalido.texto', {
          termo: m.termo,
          campo: rotuloDe(t, T, m.campo),
          esperado: t(`ia.invalido.${T.motivo?.(m) ?? m.motivo}`),
        })
      )
    ),
    ...daSituacao(mudancas, 'nao_suportado')
      .filter((m) => !m.opcoes.length)
      .map((m) => {
        const vars = { termo: m.termo, noCampo: noCampoDe(t, T, m.campo) };
        return alerta(T.blocoDaMudanca?.(t, m, vars)?.texto ?? t('ia.naoSuportado.semOpcoes', vars));
      }),
    ...preenchidas
      .filter((m) => m.jaExiste)
      .map((m) => ({
        tipo: 'jaExiste',
        chave: `existe|${m.campo}`,
        campo: m.campo,
        nome: m.jaExiste,
        texto: t('ia.jaExiste.texto', { nome: m.jaExiste }),
      })),
    ...daSituacao(mudancas, 'escolher', 'nao_suportado')
      .filter((m) => m.situacao === 'escolher' || m.opcoes.length)
      .map((m) => blocoDeOpcoes(t, T, m, onde)),
    ...daSituacao(mudancas, 'nao_encontrado').map((m) => ({
      tipo: 'naoEncontrado',
      chave: chaveDaPergunta(m),
      campo: m.campo,
      termo: m.termo,
      texto: t('ia.naoEncontrado', { termo: m.termo }),
      novoObjeto: m.novoObjeto ?? null,
      ...T.blocoDaMudanca?.(t, m, {}),
    })),
    ...(resposta.bloqueio && T.chips.length ? [texto('ia.bloqueio')] : []),
    ...pergunta,
  ];
  if (mantidos.length) {
    blocos.push(texto('ia.mantive', { campos: mantidos.map((c) => rotuloDe(t, T, c)).join(', ') }));
  }
  if (resposta.naoUsados?.length) blocos.push({ tipo: 'naoUsados', termos: resposta.naoUsados.map((n) => n.termo) });
  if (resposta.variasRegras) blocos.push(texto(doTipo(T, 'varios')));
  if (!blocos.length && !entrada.length) blocos.push(texto(doTipo(T, 'semMudanca')));
  return [...entrada, ...blocos];
}

/** "Origem: all. Isso libera para qualquer endereço. Confira." */
export function textoDoQualquer(t, T, campo, nome, acao) {
  const tipo = T.apelido(campo) ?? 'endereco';
  const vars = { campo: rotuloDe(t, T, campo), nome };
  return t(`ia.qualquer.${acao === 'deny' ? 'bloqueia' : 'libera'}.${tipo}`, vars);
}

export const liberaTudo = (nome) => ['all', 'any'].includes(String(nome).toLowerCase());

/**
 * O próximo passo, uma coisa de cada vez, das `faltas` do formulário (na ordem da tela):
 * - `{ tipo: 'interface', campo, id, texto, opcoes }` (`opcoes` vazia: são muitas, a escolha é no campo);
 * - `{ tipo: 'campo', id, texto }`;
 * - `{ tipo: 'pronta' }`; ou null, quando o que falta depende de uma pergunta ainda aberta.
 * `abertas`: as perguntas abertas da última resposta (`perguntasAbertas`): o campo delas já está sendo tratado.
 * `esperando`: ainda há uma escolha aberta em qualquer mensagem; o pedido não está pronto.
 */
export function proximoPasso(T, faltas, abertas, esperando = false) {
  // Sem saber o tipo do objeto, o resto não importa.
  if (abertas.some((b) => b.campo === T.decide)) return null;
  const tratados = new Set(abertas.map((b) => T.idDoCampo(b.campo)));
  // O nome é sugerido quando os dados estiverem prontos: não se pede antes.
  if (tratados.size && T.nome) tratados.add(T.nome.id);
  const falta = faltas.find(({ id }) => !tratados.has(id));
  if (!falta) return faltas.length || esperando ? null : { tipo: 'pronta' };
  const { opcoes, ...resto } = falta;
  if (!opcoes) return { tipo: 'campo', ...resto };
  return { tipo: 'interface', ...resto, opcoes: opcoes.length > MAX_INTERFACES ? [] : opcoes };
}

/** Os blocos que ainda esperam a pessoa. Interface não encontrada não espera: o próximo passo traz os botões. */
export const perguntasAbertas = (T, blocos, escolhas) =>
  blocos.filter(
    (b) =>
      (['escolher', 'jaExiste'].includes(b.tipo) || (b.tipo === 'naoEncontrado' && !T.interfaces.includes(b.campo))) &&
      !escolhas[b.chave]
  );

/**
 * Clicar numa opção → as mudanças do formulário. `escolha: true`: vale mesmo sobre o que a pessoa já tinha posto.
 * `opcao`: `{ nome, valor? }`; com `valor`, é ele que entra (IP, porta, proposta).
 */
export function mudancasDaEscolha(T, bloco, opcao) {
  const { campo, termo } = bloco;
  const proprias = T.mudancasDaOpcao?.(bloco, opcao);
  const mudancas = proprias ?? [
    opcao.valor === undefined
      ? { campo, termo, situacao: 'preenchido', nomes: [opcao.nome] }
      : { campo, termo, situacao: 'valor', valor: opcao.valor },
  ];
  return mudancas.map((m) => ({ ...m, escolha: true }));
}

/* ------------------------------------------------------------------ */
/* "Pode criar", apelidos e objeto novo                                */
/* ------------------------------------------------------------------ */

const CONFIRMACOES = new Set(
  [
    'sim|s|ok|okay|pode|isso|isso mesmo|certo|confirmo|confirmar|confirmado|beleza|blz|fechado|manda|manda ver|perfeito',
    'yes|y|yep|sure|go ahead|confirm|confirmed|looks good|do it|perfect',
  ]
    .join('|')
    .split('|')
);
const CRIAR =
  /^(?:(?:sim|ok|okay|isso|certo|beleza|blz|yes|sure) )?(?:(?:pode|podes|vamos|please|can you|you can|go ahead and) )?(?:criar|cria|crie|enviar|envia|envie|mandar|manda|mande|create|send|submit)(?: (?:a|o|the|it|essa|esta|this))?(?: (?:regra|tarefa|chamado|pedido|rule|policy|task|ticket|request))?(?: (?:por favor|pfv|please))?$/;

/**
 * "sim" ou "pode criar": quem cria é o botão, então a mensagem nem vai para a IA. Um "sim" logo depois de uma pergunta da
 * IA (`perguntou`) é a resposta dela, e vai.
 */
export function ehConfirmacao(texto, perguntou) {
  const dito = chaveDoTermo(texto)
    .replace(/[.,!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return CRIAR.test(dito) || (!perguntou && CONFIRMACOES.has(dito));
}

/**
 * O apelido a oferecer depois de uma escolha: `{ tipo, termo, alvo }`, ou null. Só palavras da pessoa: IP, MAC, domínio,
 * e-mail e porta já são o próprio valor (`novoObjeto` com valores = o termo era um deles). O servidor confere de novo.
 */
export function apelidoParaLembrar(T, form, { campo, termo, novoObjeto }, nome) {
  const tipo = T.apelido(campo, form);
  const soValor =
    /^[\d\s./:-]+$/.test(termo) ||
    /[*@]/.test(termo) ||
    /^\S+\.\S+$/.test(termo) ||
    /^([\da-f]{2}[:-]){5}/i.test(termo);
  if (!tipo || temValor(novoObjeto) || soValor || chaveDoTermo(termo).replace(/[\s_-]/g, '').length < 2) return null;
  return { tipo, termo, alvo: T.comAlias.includes(campo) ? splitAlias(nome).nome : nome };
}

/** O servidor leu um valor do termo (IP, domínio, MAC ou porta), e não só um nome que não existe. */
const temValor = (novoObjeto) => Boolean(novoObjeto && Object.keys(novoObjeto).length > 1);

/** `novoObjeto` do servidor → o tipo e os campos do painel Novo objeto. Sem valor lido, o termo é o nome. */
export function valoresDoObjeto(novoObjeto, termo = '') {
  const { tipo, ip, masc, fqdn, macs, linhas } = novoObjeto;
  if (!temValor(novoObjeto)) return { tipo, nome: termo };
  const lidos = {
    ip: () => ({ ip, masc }),
    fqdn: () => ({ fqdn }),
    mac: () => ({ macs: [macs].flat() }),
    servico: () => ({
      linhasServico: linhas.map((l, i) => ({
        ...novaLinha(i + 1, l.protocolo || undefined),
        portas: l.portas,
        portaOrigem: l.portaOrigem,
      })),
    }),
  };
  const valores = lidos[tipo]();
  return { tipo, nome: nomeSugerido({ ...OBJETO_VAZIO, tipo, ...valores }), valores };
}

/** A pessoa disse a porta sem o protocolo: o formulário abre em TCP e ela confere. */
export const semProtocolo = (novoObjeto) => Boolean(novoObjeto?.linhas?.some((l) => !l.protocolo));
