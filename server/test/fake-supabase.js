/**
 * Supabase falso em memória, só para os testes. Implementa o pedaço do query builder que o
 * servidor usa: from().select/insert/update/delete + eq/in/or/match/order/limit + maybeSingle/single,
 * e rpc() com as funções de supabase/migrations/004_funcoes.sql reescritas em JS.
 *
 * As funções SQL de verdade são testadas contra o banco (roteiro manual em docs/api.md); aqui o foco
 * é o servidor: o que ele manda, como traduz os erros e o isolamento entre empresas.
 */

/** UNIQUE do banco (migration 002 e o índice que já existia em objetos). */
const UNICOS = {
  localidades: [['empresa', 'nome']],
  objetos: [['nome', 'empresa', 'localidade']],
};

const projetar = (linha, colunas) => {
  if (!colunas || colunas.trim() === '*') return { ...linha };
  const saida = {};
  for (const c of colunas
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean))
    saida[c] = linha[c];
  return saida;
};

/* ---------- or=(...) do PostgREST: col.op.valor, and(...), or(...), valores entre aspas ---------- */

function dividirNoTopo(texto) {
  const partes = [];
  let atual = '';
  let nivel = 0;
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas && c === '\\') {
      atual += c + texto[++i];
      continue;
    }
    if (c === '"') aspas = !aspas;
    else if (!aspas && c === '(') nivel++;
    else if (!aspas && c === ')') nivel--;
    else if (!aspas && nivel === 0 && c === ',') {
      partes.push(atual);
      atual = '';
      continue;
    }
    atual += c;
  }
  partes.push(atual);
  return partes;
}

const desaspar = (v) => (v.startsWith('"') ? v.slice(1, -1).replace(/\\(.)/g, '$1') : v);

