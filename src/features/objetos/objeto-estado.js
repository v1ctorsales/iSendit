/**
 * Estado do formulário de objeto, em funções puras (testadas em objeto-estado.test.js). Usado por `useObjetoForm`, em Enviar
 * objeto, no painel Novo objeto e em Pedir com IA.
 */
import { ArrowRightLeft, Boxes, Cable, Combine, EthernetPort, Globe, Layers2, Network } from 'lucide-react';
import { mudarVip, POOL_INICIAL, VIP_INICIAL } from '@/lib/nat';
import { normalizarMac, parseCidr } from '@/lib/net';
import { algoPreenchido, criarPreenchedor, IA_INICIAL, semRealce } from '@/lib/preencher-ia';
import { novaLinha } from '@/lib/servico';
import { selecionarNoCampo } from '@/features/regras/novo-objeto';

const MASCARA_PADRAO = '/32';
export const MAX_NOME_OBJETO = 79;
/** Os mesmos limites do servidor (server/actions/tasks.js). */
export const MAX_MACS = 50;

/**
 * Valores gravados em `formType`, em grupos no seletor. `espaco`: o espaço de nomes do FortiOS (checagem do nome): VIP
 * divide o de endereços; IP pool tem o próprio (023). `membros`: categoria do inventário dos membros do grupo
 * (src/lib/inventario.js). Rótulos em formularios.objeto.tipos/titulos.
 */
export const GRUPOS_DE_TIPO = [
  {
    chave: 'enderecos',
    tipos: [
      { value: 'ip', espaco: 'endereco', icon: Network },
      { value: 'fqdn', espaco: 'endereco', icon: Globe },
      { value: 'mac', espaco: 'endereco', icon: EthernetPort },
      { value: 'addressGroup', espaco: 'endereco', icon: Boxes, membros: 'enderecoOrigem' },
    ],
  },
  {
    chave: 'servicos',
    tipos: [
      { value: 'servico', espaco: 'servico', icon: Cable },
      { value: 'grupoServico', espaco: 'servico', icon: Combine, membros: 'servico' },
    ],
  },
  {
    chave: 'nat',
    tipos: [
      { value: 'vip', espaco: 'endereco', icon: ArrowRightLeft },
      { value: 'ippool', espaco: 'ippool', icon: Layers2 },
    ],
  },
];
const TIPOS = GRUPOS_DE_TIPO.flatMap((g) => g.tipos);
export const tipoDe = (value) => TIPOS.find((t) => t.value === value) ?? TIPOS[0];

/** Chip de MAC: normalizado quando válido (aa:bb:…); inválido fica como foi digitado, com o aviso no campo. */
export const macDoChip = (token) => normalizarMac(token) ?? token.trim();

export const INITIAL = {
  tipo: 'ip',
  localidade: '',
  nomeObj: '',
  ip: '',
  masc: MASCARA_PADRAO,
  fqdn: '',
  membros: [],
  membrosText: '',
  macs: [],
  macsText: '',
  tipoServico: 'portas',
  linhasServico: [novaLinha(1)],
  icmpTipo: '',
  protocoloNumero: '',
  // NAT (023): src/lib/nat.js.
  vip: VIP_INICIAL,
  ippool: POOL_INICIAL,
  desc: '',
  obs: '',
  // Pedir com IA (025, src/lib/preencher-ia.js). A pessoa já escreveu no nome: a sugestão não mexe mais nele.
  nomeEditado: false,
  // O tipo foi escolhido (pela pessoa ou pela conversa), e não é só o padrão.
  tipoDecidido: false,
  ia: IA_INICIAL,
};

/** Trocar de tipo mantém os campos; os membros de um grupo de endereços não valem num de serviços (e vice-versa). */
function trocarTipo(state, value) {
  if (value === state.tipo) return state.tipoDecidido ? state : { ...state, tipoDecidido: true };
  const membrosValem = tipoDe(value).membros === tipoDe(state.tipo).membros;
  return {
    ...state,
    tipo: value,
    tipoDecidido: true,
    ...(membrosValem ? {} : { membros: [], membrosText: '' }),
  };
}

