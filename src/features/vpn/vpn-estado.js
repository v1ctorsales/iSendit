/**
 * Estado do formulário de VPN, em funções puras (testadas em vpn-estado.test.js). Usado por `useVpnForm`, em /vpn e em Pedir
 * com IA. Não há campo de chave pré-compartilhada: quem copia o script a informa no navegador.
 */
import { selecionarNoCampo } from '@/features/regras/novo-objeto';
import { algoPreenchido, criarPreenchedor, IA_INICIAL, semRealce } from '@/lib/preencher-ia';
import { CAMPOS_DE_CRIPTO, CRIPTO_INICIAL, DA_LOCALIDADE, mudarCripto, SERVICO_PADRAO, VPN_INICIAL } from '@/lib/vpn';

/** Id do controle de cada campo (o mesmo nome do payload). */
export const idDe = (campo) => `vpn-${campo}`;

/** Campos de chips (ver useCamposDoInventario). */
export const CAMPOS = [
  { chave: 'redesLocais', id: idDe('redesLocais'), campo: 'redeVpn', pedir: 'ip' },
  { chave: 'redesRemotas', id: idDe('redesRemotas'), campo: 'redeVpn', pedir: 'ip' },
  { chave: 'servicos', id: idDe('servicos'), campo: 'servico', pedir: 'servico' },
];

/** `ia`: o que veio de Pedir com IA (025, src/lib/preencher-ia.js). Em /vpn nada o lê. */
export const INITIAL = Object.freeze({ ...VPN_INICIAL, ia: IA_INICIAL });

export function reducer(state, event) {
  switch (event.type) {
    case 'set': {
      const novo = { ...state, [event.field]: event.value };
      return CAMPOS_DA_IA.has(event.field) ? aposEditar(novo, event.field) : novo;
    }
    case 'cripto':
      return aposEditar(mudarCripto(state, event.field, event.value), event.field);
    case 'criptoPadrao':
      return CAMPOS_DE_CRIPTO.reduce(aposEditar, { ...state, ...CRIPTO_INICIAL });
    case 'localidade':
      if (event.value === state.localidade) return state;
      return { ...state, ...DA_LOCALIDADE, localidade: event.value, ia: IA_INICIAL };
    case 'adicionarObjeto':
      return selecionar(state, event.chave, event.nome);
    case 'aplicarIa':
      return aplicarIa(state, event);
    case 'fimDoRealce':
      return semRealce(state);
    case 'reset':
      return { ...INITIAL, localidade: state.localidade };
    default:
      return state;
  }
}

/** Serviços ainda no padrão (null): o serviço pedido entra no lugar do ALL, que o tornaria inútil. */
const selecionar = (state, chave, nome) => selecionarNoCampo({ ...state, [chave]: state[chave] ?? [] }, chave, nome);

/* ------------------------------------------------------------------ */
/* Pedir com IA (025)                                                  */
/* ------------------------------------------------------------------ */

const LISTAS = CAMPOS.map((c) => c.chave);
const CAMPOS_DA_IA = new Set([...LISTAS, 'nome', 'peer', 'wan', 'interfaceLocal', 'gerarRegras', ...CAMPOS_DE_CRIPTO]);

export const { aplicarIa, aposEditar, mudancaVale } = criarPreenchedor({
  inicial: INITIAL,
  listas: LISTAS,
  semTermo: ['desc'],
  ler: (state, campo) => state[campo],
  escrever: (state, campo, valor) => {
    if (CAMPOS_DE_CRIPTO.includes(campo)) return mudarCripto(state, campo, valor);
    // Saiu o último serviço que a conversa trouxe: volta o padrão (ALL).
    if (campo === 'servicos' && !valor.length) return { ...state, servicos: null };
    return { ...state, [campo]: valor };
  },
  selecionar,
  paraOForm: (campo, valor) => (campo.endsWith('Keylife') ? String(valor) : valor),
  // Um parâmetro ainda no padrão não é uma escolha da pessoa.
  vazio: (valor, campo) => valor === INITIAL[campo],
  vale: (state, { campo }) => (campo === 'desc' ? !state.desc.trim() : undefined),
});

/** Algo além da localidade foi preenchido. */
export function formularioPreenchido(state) {
  // `useVpnForm` mostra o serviço padrão (ou nenhum, sem inventário) no lugar do null: também é "não mexido".
  const semServico = !state.servicos?.length || state.servicos.join() === SERVICO_PADRAO;
  return algoPreenchido(state, INITIAL, ['localidade', ...(semServico ? ['servicos'] : [])]);
}

/** Alguém (pessoa ou conversa) já falou da criptografia? */
export const criptoFoiDita = (state) =>
  CAMPOS_DE_CRIPTO.some((c) => state[c] !== CRIPTO_INICIAL[c] || state.ia.termos[c]?.length > 0);
