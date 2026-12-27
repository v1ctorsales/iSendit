/**
 * Pedido de VPN IPsec no front (T2 fase 3), em funções puras: opções, padrões, WANs, o que falta e o payload de `createVpn`.
 * Espelha `server/fortios/vpn.js` e o schema de `server/actions/tasks.js` (o servidor confere de novo; vpn.test.js compara as
 * opções). Não existe campo de chave pré-compartilhada em lugar nenhum daqui.
 */
import { MAX_COMENTARIO_OBJETO, problemaDoComentario } from './comentario';
import { splitAlias } from './interfaces';
import { ipParaNumero } from './nat';
import { isIPv4 } from './net';
import { expandirRedes, ipNaRede, MAX_REDES_POR_LADO, redesSobrepostas } from './redes';

export const MAX_NOME_VPN = 15;
export const NOME_VPN = /^[A-Za-z0-9_-]{1,15}$/;
export const VERSOES_IKE = Object.freeze([2, 1]);
const PROPOSTAS = Object.freeze(['aes256-sha256', 'aes128-sha256', 'aes256gcm']);
export const PROPOSTA_GCM = 'aes256gcm';
export const PROPOSTA_PADRAO = PROPOSTAS[0];
export const GRUPOS_DH = Object.freeze([14, 19, 20, 21]);
export const KEYLIFE = Object.freeze({ min: 120, max: 172800, fase1: 86400, fase2: 43200 });
export const SELETORES = Object.freeze(['todos', 'especificos']);
export const DPDS = Object.freeze(['on-idle', 'on-demand']);
export const SERVICO_PADRAO = 'ALL';

/** Propostas oferecidas na versão IKE: GCM só existe no IKEv2. */
export const propostasDoIke = (ike) => (ike === 1 ? PROPOSTAS.filter((p) => p !== PROPOSTA_GCM) : PROPOSTAS);

/** `aes256-sha256` → `AES256-SHA256`; `aes256gcm` → `AES256-GCM`. */
export const rotuloDaProposta = (p) => (p === PROPOSTA_GCM ? 'AES256-GCM' : p.toUpperCase());

/** Regras geradas: redes locais → VPN e VPN → redes locais. */
export const regrasDaVpn = (nome) => [`${nome}_OUT`, `${nome}_IN`];

export const CRIPTO_INICIAL = Object.freeze({
  ike: 2,
  fase1Proposta: PROPOSTA_PADRAO,
  fase1Dh: 14,
  fase1Keylife: String(KEYLIFE.fase1),
  fase2Proposta: PROPOSTA_PADRAO,
  pfs: true,
  fase2Dh: 14,
  fase2Keylife: String(KEYLIFE.fase2),
  seletores: 'todos',
  dpd: 'on-idle',
});

/** O que é da localidade (trocar a localidade limpa). `servicos` null = ainda não mexeu (vale o `ALL`, se existir). */
export const DA_LOCALIDADE = Object.freeze({
  wan: '',
  redesLocais: [],
  redesLocaisText: '',
  interfaceLocal: '',
  redesRemotas: [],
  redesRemotasText: '',
  servicos: null,
  servicosText: '',
});

export const VPN_INICIAL = Object.freeze({
  localidade: '',
  nome: '',
  desc: '',
  obs: '',
  peer: '',
  gerarRegras: true,
  ...DA_LOCALIDADE,
  ...CRIPTO_INICIAL,
});

/** Troca um parâmetro de criptografia. IKEv1 não tem GCM: a proposta escolhida volta para o padrão. */
export function mudarCripto(form, campo, valor) {
  const novo = { ...form, [campo]: valor };
  if (campo !== 'ike' || valor !== 1) return novo;
  for (const p of ['fase1Proposta', 'fase2Proposta']) if (novo[p] === PROPOSTA_GCM) novo[p] = PROPOSTA_PADRAO;
  return novo;
}

/** Algum parâmetro de criptografia difere do padrão? O DH da phase2 não conta com o PFS desligado. */
export const criptoMudou = (form) =>
  Object.keys(CRIPTO_INICIAL).some((k) => form[k] !== CRIPTO_INICIAL[k] && (k !== 'fase2Dh' || form.pfs));

