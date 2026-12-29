/**
 * Como o Pedir com IA (025) preenche um formulário, em funções puras. Cada formulário (regra, objeto, VPN) guarda isto em
 * `state.ia` e diz só como lê e escreve os campos dele (`criarPreenchedor`); as regras são as mesmas para todos:
 * - o que a pessoa pôs à mão nunca é trocado nem removido;
 * - listas acrescentam, e um termo removido tira só o que veio dele.
 */

/**
 * - termos: `{ [campo]: [{ termo, nome, daPessoa }] }`: de qual termo veio cada nome (ou valor). `daPessoa`: já estava no
 *   campo, posto à mão, quando o termo chegou (nunca sai com o termo).
 * - manuais: os campos de um valor só que a pessoa preencheu.
 * - conferir: `[{ interface, campo, termo }]`: o sinal `conferirInterface`, enquanto o termo estiver no campo.
 * - recentes: `{ seq, campos }`: os campos do destaque breve. `seq` > 0 = a IA já preencheu algo.
 */
export const IA_INICIAL = Object.freeze({
  termos: {},
  manuais: [],
  conferir: [],
  recentes: { seq: 0, campos: [] },
});

/** Mesmo termo, escrito com outra caixa, acento ou espaço (como o servidor compara). */
export const chaveDoTermo = (termo) =>
  String(termo ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');

const mesmoTermo = (a, b) => chaveDoTermo(a) === chaveDoTermo(b);
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const termosDe = (state, campo) => state.ia.termos[campo] ?? [];
const comIa = (state, mudar) => ({ ...state, ia: { ...state.ia, ...mudar } });

/** A mudança põe algo no formulário (as outras são perguntas e avisos). */
export const preenche = ({ situacao }) => situacao === 'preenchido' || situacao === 'valor';

/** Fim do destaque dos campos recém-preenchidos. */
export const semRealce = (state) => comIa(state, { recentes: { ...state.ia.recentes, campos: [] } });

/** Algum campo difere do estado inicial? `ignorar`: os que não contam. */
export const algoPreenchido = (state, inicial, ignorar) =>
  Object.keys(inicial).some((k) => k !== 'ia' && !ignorar.includes(k) && !igual(state[k], inicial[k]));

/**
 * O preenchedor de um formulário. `campo` é o das `mudancas` do servidor.
 * - inicial: o estado vazio; listas: os campos de vários nomes (chips);
 * - semTermo: campos que não voltam atrás quando o termo sai;
 * - ler(state, campo) e escrever(state, campo, valor, mudanca?): com os efeitos em outros campos;
 * - selecionar(state, campo, nome): acrescenta a uma lista;
 * - paraOForm(campo, valor): o valor do servidor no formato do estado;
 * - vazio(valor, campo): não conta como preenchido à mão;
 * - vale(state, mudanca): regra própria (undefined = a geral).
 */
export function criarPreenchedor({
  inicial,
  listas = [],
  semTermo = [],
  ler,
  escrever,
  selecionar,
  paraOForm = (_campo, valor) => valor,
  vazio = (valor) => valor === '' || valor === null || valor === undefined,
  vale = () => undefined,
}) {
  const ehLista = (campo) => listas.includes(campo);
  const valoresDe = (state, campo) => (ehLista(campo) ? (ler(state, campo) ?? []) : [ler(state, campo)]);

  /** A mudança entra? Não quando a pessoa já pôs outro valor à mão. Clicar numa opção (`escolha`) sempre vale. */
  function mudancaVale(state, mudanca) {
    if (!preenche(mudanca)) return true;
    const propria = vale(state, mudanca);
    if (propria !== undefined) return propria;
    const { campo } = mudanca;
    if (mudanca.escolha || ehLista(campo) || !state.ia.manuais.includes(campo)) return true;
    return igual(ler(state, campo), mudanca.nomes ? mudanca.nomes[0] : paraOForm(campo, mudanca.valor));
  }

  /** O termo saiu do pedido: sai o que só ele trouxe, e o sinal dele. */
  function tirarTermo(state, { campo, termo }) {
    const doTermo = (x) => mesmoTermo(x.termo, termo);
    const antes = termosDe(state, campo);
    const ficam = antes.filter((x) => !doTermo(x));
    const novo = tirarNomes(state, campo, antes.filter(doTermo), ficam);
    return comIa(novo, {
      termos: { ...state.ia.termos, [campo]: ficam },
      conferir: state.ia.conferir.filter((c) => c.campo !== campo || !doTermo(c)),
    });
  }

  function tirarNomes(state, campo, saindo, ficam = []) {
    if (semTermo.includes(campo)) return state;
    const saem = saindo.filter((x) => !x.daPessoa && !ficam.some((y) => igual(y.nome, x.nome))).map((x) => x.nome);
    if (!saem.length) return state;
    const sobram = valoresDe(state, campo).filter((v) => !saem.some((s) => igual(s, v)));
    if (ehLista(campo)) return escrever(state, campo, sobram);
    return sobram.length ? state : escrever(state, campo, ler(inicial, campo));
  }

  /** Põe no campo o que foi achado para o termo e guarda de onde ele veio. */
  function por(state, mudanca, nome) {
    const { campo, termo } = mudanca;
    const lista = ehLista(campo);
    const antes = termosDe(state, campo);
    const jaEstava = valoresDe(state, campo).some((v) => igual(v, nome));
    const daPessoa = jaEstava && !antes.some((x) => igual(x.nome, nome) && !x.daPessoa);
    const novo = lista ? selecionar(state, campo, nome) : escrever(state, campo, nome, mudanca);
    const outros = lista ? antes.filter((x) => !(igual(x.nome, nome) && mesmoTermo(x.termo, termo))) : [];
    return comIa(novo, {
      termos: { ...state.ia.termos, [campo]: [...outros, { termo, nome, daPessoa }] },
      manuais: state.ia.manuais.filter((c) => c !== campo),
    });
  }

  function aplicarMudanca(state, mudanca) {
    const { campo, termo, conferirInterface } = mudanca;
    let novo = state;
    if (conferirInterface && !state.ia.conferir.some((c) => c.campo === campo && mesmoTermo(c.termo, termo))) {
      novo = comIa(state, { conferir: [...state.ia.conferir, { interface: conferirInterface, campo, termo }] });
    }
    if (!preenche(mudanca) || !mudancaVale(novo, mudanca)) return novo;
    if (mudanca.nomes) return mudanca.nomes.reduce((s, nome) => por(s, mudanca, nome), novo);
    const valor = paraOForm(campo, mudanca.valor);
    if (semTermo.includes(campo)) return escrever(novo, campo, valor, mudanca);
    if (!ehLista(campo)) return por(novo, mudanca, valor);
    // Uma lista que chega inteira (os MACs): toma o lugar do que a IA tinha posto, e o que é da pessoa fica.
    const limpo = tirarNomes(novo, campo, termosDe(novo, campo));
    const semOsAntigos = comIa(limpo, { termos: { ...limpo.ia.termos, [campo]: [] } });
    return valor.reduce((s, nome) => por(s, mudanca, nome), semOsAntigos);
  }

  /**
   * Resposta de `conversarIa` → formulário. Primeiro sai o que veio dos termos `removidos`, depois entram as `mudancas`.
   * Clicar numa opção é o mesmo evento, com `escolha: true`; "Nenhuma destas" é um termo removido.
   */
  function aplicarIa(state, { mudancas = [], removidos = [] }) {
    const novo = mudancas.reduce(aplicarMudanca, removidos.reduce(tirarTermo, state));
    const campos = mudancas.filter((m) => preenche(m) && mudancaVale(state, m)).map((m) => m.campo);
    if (!campos.length) return novo;
    return comIa(novo, { recentes: { seq: state.ia.recentes.seq + 1, campos: [...new Set(campos)] } });
  }

  /** A pessoa mexeu no campo: o que ela tirou não é mais de termo nenhum, e o que ela pôs é dela. */
  function aposEditar(state, campo) {
    let novo = state;
    if (!ehLista(campo) && !semTermo.includes(campo)) {
      const manuais = state.ia.manuais.filter((c) => c !== campo);
      if (!vazio(ler(state, campo), campo)) manuais.push(campo);
      if (!igual(manuais, state.ia.manuais)) novo = comIa(state, { manuais });
    }
    const antes = termosDe(novo, campo);
    const valores = valoresDe(novo, campo);
    const termos = antes.filter((x) => valores.some((v) => igual(v, x.nome)));
    if (termos.length === antes.length) return novo;
    const saiu = (termo) =>
      antes.some((x) => mesmoTermo(x.termo, termo)) && !termos.some((x) => mesmoTermo(x.termo, termo));
    return comIa(novo, {
      termos: { ...novo.ia.termos, [campo]: termos },
      conferir: novo.ia.conferir.filter((c) => c.campo !== campo || !saiu(c.termo)),
    });
  }

  return { aplicarIa, aposEditar, mudancaVale };
}
