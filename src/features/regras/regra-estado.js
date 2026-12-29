/**
 * Estado do formulário de regra, em funções puras (testadas em regra-estado.test.js). Usado por `useRegraForm`, em
 * /firewall e em Pedir com IA.
 */
import { MAX_COMENTARIO_REGRA, problemaDoComentario } from '@/lib/comentario';
import { splitAlias } from '@/lib/interfaces';
import { idDoPerfil, PERFIS_INICIAL } from '@/lib/perfis';
import { algoPreenchido, criarPreenchedor, IA_INICIAL, semRealce } from '@/lib/preencher-ia';
import { selecionarNoCampo } from './novo-objeto';

export const MAX_NOME_POLICY = 35;
export const ID_NAT_POOL = 'regra-ippool';

/**
 * Campos de seleção restritos ao inventário da localidade (T0 fase 2): [chave no estado, id do campo, categoria
 * (src/lib/inventario.js), tipo sugerido no painel Novo objeto (T1 fase 3; null = não dá para pedir pelo iSendIt)].
 */
export const CAMPOS = [
  { chave: 'origem', id: 'regra-obj-origem', campo: 'enderecoOrigem', pedir: 'ip' },
  { chave: 'destino', id: 'regra-obj-destino', campo: 'enderecoDestino', pedir: 'ip' },
  { chave: 'portas', id: 'regra-portas', campo: 'servico', pedir: 'servico' },
  { chave: 'users', id: 'regra-users', campo: 'usuario', pedir: null },
  { chave: 'grupos', id: 'regra-grupos', campo: 'grupoUsuario', pedir: null },
];

/** IP pool do NAT (023): um só, num Combobox (não é uma lista de chips, então fica fora de CAMPOS). */
export const CAMPO_POOL = { chave: 'natPool', id: ID_NAT_POOL, campo: 'ippool', pedir: 'ippool' };

export const INITIAL = {
  localidade: '',
  interfaceOrigem: '',
  interfaceDestino: '',
  origem: [],
  origemText: '',
  destino: [],
  destinoText: '',
  users: [],
  usersText: '',
  grupos: [],
  gruposText: '',
  portas: [],
  portasText: '',
  action: 'accept',
  // NAT (023): 'sem' | 'interface' | 'pool' (src/lib/nat.js).
  natOpcao: 'sem',
  natPool: '',
  // Log e status da regra: desligado = só eventos de segurança (`set logtraffic utm`); habilitada = `set status enable`.
  logTodo: false,
  habilitada: true,
  nomeRegra: '',
  // A pessoa já escreveu no nome: a sugestão do Pedir com IA não mexe mais nele.
  nomeEditado: false,
  desc: '',
  obs: '',
  // T1: seção "Perfis de segurança" (src/lib/perfis.js).
  perfis: PERFIS_INICIAL,
  // Pedir com IA (025, src/lib/preencher-ia.js). Em /firewall nada o lê.
  ia: IA_INICIAL,
};

/** Um campo mudou de valor, com os efeitos em outros campos. */
function definir(state, field, value) {
  // Com Negar, os perfis (T1) e o NAT (023) escolhidos são descartados (só valem para Permitir).
  if (field === 'action' && value !== 'accept') {
    return { ...state, action: value, perfis: PERFIS_INICIAL, natOpcao: 'sem', natPool: '' };
  }
  return { ...state, [field]: value };
}

export function reducer(state, event) {
  switch (event.type) {
    case 'set': {
      const novo = definir(state, event.field, event.value);
      if (event.field === 'nomeRegra') return { ...novo, nomeEditado: true };
      return CAMPOS_DA_IA.includes(event.field) ? aposEditar(novo, event.field) : novo;
    }
    case 'localidade': {
      // Trocar a localidade limpa interfaces, objetos, serviços, usuários e grupos, que são dela (corrige B16; T0).
      if (event.value === state.localidade) return state;
      const limpos = Object.fromEntries(
        CAMPOS.flatMap(({ chave }) => [
          [chave, []],
          [`${chave}Text`, ''],
        ])
      );
      // Os perfis (T1) e o NAT (023) também são da localidade.
      return {
        ...state,
        localidade: event.value,
        interfaceOrigem: '',
        interfaceDestino: '',
        perfis: PERFIS_INICIAL,
        natOpcao: 'sem',
        natPool: '',
        ...limpos,
        ia: IA_INICIAL,
      };
    }
    case 'adicionarObjeto':
      // T1 fase 3: o objeto pedido pelo painel Novo objeto entra selecionado no campo que abriu o painel.
      return selecionarNoCampo(state, event.chave, event.nome);
    case 'aplicarIa':
      return aplicarIa(state, event);
    case 'fimDoRealce':
      return semRealce(state);
    case 'sugerirNome':
      return state.nomeEditado || state.nomeRegra === event.value ? state : { ...state, nomeRegra: event.value };
    case 'reset':
      // Depois do envio: limpa tudo e mantém a localidade (como o formulário antigo).
      return { ...INITIAL, localidade: state.localidade };
    default:
      return state;
  }
}