/** Os campos da conversa (`vip.extip`) que mudaram com um `set` do formulário. */
function camposMudados(antes, depois, field) {
  if (field === 'masc') return ['ip'];
  if (field !== 'vip' && field !== 'ippool') return CAMPOS_DA_IA.has(field) ? [field] : [];
  return Object.keys(depois[field])
    .filter((k) => depois[field][k] !== antes[field][k] && CAMPOS_DA_IA.has(`${field}.${k}`))
    .filter((k) => k !== 'mappedport' || depois.vip.internaEditada) // só acompanhou a externa
    .map((k) => `${field}.${k}`);
}

export function reducer(state, event) {
  switch (event.type) {
    case 'set': {
      const novo = { ...state, [event.field]: event.value };
      if (event.field === 'nomeObj') return { ...novo, nomeEditado: true };
      return camposMudados(state, novo, event.field).reduce(aposEditar, novo);
    }
    case 'tipo':
      return trocarTipo(state, event.value);
    case 'localidade':
      if (event.value === state.localidade) return state;
      // Os membros do grupo e a interface do VIP são da localidade: trocar a localidade limpa a seleção.
      return {
        ...state,
        localidade: event.value,
        membros: [],
        membrosText: '',
        vip: { ...state.vip, extintf: VIP_INICIAL.extintf },
        ia: IA_INICIAL,
      };
    case 'aplicarIa':
      return aplicarIa(state, event);
    case 'fimDoRealce':
      return semRealce(state);
    case 'sugerirNome':
      return state.nomeEditado || state.nomeObj === event.value ? state : { ...state, nomeObj: event.value };
    case 'reset':
      // Reset completo após o envio (inclui os membros: corrige B17). Mantém tipo e localidade.
      return { ...INITIAL, tipo: state.tipo, localidade: state.localidade };
    default:
      return state;
  }
}

/* ------------------------------------------------------------------ */
/* Pedir com IA (025)                                                  */
/* ------------------------------------------------------------------ */

const LISTAS = ['membros', 'macs'];
const CAMPOS_DA_IA = new Set([
  ...LISTAS,
  ...['ip', 'fqdn', 'linhasServico', 'icmpTipo', 'protocoloNumero'],
  ...Object.keys(VIP_INICIAL).map((c) => `vip.${c}`),
  ...Object.keys(POOL_INICIAL).map((c) => `ippool.${c}`),
]);

/** `campo` das mudanças → o valor no estado. O IP e a máscara andam juntos. */
function ler(state, campo) {
  if (campo === 'ip') return { ip: state.ip, masc: state.masc };
  const [grupo, chave] = campo.split('.');
  return chave ? state[grupo][chave] : state[campo];
}

function escrever(state, campo, valor, mudanca) {
  if (campo === 'tipo') return trocarTipo(state, valor);
  if (campo === 'ip') return { ...state, ...valor };
  if (campo === 'nomeObj') return { ...state, nomeObj: valor, nomeEditado: true };
  const [grupo, chave] = campo.split('.');
  if (grupo === 'ippool') return { ...state, ippool: { ...state.ippool, [chave]: valor } };
  if (grupo !== 'vip') return { ...state, [campo]: valor };
  // A porta interna que não foi dita continua acompanhando a externa.
  if (chave === 'mappedport' && (!valor || mudanca?.via === 'porta_externa')) {
    return { ...state, vip: { ...state.vip, mappedport: valor || state.vip.extport, internaEditada: false } };
  }
  return { ...state, vip: mudarVip(state.vip, chave, valor) };
}

const paraOForm = (campo, valor) => {
  if (campo !== 'linhasServico') return valor;
  return valor.map((l, i) => ({
    ...novaLinha(i + 1, l.protocolo || undefined),
    portas: l.portas,
    portaOrigem: l.portaOrigem ?? '',
  }));
};