/** "IKEv2 · AES256-SHA256 · DH 14 · PFS", mais o que foge disso na phase2 e nos seletores. */
export function resumoDaCripto(form, t) {
  const r = (chave, vars) => t(`formularios.vpn.cripto.resumo.${chave}`, vars);
  const fase2 = [
    form.fase2Proposta !== form.fase1Proposta && rotuloDaProposta(form.fase2Proposta),
    form.pfs && form.fase2Dh !== form.fase1Dh && `DH ${form.fase2Dh}`,
  ].filter(Boolean);
  return [
    `IKEv${form.ike}`,
    rotuloDaProposta(form.fase1Proposta),
    `DH ${form.fase1Dh}`,
    r(form.pfs ? 'pfs' : 'semPfs'),
    fase2.length > 0 && r('fase2', { proposta: fase2.join(' ') }),
    form.seletores === 'especificos' && r('seletores'),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Serviços que valem: os escolhidos ou, sem mexer, o `ALL` do inventário (se existir). `nomes`: serviços do inventário. */
export const servicosDoForm = (form, nomes) =>
  form.servicos ?? (nomes.includes(SERVICO_PADRAO) ? [SERVICO_PADRAO] : []);

/**
 * Interfaces WAN: os membros das zonas SD-WAN, menos os túneis: `[{ nome, zona, alias, ip }]`. Alias e IP só vêm depois de
 * reimportar com os comandos da T2.
 */
export function wansDaLocalidade(interfaces) {
  const wans = new Map();
  for (const zona of interfaces.filter((i) => i.tipo === 'sdwan')) {
    for (const nome of zona.membros ?? []) {
      const d = zona.detalhes?.[nome];
      if (d?.tunel || wans.has(nome)) continue;
      wans.set(nome, { nome, zona: splitAlias(zona.nome).nome, alias: d?.alias || null, ip: d?.ip || null });
    }
  }
  return [...wans.values()];
}

/** "SD-WAN: virtual-wan-link · alias: Vivo · 200.1.1.2". */
export const descricaoDaWan = ({ zona, alias, ip }) =>
  [`SD-WAN: ${zona}`, alias && `alias: ${alias}`, ip].filter(Boolean).join(' · ');

/** IPv4 que pode ser um peer (as faixas recusadas são as do servidor). */
export function ehPeerValido(ip) {
  if (!isIPv4(ip)) return false;
  const primeiro = Number(ip.trim().split('.')[0]);
  return primeiro !== 0 && primeiro !== 127 && primeiro < 224;
}

const FAIXAS_NAO_PUBLICAS = [
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['100.64.0.0', 10], // CGNAT
  ['169.254.0.0', 16], // link-local
].map(([ip, prefixo]) => ({ ip: ipParaNumero(ip), prefixo }));

/** Peer válido, mas fora da internet pública (privado, CGNAT ou link-local): só um aviso. */
export const peerNaoPublico = (ip) => ehPeerValido(ip) && FAIXAS_NAO_PUBLICAS.some((f) => ipNaRede(ip, f));

const keylifeValido = (v) => /^\d{1,6}$/.test(v.trim()) && Number(v) >= KEYLIFE.min && Number(v) <= KEYLIFE.max;

/** Problema de um dos campos de redes, ou null. `lado`: `{ nomes, rejeitados, redes, invalidos }`. */
function problemaDasRedes(form, lado) {
  if (lado.rejeitados.length) return { motivo: 'naoEncontrado', vars: { itens: lado.rejeitados.join(', ') } };
  if (!lado.nomes.length) return { motivo: 'obrigatorio' };
  if (lado.invalidos.length) {
    return { motivo: 'redeInvalida', vars: { itens: lado.invalidos.join(', ') }, imediato: true };
  }
  if (lado.redes.length > MAX_REDES_POR_LADO) {
    return { motivo: 'redesDemais', vars: { max: MAX_REDES_POR_LADO }, imediato: true };
  }
  if (form.seletores !== 'especificos') return null;
  if (lado.nomes.length > 1) return { motivo: 'seletorUnico', imediato: true };
  if (form.ike === 1 && lado.redes.length > 1) return { motivo: 'seletorIkev1', imediato: true };
  return null;
}

/**
 * O que impede o envio, na ordem da tela, no máximo um por campo: `[{ campo, motivo, vars?, imediato? }]`. `imediato`: a
 * mensagem aparece enquanto a pessoa preenche; os outros, só depois de tentar enviar.
 *
 * - lists / rejeitados: por campo (`redesLocais`, `redesRemotas`, `servicos`), o que entra no pedido e o texto que não existe.
 * - objetos: o inventário; carregando: ainda sem ele (as redes não são julgadas).
 * - wans: `wansDaLocalidade`; nome: `{ livre, motivo }` da verificação em tempo real.
 */
export function problemasDaVpn(form, { lists, rejeitados = {}, objetos, carregando = false, wans, nome = {} }) {
  const out = [];
  const add = (campo, problema) => problema && out.push({ campo, ...problema });
  const lado = (campo) => ({
    nomes: lists[campo],
    rejeitados: rejeitados[campo] ?? [],
    ...(carregando ? { redes: [], invalidos: [] } : expandirRedes(lists[campo], objetos)),
  });
  const locais = lado('redesLocais');
  const remotas = lado('redesRemotas');
  const wan = wans.find((w) => w.nome === form.wan);

  if (!form.localidade) add('localidade', { motivo: 'obrigatorio' });

  const nomeVpn = form.nome.trim();
  if (!nomeVpn) add('nome', { motivo: 'obrigatorio' });
  else if (!NOME_VPN.test(nomeVpn)) add('nome', { motivo: 'nomeInvalido', imediato: true });
  else if (nome.livre === false) {
    const motivo = { chamado: 'nomeChamado', regra: 'nomeRegra' }[nome.motivo] ?? 'nomeFirewall';
    add('nome', { motivo, imediato: true });
  }
  const comentario = problemaDoComentario(form.desc, MAX_COMENTARIO_OBJETO);
  if (comentario) add('desc', { motivo: comentario, vars: { max: MAX_COMENTARIO_OBJETO }, imediato: true });

  if (!wan) add('wan', { motivo: 'obrigatorio' });
  const sobreposta = redesSobrepostas(locais.redes, remotas.redes);
  const sobreposicao = sobreposta && {
    motivo: 'sobrepostas',
    vars: { local: sobreposta.local.nome, remota: sobreposta.remota.nome },
    imediato: true,
  };
  // A sobreposição aparece nos dois campos: qualquer um dos lados pode ser corrigido.
  add('redesLocais', problemaDasRedes(form, locais) ?? sobreposicao);
  if (form.gerarRegras && !form.interfaceLocal) add('interfaceLocal', { motivo: 'obrigatorio' });

  const peer = form.peer.trim();
  if (!peer) add('peer', { motivo: 'obrigatorio' });
  else if (!ehPeerValido(peer)) add('peer', { motivo: 'peerInvalido' });
  else if (wan?.ip === peer) add('peer', { motivo: 'peerIgualWan', imediato: true });
  else {
    const rede = remotas.redes.find((r) => ipNaRede(peer, r));
    if (rede) add('peer', { motivo: 'peerNaRede', vars: { rede: rede.nome }, imediato: true });
  }
  add('redesRemotas', problemaDasRedes(form, remotas) ?? sobreposicao);

  for (const campo of ['fase1Keylife', 'fase2Keylife']) {
    if (!keylifeValido(form[campo])) add(campo, { motivo: 'keylife', vars: { min: KEYLIFE.min, max: KEYLIFE.max } });
  }

  if (form.gerarRegras) {
    if (rejeitados.servicos?.length) {
      add('servicos', { motivo: 'naoEncontrado', vars: { itens: rejeitados.servicos.join(', ') } });
    } else if (!lists.servicos.length) add('servicos', { motivo: 'obrigatorio' });
  }
  return out;
}

/** Campos dentro da seção recolhida "Parâmetros de criptografia". */
export const CAMPOS_DE_CRIPTO = Object.freeze(Object.keys(CRIPTO_INICIAL));

/** Payload de `createVpn`. Sem regras, a interface local e os serviços não vão; sem PFS, o DH da phase2 também não. */
export function payloadDaVpn(form, lists) {
  return {
    localidade: form.localidade,
    nome: form.nome.trim(),
    desc: form.desc,
    obs: form.obs,
    wan: form.wan,
    redesLocais: lists.redesLocais.join(','),
    peer: form.peer.trim(),
    redesRemotas: lists.redesRemotas.join(','),
    ike: form.ike,
    fase1Proposta: form.fase1Proposta,
    fase1Dh: form.fase1Dh,
    fase1Keylife: Number(form.fase1Keylife),
    fase2Proposta: form.fase2Proposta,
    pfs: form.pfs,
    ...(form.pfs ? { fase2Dh: form.fase2Dh } : {}),
    fase2Keylife: Number(form.fase2Keylife),
    seletores: form.seletores,
    dpd: form.dpd,
    gerarRegras: form.gerarRegras,
    ...(form.gerarRegras ? { interfaceLocal: form.interfaceLocal, servicos: lists.servicos.join(',') } : {}),
  };
}

/** Campos citados num erro do servidor (`campos`, ou o nome no 409 `nome_duplicado`), só os que a tela tem. */
export function camposDoErro(err) {
  if (err?.code === 'nome_duplicado') return ['nome'];
  const daTela = ['wan', 'redesLocais', 'interfaceLocal', 'peer', 'redesRemotas', 'servicos'];
  const citados = new Set((err?.campos ?? []).map((c) => c.campo));
  return daTela.filter((c) => citados.has(c));
}

/**
 * Parâmetros para quem configura o OUTRO lado do túnel (T2 fase 4), do ponto de vista dele: o gateway remoto dele é a nossa
 * WAN e as redes locais dele são as nossas remotas. `info` = `vpnInfo` do chamado. Devolve `[{ titulo, linhas: [{ rotulo,
 * valor }] }]`. Sai para fora da empresa: nunca leva nome de objeto, de interface ou de zona, nem a chave.
 */
export function parametrosParaPeer(info, t) {
  const p = (chave, vars) => t(`tarefas.parametrosPeer.${chave}`, vars);
  const linha = (chave, valor) => ({ rotulo: p(chave), valor: String(valor) });
  const { fase1, fase2, wan } = info;
  const ipDaWan = wan?.ip;
  const gateway = !ehPeerValido(ipDaWan ?? '') ? p('semIp') : peerNaoPublico(ipDaWan) ? p('ipPrivado') : ipDaWan;
  const locais = info.cidrRemotas.join(', ');
  const remotas = info.cidrLocais.join(', ');
  const especificos = info.seletores === 'especificos';

  return [
    { titulo: p('conexao'), linhas: [linha('gatewayRemoto', gateway), linha('seuIp', info.peer)] },
    {
      titulo: p('fase1'),
      linhas: [
        linha('ike', info.ike === 1 ? '1 (main mode)' : info.ike),
        linha('proposta', fase1.proposta),
        linha('dh', fase1.dh),
        linha('keylife', `${fase1.keylife} s`),
        linha('dpd', info.dpd),
      ],
    },
    {
      titulo: p('fase2'),
      linhas: [
        linha('proposta', fase2.proposta),
        linha('pfs', p(fase2.pfs ? 'pfsLigado' : 'pfsDesligado')),
        ...(fase2.pfs ? [linha('dh', fase2.dh)] : []),
        linha('keylife', `${fase2.keylife} s`),
        linha('seletorLocal', especificos ? locais : '0.0.0.0/0'),
        linha('seletorRemoto', especificos ? remotas : '0.0.0.0/0'),
      ],
    },
    { titulo: p('redes'), linhas: [linha('redesLocais', locais), linha('redesRemotas', remotas)] },
  ];
}

/** Os parâmetros em texto puro, para o Copiar parâmetros. */
export const textoDosParametros = (grupos, t) =>
  [
    t('tarefas.parametrosPeer.tituloTexto'),
    ...grupos.map((g) => [g.titulo, ...g.linhas.map((l) => `- ${l.rotulo}: ${l.valor}`)].join('\n')),
    t('tarefas.parametrosPeer.aviso'),
  ].join('\n\n');