/** LIKE com `\` como escape, sem diferenciar maiúsculas. */
function ilike(valor, padrao) {
  let re = '';
  for (let i = 0; i < padrao.length; i++) {
    const c = padrao[i];
    if (c === '\\') re += padrao[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (c === '%' || c === '*') re += '.*';
    else if (c === '_') re += '.';
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 'is').test(String(valor ?? ''));
}

function compilarFiltro(expr) {
  const m = expr.match(/^(and|or)\((.*)\)$/s);
  if (m) {
    const filhos = dividirNoTopo(m[2]).map(compilarFiltro);
    return m[1] === 'and' ? (l) => filhos.every((f) => f(l)) : (l) => filhos.some((f) => f(l));
  }
  const [, coluna, op, bruto] = expr.match(/^([^.]+)\.([a-z]+)\.(.*)$/s);
  const valor = desaspar(bruto);
  const cmp = (a, b) => {
    const [x, y] = [a, b].map((v) => (/^\d+$/.test(String(v)) ? Number(v) : String(v)));
    return x < y ? -1 : x > y ? 1 : 0;
  };
  return {
    eq: (l) => String(l[coluna]) === valor,
    lt: (l) => cmp(l[coluna], valor) < 0,
    gt: (l) => cmp(l[coluna], valor) > 0,
    ilike: (l) => ilike(l[coluna], valor),
  }[op];
}

class Consulta {
  constructor(banco, tabela) {
    this.banco = banco;
    this.tabela = tabela;
    this.op = 'select';
    this.colunas = '*';
    this.retornar = false;
    this.filtros = [];
    this.ordens = [];
    this.limite = null;
    this.modo = 'lista';
  }

  select(colunas = '*') {
    if (this.op === 'select') this.colunas = colunas;
    else {
      this.retornar = true;
      this.colunas = colunas;
    }
    return this;
  }
  insert(linhas) {
    this.op = 'insert';
    this.valores = Array.isArray(linhas) ? linhas : [linhas];
    return this;
  }
  update(valores) {
    this.op = 'update';
    this.valores = valores;
    return this;
  }
  delete() {
    this.op = 'delete';
    return this;
  }
  eq(coluna, valor) {
    this.filtros.push({ desc: [coluna, valor], f: (l) => String(l[coluna]) === String(valor) });
    return this;
  }
  in(coluna, valores) {
    const set = new Set(valores.map(String));
    this.filtros.push({ desc: [coluna, valores], f: (l) => set.has(String(l[coluna])) });
    return this;
  }
  or(expr) {
    this.filtros.push({ desc: ['or', expr], f: compilarFiltro(`or(${expr})`) });
    return this;
  }
  match(obj) {
    for (const [c, v] of Object.entries(obj)) this.eq(c, v);
    return this;
  }
  order(coluna, { ascending = true } = {}) {
    this.ordens.push({ coluna, ascending });
    return this;
  }
  limit(n) {
    this.limite = n;
    return this;
  }
  maybeSingle() {
    this.modo = 'talvez-um';
    return this;
  }
  single() {
    this.modo = 'um';
    return this;
  }

  executar() {
    const tabela = (this.banco.tabelas[this.tabela] ??= []);
    const casa = (linha) => this.filtros.every(({ f }) => f(linha));
    this.banco.log.push({
      tabela: this.tabela,
      op: this.op,
      filtros: this.filtros.map((f) => f.desc),
      valores: this.valores,
    });

    let resultado;
    if (this.op === 'insert') {
      const novas = this.valores.map((v) => ({ id: ++this.banco.seq, created_at: new Date().toISOString(), ...v }));
      for (const nova of novas) {
        for (const cols of UNICOS[this.tabela] ?? []) {
          const igual = (l) => cols.every((c) => String(l[c]) === String(nova[c]));
          if (tabela.some(igual) || novas.filter(igual).length > 1) {
            return { data: null, error: { code: '23505', message: 'duplicate key' } };
          }
        }
      }
      tabela.push(...novas);
      resultado = novas;
    } else if (this.op === 'update') {
      resultado = tabela.filter(casa);
      resultado.forEach((l) => Object.assign(l, this.valores));
    } else if (this.op === 'delete') {
      resultado = tabela.filter(casa);
      this.banco.tabelas[this.tabela] = tabela.filter((l) => !casa(l));
    } else {
      resultado = tabela.filter(casa);
      if (this.ordens.length) {
        resultado = [...resultado].sort((a, b) => {
          for (const { coluna, ascending } of this.ordens) {
            if (a[coluna] === b[coluna]) continue;
            return (a[coluna] > b[coluna] ? 1 : -1) * (ascending ? 1 : -1);
          }
          return 0;
        });
      }
      if (this.limite != null) resultado = resultado.slice(0, this.limite);
    }

    const devolve = this.op === 'select' || this.retornar;
    let data = devolve ? resultado.map((l) => projetar(l, this.colunas)) : null;
    if (this.modo !== 'lista') {
      if (data.length > 1) return { data: null, error: { code: 'PGRST116', message: 'várias linhas' } };
      if (this.modo === 'um' && data.length === 0)
        return { data: null, error: { code: 'PGRST116', message: 'nenhuma' } };
      data = data[0] ?? null;
    }
    return { data, error: null };
  }

  then(ok, erro) {
    return Promise.resolve()
      .then(() => this.executar())
      .then(ok, erro);
  }
}

/* ---------- Funções SQL (mesma regra da migration 004, em memória) ---------- */

const erroSql = (code) => ({ data: null, error: { code, message: code } });

const FUNCOES = {
  renomear_localidade(banco, { p_empresa: e, p_antigo: antigo, p_novo: novo }) {
    const t = banco.tabelas;
    if (antigo === novo) return { data: { interfaces: 0, objetos: 0, tarefas: 0 }, error: null };
    if ((t.localidades ?? []).some((l) => l.empresa === e && l.nome === novo)) return erroSql('IS409');
    const loc = (t.localidades ?? []).find((l) => l.empresa === e && l.nome === antigo);
    if (!loc) return erroSql('IS404');
    loc.nome = novo;
    t.interfaces = (t.interfaces ?? []).filter((i) => !(i.empresa === e && i.localidade === novo));
    t.objetos = (t.objetos ?? []).filter((o) => !(o.empresa === e && o.localidade === novo));
    const mover = (lista, dono) => {
      const alvo = lista.filter((x) => x[dono] === e && x.localidade === antigo);
      alvo.forEach((x) => (x.localidade = novo));
      return alvo.length;
    };
    return {
      data: {
        interfaces: mover(t.interfaces, 'empresa'),
        objetos: mover(t.objetos, 'empresa'),
        tarefas: mover(t.tasks ?? [], 'empresa_destino_uuid'),
      },
      error: null,
    };
  },

  excluir_localidade(banco, { p_empresa: e, p_nome: nome }) {
    const t = banco.tabelas;
    const tirar = (tabela, coluna) => {
      const antes = (t[tabela] ?? []).length;
      t[tabela] = (t[tabela] ?? []).filter((x) => !(x.empresa === e && x[coluna] === nome));
      return antes - t[tabela].length;
    };
    return {
      data: {
        interfaces: tirar('interfaces', 'localidade'),
        objetos: tirar('objetos', 'localidade'),
        localidades: tirar('localidades', 'nome'),
      },
      error: null,
    };
  },

  importar_config(banco, { p_empresa: e, p_localidade: loc, p_interfaces, p_objetos }) {
    const t = banco.tabelas;
    if (banco.falharImport) return erroSql('XX000');
    if (!(t.localidades ?? []).some((l) => l.empresa === e && l.nome === loc)) return erroSql('IS404');
    const daLocalidade = (x) => x.empresa === e && x.localidade === loc;
    const tarefaAberta = (o) =>
      o.origem === 'tarefa' &&
      (t.tasks ?? []).some((tk) => tk.id === o.tarefa_id && ['aberto', 'em_andamento'].includes(tk.status));

    t.interfaces = (t.interfaces ?? []).filter((i) => !daLocalidade(i));
    t.objetos = (t.objetos ?? []).filter((o) => !daLocalidade(o) || tarefaAberta(o));

    const nomesIf = [...new Set(p_interfaces.map((i) => i.nome).filter(Boolean))];
    for (const nome of nomesIf) t.interfaces.push({ id: ++banco.seq, nome, localidade: loc, empresa: e });

    const vistos = new Set();
    let objetos = 0;
    for (const o of p_objetos) {
      if (!o.nome || vistos.has(o.nome)) continue;
      vistos.add(o.nome);
      const existente = t.objetos.find((x) => daLocalidade(x) && x.nome === o.nome);
      const linha = { nome: o.nome, tipo: o.tipo, info: o.info, localidade: loc, empresa: e, origem: 'import' };
      if (existente) Object.assign(existente, linha, { tarefa_id: null });
      else t.objetos.push({ id: ++banco.seq, ...linha, tarefa_id: null });
      objetos++;
    }
    const mantidos = t.objetos.filter((x) => daLocalidade(x) && x.origem === 'tarefa').length;
    return {
      data: { interfaces: nomesIf.length, objetos, objetos_de_tarefa_mantidos: mantidos },
      error: null,
    };
  },

  contar_tarefas(banco, { p_empresa: e, p_papel: papel }) {
    const coluna = papel === 'pai' ? 'empresa_destino_uuid' : papel === 'filha' ? 'empresa_origem_uuid' : null;
    const totais = {};
    for (const tk of coluna ? (banco.tabelas.tasks ?? []).filter((x) => x[coluna] === e) : []) {
      totais[tk.status] = (totais[tk.status] ?? 0) + 1;
    }
    return { data: Object.entries(totais).map(([status, total]) => ({ status, total })), error: null };
  },
};

export function criarBancoFalso() {
  const banco = {
    tabelas: {},
    seq: 1000,
    log: [],
    falharImport: false,
    from: (tabela) => new Consulta(banco, tabela),
    rpc: (nome, args) => {
      banco.log.push({ rpc: nome, args });
      return Promise.resolve(FUNCOES[nome] ? FUNCOES[nome](banco, args) : erroSql('PGRST202'));
    },
    /** Substitui todo o conteúdo (cópia profunda das linhas). */
    reset(seed = {}) {
      banco.tabelas = structuredClone(seed);
      banco.log = [];
      banco.falharImport = false;
    },
    linhas: (tabela) => banco.tabelas[tabela] ?? [],
  };
  return banco;
}
