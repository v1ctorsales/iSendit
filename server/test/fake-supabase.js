/**
 * Supabase falso em memória, só para os testes. Implementa o pedaço do query builder que o
 * servidor usa: from().select/insert/update/delete + eq/is/in/ilike/gte/or/match/order/limit + maybeSingle/single,
 * e rpc() com as funções de supabase/migrations/004, 008, 009, 010 e 011 reescritas em JS
 * (com o `on delete set null` de localidades.filha_uuid, o `on delete cascade` de tarefa_mensagens.tarefa_id e o
 * trigger de numeração de tasks da 011).
 *
 * As funções SQL de verdade são testadas contra o banco (roteiro manual em docs/api.md); aqui o foco
 * é o servidor: o que ele manda, como traduz os erros e o isolamento entre empresas.
 */

/**
 * UNIQUE do banco (migration 002, o índice que já existia em objetos e o parcial da 010, `where nome_hash is not null`).
 * Uma coluna null na linha nova não colide (como no Postgres).
 */
const UNICOS = {
  localidades: [['empresa', 'nome']],
  objetos: [
    ['nome', 'empresa', 'localidade'],
    ['empresa', 'localidade', 'nome_hash'],
  ],
  cripto_chaves: [['kid']],
};

/**
 * FK `localidades.filha_uuid → empresas.uuid on delete set null` (migration 008): apagar uma Filha devolve as
 * localidades dela para a Pai, sem Filha. Rodado depois de todo delete que passa pelo banco falso.
 */
function cascata(banco) {
  const t = banco.tabelas;
  const empresas = new Set((t.empresas ?? []).map((e) => e.uuid));
  for (const l of t.localidades ?? []) if (l.filha_uuid && !empresas.has(l.filha_uuid)) l.filha_uuid = null;
  // 011: tarefa_mensagens.tarefa_id → tasks.id on delete cascade.
  if (t.tarefa_mensagens) {
    const tarefas = new Set((t.tasks ?? []).map((x) => x.id));
    t.tarefa_mensagens = t.tarefa_mensagens.filter((m) => tarefas.has(m.tarefa_id));
  }
}

/**
 * Trigger da 011 (`atribuir_numero_tarefa`): o próximo número da Administradora (contador por empresa_destino_uuid, que
 * só sobe). O contador começa no maior número já semeado para a empresa.
 */
function numerarTarefa(banco, linha) {
  if (linha.numero != null || linha.empresa_destino_uuid == null) return;
  const contadores = (banco.contadores ??= new Map());
  const empresa = String(linha.empresa_destino_uuid);
  if (!contadores.has(empresa)) {
    const maior = Math.max(
      0,
      ...(banco.tabelas.tasks ?? []).filter((x) => String(x.empresa_destino_uuid) === empresa).map((x) => x.numero ?? 0)
    );
    contadores.set(empresa, maior);
  }
  contadores.set(empresa, contadores.get(empresa) + 1);
  linha.numero = contadores.get(empresa);
}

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
  return compararLike(valor, padrao, 'is');
}

/** LIKE com `\` como escape, diferenciando maiúsculas. */
function like(valor, padrao) {
  return compararLike(valor, padrao, 's');
}