/* ------------------------------------------------------------------ */
/* Pedir com IA (025)                                                  */
/* ------------------------------------------------------------------ */

const LISTAS = CAMPOS.map((c) => c.chave);
/** Ação, log e descrição ficam como estão quando o termo sai. */
const SEM_TERMO = ['action', 'logTodo', 'desc'];
const CAMPOS_DA_IA = [...LISTAS, 'interfaceOrigem', 'interfaceDestino'];

/** `mudancaVale`: a descrição que a pessoa (ou uma mensagem anterior) já preencheu não é trocada. */
export const { aplicarIa, aposEditar, mudancaVale } = criarPreenchedor({
  inicial: INITIAL,
  listas: LISTAS,
  semTermo: SEM_TERMO,
  ler: (state, campo) => state[campo],
  escrever: definir,
  selecionar: selecionarNoCampo,
  vale: (state, { campo }) => (campo === 'desc' ? !state.desc.trim() : undefined),
});

/**
 * O aviso "confira se esta é a interface que sai para a internet" do campo `interfaceOrigem` | `interfaceDestino`: null
 * sem aviso, ou `{ destacar }` (true com a interface vazia ou `any`). Nunca impede o envio.
 */
export function avisoDaInterface(state, campo) {
  if (!state.ia.conferir.some((c) => c.interface === campo)) return null;
  const { nome } = splitAlias(state[campo]);
  return { destacar: !nome || nome.toLowerCase() === 'any' };
}

/** Algo além da localidade foi preenchido (Recomeçar pede confirmação). O nome só sugerido não conta. */
export const formularioPreenchido = (state) =>
  algoPreenchido(state, INITIAL, ['localidade', 'nomeEditado', ...(state.nomeEditado ? [] : ['nomeRegra'])]);

/* ------------------------------------------------------------------ */
/* Conferências                                                        */
/* ------------------------------------------------------------------ */

/**
 * O que impede o envio, na ordem da tela: [id do campo, chave do texto do "Falta:"]. Além dos obrigatórios: texto
 * digitado que não existe no inventário (T0) e nome de regra repetido.
 */
export function missingFields(form, lists, { rejeitados, nomeRepetido, faltasPerfis, vipBloqueado, faltaPool }) {
  const out = [];
  const f = (chave) => `formularios.regra.faltam.${chave}`;
  const corrigir = (id) => rejeitados[id] && out.push([id, f('corrigir')]);
  if (!form.localidade) out.push(['regra-localidade', f('localidade')]);
  if (!form.interfaceOrigem) out.push(['regra-if-origem', f('ifOrigem')]);
  if (!lists.origem.length) out.push(['regra-obj-origem', f('objOrigem')]);
  else corrigir('regra-obj-origem');
  corrigir('regra-users');
  corrigir('regra-grupos');
  if (!form.interfaceDestino) out.push(['regra-if-destino', f('ifDestino')]);
  if (!lists.destino.length) out.push(['regra-obj-destino', f('objDestino')]);
  else if (rejeitados['regra-obj-destino']) corrigir('regra-obj-destino');
  else if (vipBloqueado) out.push(['regra-obj-destino', f('vip')]);
  if (!lists.portas.length) out.push(['regra-portas', f('porta')]);
  else corrigir('regra-portas');
  // T1: perfis (só com a seção ligada, Permitir e a localidade profile-based).
  const ID_DA_FALTA = { ssl: idDoPerfil('ssl'), alemDoSsl: idDoPerfil('av'), grupo: idDoPerfil('grupo') };
  for (const falta of faltasPerfis) out.push([ID_DA_FALTA[falta], f(`perfis.${falta}`)]);
  if (faltaPool) out.push([ID_NAT_POOL, f('natPool')]);
  if (!form.nomeRegra.trim()) out.push(['regra-nome', f('nome')]);
  else if (nomeRepetido) out.push(['regra-nome', f('nomeRepetido')]);
  // Auditoria (020): sem ISendIt# e dentro do limite (contado escapado, como no servidor).
  if (problemaDoComentario(form.desc, MAX_COMENTARIO_REGRA)) out.push(['regra-desc', f('comentario')]);
  return out;
}