function vazio(valor, campo) {
  if (campo === 'ip') return !valor.ip.trim();
  if (campo === 'linhasServico') return valor.every((l) => !l.portas.trim() && !l.portaOrigem.trim());
  return valor === ler(INITIAL, campo);
}

/** O tipo pode ser trocado pela conversa; nome e descrição já escritos ficam como estão. */
export const { aplicarIa, aposEditar, mudancaVale } = criarPreenchedor({
  inicial: INITIAL,
  listas: LISTAS,
  semTermo: ['tipo', 'tipoServico', 'nomeObj', 'desc'],
  ler,
  escrever,
  selecionar: selecionarNoCampo,
  paraOForm,
  vazio,
  vale: (state, { campo, escolha }) => {
    if (escolha) return true;
    if (campo === 'desc') return !state.desc.trim();
    if (campo === 'nomeObj') return !state.nomeEditado || !state.nomeObj.trim();
    return undefined;
  },
});

/** Algo além da localidade e do tipo foi preenchido. O nome só sugerido não conta. */
export const formularioPreenchido = (state) =>
  algoPreenchido(state, INITIAL, [
    ...['localidade', 'tipo', 'tipoDecidido', 'tipoServico', 'nomeEditado'],
    ...(state.nomeEditado ? [] : ['nomeObj']),
  ]);

const curto = (texto) =>
  texto
    .trim()
    .replace(/[^\p{L}\p{N}.-]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, MAX_NOME_OBJETO);

/** `HOST_10.0.5.7`, `REDE_10.0.5.0_24`, `FQDN_…`, `MAC_…`, `TCP_8443`, `VIP_…`, `POOL_…`. '' sem dados e nos grupos. */
export function nomeSugerido(form) {
  const com = (prefixo, valor) => (valor?.trim() ? curto(`${prefixo}_${valor}`) : '');
  switch (form.tipo) {
    case 'ip': {
      const e = ipEMascara(form);
      if (!e) return '';
      return e.masc === '/32' ? com('HOST', e.ip) : com('REDE', `${e.ip}_${e.masc.slice(1)}`);
    }
    case 'fqdn':
      return com('FQDN', form.fqdn.replace(/^\*\./, ''));
    case 'mac':
      return com(
        'MAC',
        normalizarMac(form.macs[0] ?? '')
          ?.replaceAll(':', '')
          .slice(-6)
      );
    case 'servico':
      if (form.tipoServico === 'ICMP') return com('ICMP', form.icmpTipo);
      if (form.tipoServico === 'IP') return com('IP', form.protocoloNumero);
      return curto(
        form.linhasServico
          .filter((l) => l.portas.trim())
          .map((l) => `${l.protocolo}_${l.portas}`)
          .join('_')
      );
    case 'vip':
      return com('VIP', form.vip.extip);
    case 'ippool':
      return com('POOL', form.ippool.inicio);
    default:
      return '';
  }
}

/* ------------------------------------------------------------------ */

/**
 * Estado inicial a partir de `{ tipo, localidade, nome }`: a URL de Enviar objeto (T0 fase 2, `?localidade=&tipo=&nome=`,
 * links antigos) ou o painel Novo objeto da regra (T1 fase 3). Tipo desconhecido = o padrão (IP). `valores`: os campos do
 * tipo já conhecidos (Pedir com IA), com as chaves de INITIAL.
 */
export function estadoInicial({ tipo, localidade, nome, valores } = {}) {
  return {
    ...INITIAL,
    ...valores,
    tipo: TIPOS.some((t) => t.value === tipo) ? tipo : INITIAL.tipo,
    localidade: localidade ?? '',
    nomeObj: (nome ?? '').trim().slice(0, MAX_NOME_OBJETO),
  };
}

/** IP e máscara no formato que o backend espera: ip "10.0.0.0", masc "/24". */
export function ipEMascara(form) {
  const parsed = parseCidr(form.ip);
  if (!parsed) return null;
  return { ip: parsed.ip, masc: parsed.prefix != null ? `/${parsed.prefix}` : form.masc, cidr: parsed.prefix != null };
}