function compararLike(valor, padrao, flags) {
  let re = '';
  for (let i = 0; i < padrao.length; i++) {
    const c = padrao[i];
    if (c === '\\') re += padrao[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    else if (c === '%' || c === '*') re += '.*';
    else if (c === '_') re += '.';
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, flags).test(String(valor ?? ''));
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
    eq: (l) => l[coluna] != null && String(l[coluna]) === valor,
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
  lt(coluna, valor) {
    this.filtros.push({ desc: [coluna, 'lt', valor], f: (l) => l[coluna] != null && l[coluna] < valor });
    return this;
  }
  gt(coluna, valor) {
    this.filtros.push({ desc: [coluna, 'gt', valor], f: (l) => l[coluna] != null && l[coluna] > valor });
    return this;
  }
  /** LIKE com `\` como escape, diferenciando maiúsculas. */
  like(coluna, padrao) {
    this.filtros.push({ desc: [coluna, 'like', padrao], f: (l) => l[coluna] != null && like(l[coluna], padrao) });
    return this;
  }
  /** Só `not(coluna, 'like', padrão)` (o script de cripto usa). Null não casa, como no SQL. */
  not(coluna, op, padrao) {
    if (op !== 'like') throw new Error(`not.${op} não implementado no banco falso`);
    this.filtros.push({ desc: [coluna, 'not.like', padrao], f: (l) => l[coluna] != null && !like(l[coluna], padrao) });
    return this;
  }
  /** Só `is(coluna, null)` (o servidor não usa outro). */
  is(coluna, valor) {
    this.filtros.push({ desc: [coluna, 'is', valor], f: (l) => (l[coluna] ?? null) === valor });
    return this;
  }
  ilike(coluna, padrao) {
    this.filtros.push({ desc: [coluna, 'ilike', padrao], f: (l) => ilike(l[coluna], padrao) });
    return this;
  }
  gte(coluna, valor) {
    this.filtros.push({
      desc: [coluna, 'gte', valor],
      f: (l) => l[coluna] != null && new Date(l[coluna]).getTime() >= new Date(valor).getTime(),
    });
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
    // Ler uma tabela que não existe não a cria (o script de cripto compara o banco inteiro antes e depois).
    const tabela =
      this.op === 'insert' ? (this.banco.tabelas[this.tabela] ??= []) : (this.banco.tabelas[this.tabela] ?? []);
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
      if (this.tabela === 'tasks') for (const nova of novas) numerarTarefa(this.banco, nova);
      for (const nova of novas) {
        for (const cols of UNICOS[this.tabela] ?? []) {
          if (cols.some((c) => nova[c] == null)) continue;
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
      if (this.banco.tabelas[this.tabela]) this.banco.tabelas[this.tabela] = tabela.filter((l) => !casa(l));
      cascata(this.banco);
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

/** Status em que o objeto criado pela tarefa sobrevive ao import (011: também aguardando_cliente). */
const STATUS_ABERTOS = ['aberto', 'em_andamento', 'aguardando_cliente'];
const STATUS_VALIDOS = ['aberto', 'em_andamento', 'aguardando_cliente', 'concluido', 'cancelado'];

/** Evento novo em tarefa_mensagens (o CHECK da 011: texto só cifrado). Devolve a linha sem autor_uuid. */
function inserirEvento(banco, linha) {
  if (linha.texto != null && !String(linha.texto).startsWith('enc:v'))
    throw new Error('texto puro em tarefa_mensagens');
  const evento = {
    id: ++banco.seq,
    created_at: new Date().toISOString(),
    texto: null,
    status_anterior: null,
    status_novo: null,
    automatico: false,
    ...linha,
  };
  (banco.tabelas.tarefa_mensagens ??= []).push(evento);
  const { autor_uuid: _a, ...semAutor } = evento;
  return semAutor;
}

const tarefaDoPapel = (banco, empresa, papel, id) =>
  (banco.tabelas.tasks ?? []).find(
    (x) =>
      x.id === Number(id) &&
      String(papel === 'pai' ? x.empresa_destino_uuid : x.empresa_origem_uuid) === String(empresa)
  );

/** A Filha é obrigatória e tem que ser Filha (destinataria não true) da Pai (008). */
const ehFilhaDa = (banco, pai, filha) =>
  Boolean(filha) &&
  (banco.tabelas.empresas ?? []).some((e) => e.uuid === filha && e.empresaPai_uuid === pai && e.destinataria !== true);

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
    const data = {
      interfaces: tirar('interfaces', 'localidade'),
      objetos: tirar('objetos', 'localidade'),
      localidades: tirar('localidades', 'nome'),
    };
    cascata(banco);
    return { data, error: null };
  },

  importar_config(banco, { p_empresa: e, p_localidade: loc, p_interfaces, p_objetos }) {
    const t = banco.tabelas;
    if (banco.falharImport) return erroSql('XX000');
    if (!(t.localidades ?? []).some((l) => l.empresa === e && l.nome === loc)) return erroSql('IS404');
    const daLocalidade = (x) => x.empresa === e && x.localidade === loc;
    const tarefaAberta = (o) =>
      o.origem === 'tarefa' &&
      (t.tasks ?? []).some((tk) => tk.id === o.tarefa_id && STATUS_ABERTOS.includes(tk.status));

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

  criar_localidade(banco, { p_pai: pai, p_nome: nome, p_filha: filha }) {
    const t = banco.tabelas;
    if (!ehFilhaDa(banco, pai, filha)) return erroSql('IS422');
    if ((t.localidades ?? []).some((l) => l.empresa === pai && l.nome === nome)) return erroSql('IS409');
    const id = ++banco.seq;
    (t.localidades ??= []).push({ id, created_at: new Date().toISOString(), nome, empresa: pai, filha_uuid: filha });
    return { data: { id, nome, filha_uuid: filha }, error: null };
  },

  /** Uma transação: qualquer erro (404, 409, 422) não muda nada (nem o nome nem a Filha). */
  atualizar_localidade(banco, { p_pai: pai, p_nome: nome, p_novo_nome: novo, p_filha: filha }) {
    const loc = (banco.tabelas.localidades ?? []).find((l) => l.empresa === pai && l.nome === nome);
    if (!loc) return erroSql('IS404');
    if (!ehFilhaDa(banco, pai, filha)) return erroSql('IS422');
    const anterior = loc.filha_uuid ?? null;
    let total = { interfaces: 0, objetos: 0, tarefas: 0 };
    if (novo != null && novo !== nome) {
      const r = FUNCOES.renomear_localidade(banco, { p_empresa: pai, p_antigo: nome, p_novo: novo });
      if (r.error) return r;
      total = r.data;
    }
    loc.filha_uuid = filha;
    return { data: { nome: novo ?? nome, filha_uuid: filha, filha_anterior: anterior, ...total }, error: null };
  },

  /** 009: Administradora existe; e-mail livre em qualquer empresa (sem diferenciar maiúsculas); conta pendente. */
  criar_cliente(banco, { p_pai: pai, p_nome: nome, p_email: emailBruto, p_idioma: idioma, p_senha_hash: senha }) {
    const t = banco.tabelas;
    const email = String(emailBruto).trim().toLowerCase();
    if (!(t.empresas ?? []).some((e) => e.uuid === pai && e.destinataria === true)) return erroSql('IS404');
    if (
      (t.empresas ?? []).some(
        (e) =>
          String(e.email ?? '')
            .trim()
            .toLowerCase() === email
      )
    )
      return erroSql('IS409');
    const uuid = crypto.randomUUID();
    t.empresas.push({
      id: ++banco.seq,
      created_at: new Date().toISOString(),
      uuid,
      nome,
      email,
      destinataria: false,
      empresaPai_uuid: pai,
      senha,
      idioma,
      convite_pendente: true,
      convite_enviado_em: null,
      isDemo: false,
    });
    return { data: { uuid, nome, email }, error: null };
  },

  /** 009: numa transação; com p_excluir_localidades, chama excluir_localidade para cada localidade do cliente. */
  excluir_cliente(banco, { p_pai: pai, p_cliente: cliente, p_excluir_localidades: excluirLocs }) {
    const t = banco.tabelas;
    if (!(t.empresas ?? []).some((e) => e.uuid === cliente && e.empresaPai_uuid === pai && e.destinataria !== true)) {
      return erroSql('IS404');
    }
    const dele = (t.localidades ?? []).filter((l) => l.empresa === pai && l.filha_uuid === cliente);
    const total = { localidades_excluidas: 0, localidades_sem_cliente: 0, interfaces: 0, objetos: 0 };
    if (excluirLocs) {
      for (const l of dele) {
        const r = FUNCOES.excluir_localidade(banco, { p_empresa: pai, p_nome: l.nome }).data;
        total.localidades_excluidas += r.localidades;
        total.interfaces += r.interfaces;
        total.objetos += r.objetos;
      }
    } else {
      total.localidades_sem_cliente = dele.length;
    }
    t.empresas = t.empresas.filter((e) => e.uuid !== cliente);
    cascata(banco);
    return { data: total, error: null };
  },

  /** 010: como criar_cliente, mas com o e-mail já cifrado e o índice cego; a unicidade é pelo hash. */
  criar_cliente_cifrado(
    banco,
    { p_pai: pai, p_nome: nome, p_email_cifrado: email, p_email_hash: hash, p_idioma, p_senha_hash }
  ) {
    const t = banco.tabelas;
    if (!(t.empresas ?? []).some((e) => e.uuid === pai && e.destinataria === true)) return erroSql('IS404');
    if (!hash || (t.empresas ?? []).some((e) => e.email_hash === hash)) return erroSql('IS409');
    const uuid = crypto.randomUUID();
    t.empresas.push({
      id: ++banco.seq,
      created_at: new Date().toISOString(),
      uuid,
      nome,
      email,
      email_hash: hash,
      destinataria: false,
      empresaPai_uuid: pai,
      senha: p_senha_hash,
      idioma: p_idioma,
      convite_pendente: true,
      convite_enviado_em: null,
      isDemo: false,
    });
    return { data: { uuid, nome }, error: null };
  },

  /**
   * 010: como importar_config, com objetos `{ nome, nome_hash, tipo, info }` (nome e info cifrados). Deduplica e faz o
   * upsert pelo hash: um objeto de tarefa mantido com o mesmo hash é substituído pelo do config.
   */
  importar_config_cifrado(banco, { p_empresa: e, p_localidade: loc, p_interfaces, p_objetos }) {
    const t = banco.tabelas;
    if (banco.falharImport) return erroSql('XX000');
    if (!(t.localidades ?? []).some((l) => l.empresa === e && l.nome === loc)) return erroSql('IS404');
    const daLocalidade = (x) => x.empresa === e && x.localidade === loc;
    const tarefaAberta = (o) =>
      o.origem === 'tarefa' &&
      (t.tasks ?? []).some((tk) => tk.id === o.tarefa_id && STATUS_ABERTOS.includes(tk.status));

    t.interfaces = (t.interfaces ?? []).filter((i) => !daLocalidade(i));
    t.objetos = (t.objetos ?? []).filter((o) => !daLocalidade(o) || tarefaAberta(o));

    const nomesIf = [...new Set(p_interfaces.map((i) => i.nome).filter(Boolean))];
    for (const nome of nomesIf) t.interfaces.push({ id: ++banco.seq, nome, localidade: loc, empresa: e });

    const vistos = new Set();
    let objetos = 0;
    for (const o of p_objetos) {
      if (!o.nome || !o.nome_hash || vistos.has(o.nome_hash)) continue;
      vistos.add(o.nome_hash);
      const existente = t.objetos.find((x) => daLocalidade(x) && x.nome_hash === o.nome_hash);
      const linha = {
        nome: o.nome,
        nome_hash: o.nome_hash,
        tipo: o.tipo,
        info: o.info,
        localidade: loc,
        empresa: e,
        origem: 'import',
      };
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

  /** 011: status + evento (+ remoção dos objetos ao cancelar) numa transação. */
  mudar_status_tarefa(banco, { p_empresa: e, p_tarefa: id, p_status: status, p_texto }) {
    const texto = p_texto || null;
    if (!STATUS_VALIDOS.includes(status)) return erroSql('IS422');
    const tarefa = tarefaDoPapel(banco, e, 'pai', id);
    if (!tarefa) return erroSql('IS404');
    const anterior = tarefa.status;
    let evento = null;
    let mudou = false;
    if (anterior === status) {
      if (!texto) return { data: { mudou: false, anterior, status, numero: tarefa.numero, evento: null }, error: null };
      evento = inserirEvento(banco, {
        tarefa_id: tarefa.id,
        autor_papel: 'pai',
        autor_uuid: e,
        tipo: 'mensagem',
        texto,
      });
    } else {
      if (status === 'aguardando_cliente' && !texto) return erroSql('IS422');
      tarefa.status = status;
      mudou = true;
      evento = inserirEvento(banco, {
        tarefa_id: tarefa.id,
        autor_papel: 'pai',
        autor_uuid: e,
        tipo: 'status',
        texto,
        status_anterior: anterior,
        status_novo: status,
      });
      if (status === 'cancelado') {
        banco.tabelas.objetos = (banco.tabelas.objetos ?? []).filter(
          (o) => !(o.origem === 'tarefa' && o.tarefa_id === tarefa.id && o.empresa === e)
        );
      }
    }
    if (texto) {
      Object.assign(tarefa, {
        ultima_msg_em: evento.created_at,
        ultima_msg_papel: 'pai',
        lida_pai_em: evento.created_at,
      });
    }
    return { data: { mudou, anterior, status, numero: tarefa.numero, evento }, error: null };
  },

  /** 011: mensagem; o Cliente respondendo aguardando_cliente volta o chamado para em_andamento. */
  enviar_mensagem_tarefa(banco, { p_empresa: e, p_papel: papel, p_tarefa: id, p_texto: texto }) {
    if (!['pai', 'filha'].includes(papel) || !texto) return erroSql('IS422');
    const tarefa = tarefaDoPapel(banco, e, papel, id);
    if (!tarefa) return erroSql('IS404');
    const mensagem = inserirEvento(banco, {
      tarefa_id: tarefa.id,
      autor_papel: papel,
      autor_uuid: e,
      tipo: 'mensagem',
      texto,
    });
    let statusMudou = false;
    if (papel === 'filha' && tarefa.status === 'aguardando_cliente') {
      tarefa.status = 'em_andamento';
      inserirEvento(banco, {
        tarefa_id: tarefa.id,
        autor_papel: 'filha',
        autor_uuid: e,
        tipo: 'status',
        status_anterior: 'aguardando_cliente',
        status_novo: 'em_andamento',
        automatico: true,
      });
      statusMudou = true;
    }
    Object.assign(tarefa, {
      ultima_msg_em: mensagem.created_at,
      ultima_msg_papel: papel,
      [`lida_${papel}_em`]: mensagem.created_at,
    });
    return { data: { mensagem, status_mudou: statusMudou, status: tarefa.status, numero: tarefa.numero }, error: null };
  },

  marcar_conversa_lida(banco, { p_empresa: e, p_papel: papel, p_tarefa: id }) {
    if (!['pai', 'filha'].includes(papel)) return erroSql('IS422');
    const tarefa = tarefaDoPapel(banco, e, papel, id);
    if (!tarefa) return erroSql('IS404');
    // Um instante depois da última mensagem (no banco é now(), sempre depois dela).
    tarefa[`lida_${papel}_em`] = new Date(Date.now() + 1).toISOString();
    return { data: null, error: null };
  },

  /** 011: no banco falso o intervalo é sempre de 10 minutos (o servidor só usa esse). */
  reservar_aviso_tarefa(banco, { p_tarefa: id, p_destino: destino, p_forcar: forcar }) {
    if (!['pai', 'filha'].includes(destino)) return erroSql('IS422');
    const tarefa = (banco.tabelas.tasks ?? []).find((x) => x.id === Number(id));
    if (!tarefa) return { data: false, error: null };
    const coluna = `aviso_${destino}_em`;
    const ultimo = tarefa[coluna] ? new Date(tarefa[coluna]).getTime() : null;
    if (!forcar && ultimo !== null && ultimo >= Date.now() - 10 * 60 * 1000) return { data: false, error: null };
    tarefa[coluna] = new Date().toISOString();
    return { data: true, error: null };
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
      banco.contadores = new Map();
    },
    linhas: (tabela) => banco.tabelas[tabela] ?? [],
  };
  return banco;
}
