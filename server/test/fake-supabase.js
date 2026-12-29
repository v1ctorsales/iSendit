/**
 * Supabase falso em memória, só para os testes. Implementa o pedaço do query builder que o
 * servidor usa: from().select/insert/update/delete + eq/is/in/ilike/gte/or/match/order/limit + maybeSingle/single,
 * e rpc() com as funções de supabase/migrations/004, 008, 009, 010, 011, 012, 013 e 022 reescritas em JS
 * (com o `on delete set null` de localidades.filha_uuid, o `on delete cascade` de tarefa_mensagens.tarefa_id, o
 * trigger de numeração de tasks da 011 e, da 012, o cascade de usuarios.empresa_uuid, os set null de autor_usuario /
 * convidado_por, o unique de usuarios.email_hash, um proprietário por empresa e o CHECK do e-mail cifrado).
 *
 * As funções SQL de verdade são testadas contra o banco (roteiro manual em docs/api.md); aqui o foco
 * é o servidor: o que ele manda, como traduz os erros e o isolamento entre empresas.
 */

import { CATEGORIAS, espacoDe } from '../fortios/inventario.js';

/**
 * UNIQUE do banco (migration 002, o índice que já existia em objetos e o parcial da 016 por espaço de nomes, que
 * substituiu o da 010; `where nome_hash is not null`). Uma coluna null na linha nova não colide (como no Postgres).
 */
const UNICOS = {
  localidades: [['empresa', 'nome']],
  objetos: [
    ['nome', 'empresa', 'localidade'],
    ['empresa', 'localidade', 'espaco', 'nome_hash'],
  ],
  cripto_chaves: [['kid']],
  usuarios: [['id'], ['email_hash']],
  ia_apelidos: [['localidade_id', 'tipo', 'termo_hash']],
};

/**
 * CHECKs e índices parciais que o UNICOS não cobre (012): e-mail de usuário só cifrado; um proprietário por empresa;
 * proprietário sempre admin. Devolve o código do erro do Postgres ou null.
 */
function violacao(tabela, nova, todas) {
  if (tabela === 'interfaces') return violacaoDeInterface(nova, todas);
  // 025: CHECKs de valor cifrado.
  if (tabela === 'ia_conversas') return cifradoOuVazio(nova.conteudo) ? null : '23514';
  if (tabela === 'ia_apelidos')
    return nova.termo && nova.alvo && [nova.termo, nova.alvo].every(cifradoOuVazio) ? null : '23514';
  if (tabela !== 'usuarios') return null;
  if (!String(nova.email ?? '').startsWith('enc:v')) return '23514';
  if (!['admin', 'analista'].includes(nova.perfil ?? 'analista')) return '23514';
  if (nova.dono && nova.perfil !== 'admin') return '23514';
  if (nova.dono && todas.some((u) => u !== nova && u.dono && String(u.empresa_uuid) === String(nova.empresa_uuid))) {
    return '23505';
  }
  return null;
}

const TIPOS_DE_INTERFACE = ['interface', 'zona', 'sdwan', 'vpn'];
const cifradoOuVazio = (v) => v == null || v === '' || String(v).startsWith('enc:v');

/** 024: CHECKs de tipo, origem e valor cifrado, e o único parcial dos túneis de chamado (sem diferenciar maiúsculas). */
function violacaoDeInterface(nova, todas) {
  if (!TIPOS_DE_INTERFACE.includes(nova.tipo) || !['import', 'tarefa'].includes(nova.origem)) return '23514';
  if (![nova.membros, nova.detalhes].every(cifradoOuVazio)) return '23514';
  const igual = (i) =>
    i !== nova &&
    i.origem === 'tarefa' &&
    i.empresa === nova.empresa &&
    i.localidade === nova.localidade &&
    i.nome.toLowerCase() === nova.nome.toLowerCase();
  return nova.origem === 'tarefa' && todas.some(igual) ? '23505' : null;
}

/** 024: cancelar tira do inventário tudo o que o chamado criou, os objetos e o túnel, na empresa dona. */
function removerDoInventario(banco, tarefa) {
  const dona = String(tarefa.empresa_destino_uuid);
  for (const tabela of ['objetos', 'interfaces']) {
    banco.tabelas[tabela] = (banco.tabelas[tabela] ?? []).filter(
      (x) => !(x.origem === 'tarefa' && x.tarefa_id === tarefa.id && x.empresa === dona)
    );
  }
}

/** Coluna gerada `objetos.espaco` (016): calculada da categoria, também nas linhas semeadas sem ela. */
const valorDaColuna = (tabela, linha, coluna) =>
  tabela === 'objetos' && coluna === 'espaco' ? espacoDe(linha.categoria) : linha[coluna];

/** Valores padrão das colunas novas da 016 (objetos.categoria, interfaces.tipo/membros) e da 024 (interfaces). */
const PADROES = {
  objetos: { categoria: 'endereco' },
  interfaces: { tipo: 'interface', membros: null, detalhes: null, origem: 'import', tarefa_id: null },
  // 025.
  ia_conversas: {
    conteudo: null,
    mensagens: 0,
    tokens_entrada: 0,
    tokens_saida: 0,
    tarefa_id: null,
    encerrada_em: null,
  },
};
/** Tabelas com id uuid gerado pelo banco. */
const COM_UUID = new Set(['usuarios', 'ia_conversas']);

/** Valores padrão das colunas de usuarios (012). */
const PADRAO_USUARIO = {
  nome: null,
  perfil: 'analista',
  dono: false,
  convite_pendente: false,
  convite_enviado_em: null,
  convidado_por: null,
  idioma: null,
  email_mensagens: true,
  email_tarefas: true,
  sessao_versao: 1,
  ultimo_acesso_em: null,
  // 022 (verificação em duas etapas).
  mfa_segredo: null,
  mfa_ativado_em: null,
  mfa_ultimo_passo: null,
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
    // 017: tarefa_mensagens.dependencia_tarefa_id → tasks.id on delete set null.
    for (const m of t.tarefa_mensagens) {
      if (m.dependencia_tarefa_id != null && !tarefas.has(m.dependencia_tarefa_id)) m.dependencia_tarefa_id = null;
    }
  }
  // 017: tarefa_dependencias.tarefa_id → tasks.id on delete cascade (o depende_de é restrict: ver executar()).
  if (t.tarefa_dependencias) {
    const tarefas = new Set((t.tasks ?? []).map((x) => x.id));
    t.tarefa_dependencias = t.tarefa_dependencias.filter((d) => tarefas.has(d.tarefa_id));
  }
  // 024: interfaces.tarefa_id → tasks.id on delete set null.
  const chamados = new Set((t.tasks ?? []).map((x) => x.id));
  for (const i of t.interfaces ?? []) if (i.tarefa_id != null && !chamados.has(i.tarefa_id)) i.tarefa_id = null;
  // 012: usuarios.empresa_uuid → empresas.uuid on delete cascade; autor_usuario e convidado_por → set null.
  if (t.usuarios) {
    t.usuarios = t.usuarios.filter((u) => empresas.has(u.empresa_uuid));
    const usuarios = new Set(t.usuarios.map((u) => String(u.id)));
    const anular = (linha, coluna) => {
      if (linha[coluna] != null && !usuarios.has(String(linha[coluna]))) linha[coluna] = null;
    };
    for (const u of t.usuarios) anular(u, 'convidado_por');
    // 025: empresas.ia_ativada_por → usuarios(id) on delete set null.
    for (const e of t.empresas ?? []) anular(e, 'ia_ativada_por');
    for (const x of t.tasks ?? []) anular(x, 'autor_usuario');
    // 015: tasks.responsavel_usuario → usuarios(id) on delete set null.
    for (const x of t.tasks ?? []) anular(x, 'responsavel_usuario');
    for (const m of t.tarefa_mensagens ?? []) anular(m, 'autor_usuario');
    // 022: códigos de recuperação e eventos de segurança → usuarios(id) on delete cascade.
    for (const nome of ['usuario_mfa_codigos', 'eventos_seguranca']) {
      if (t[nome]) t[nome] = t[nome].filter((x) => usuarios.has(String(x.usuario_id)));
    }
  }
}

/**
 * Trigger da 011 (`atribuir_numero_tarefa`): o próximo número da Administradora (contador por empresa_destino_uuid, que
 * só sobe). O contador começa no maior número já semeado para a empresa.
 */
function numerarTarefa(banco, linha) {
  if (linha.numero != null || linha.empresa_destino_uuid == null) return;
  linha.numero = proximoNumero(banco, linha.empresa_destino_uuid);
}

/** Contador da Administradora (`tarefas_numeracao.ultimo`), começando no maior número já semeado para a empresa. */
function ultimoNumero(banco, empresaUuid) {
  const contadores = (banco.contadores ??= new Map());
  const empresa = String(empresaUuid);
  if (!contadores.has(empresa)) {
    const maior = Math.max(
      0,
      ...(banco.tabelas.tasks ?? []).filter((x) => String(x.empresa_destino_uuid) === empresa).map((x) => x.numero ?? 0)
    );
    contadores.set(empresa, maior);
  }
  return contadores.get(empresa);
}

/** O upsert do trigger e de `reservar_numero_chamado` (020): o contador sobe e o número novo volta. */
function proximoNumero(banco, empresaUuid) {
  const proximo = ultimoNumero(banco, empresaUuid) + 1;
  banco.contadores.set(String(empresaUuid), proximo);
  return proximo;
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
    is: (l) => (valor === 'null' ? (l[coluna] ?? null) === null : String(l[coluna]) === valor),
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

  /** `{ count: 'exact', head: true }`: só a contagem (`count`), sem linhas. */
  select(colunas = '*', { count, head } = {}) {
    if (count) this.contar = true;
    if (head) this.semLinhas = true;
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
  /** Só `{ onConflict, ignoreDuplicates: true }` (on conflict do nothing), o que o script de migração usa. */
  upsert(linhas, { onConflict, ignoreDuplicates } = {}) {
    if (!ignoreDuplicates || !onConflict) throw new Error('upsert só com ignoreDuplicates no banco falso');
    this.op = 'insert';
    this.ignorarConflito = onConflict;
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
      let novas = this.valores.map((v) => ({
        id: COM_UUID.has(this.tabela) ? crypto.randomUUID() : ++this.banco.seq,
        created_at: new Date().toISOString(),
        ...(this.tabela === 'usuarios' ? PADRAO_USUARIO : {}),
        ...(PADROES[this.tabela] ?? {}),
        ...v,
      }));
      if (this.ignorarConflito) {
        const c = this.ignorarConflito;
        novas = novas.filter((n) => !tabela.some((l) => String(l[c]) === String(n[c])));
      }
      if (this.tabela === 'tasks') for (const nova of novas) numerarTarefa(this.banco, nova);
      for (const nova of novas) {
        const codigo = violacao(this.tabela, nova, [...tabela, ...novas]);
        if (codigo) return { data: null, error: { code: codigo, message: 'violação' } };
        for (const cols of UNICOS[this.tabela] ?? []) {
          const valor = (l, c) => valorDaColuna(this.tabela, l, c);
          if (cols.some((c) => valor(nova, c) == null)) continue;
          const igual = (l) => cols.every((c) => String(valor(l, c)) === String(valor(nova, c)));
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
      // 017: tarefa_dependencias.depende_de → tasks.id on delete restrict (o próprio dependente apagado junto não conta).
      if (this.tabela === 'tasks') {
        const apagadas = new Set(resultado.map((l) => l.id));
        const presa = (this.banco.tabelas.tarefa_dependencias ?? []).some(
          (d) => apagadas.has(d.depende_de) && !apagadas.has(d.tarefa_id)
        );
        if (presa) return { data: null, error: { code: '23503', message: 'foreign key violation' } };
      }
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

    if (this.op === 'select' && this.contar) {
      return {
        data: this.semLinhas ? null : resultado.map((l) => projetar(l, this.colunas)),
        count: resultado.length,
        error: null,
      };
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
    autor_usuario: null,
    autor_nome: null,
    ...linha,
  };
  (banco.tabelas.tarefa_mensagens ??= []).push(evento);
  const { autor_uuid: _a, ...semAutor } = evento;
  return semAutor;
}

/** Tipos de chamado de objeto por espaço de nomes (religação da 018). */
const TIPOS_POR_ESPACO = {
  endereco: ['ip', 'fqdn', 'mac', 'addressGroup', 'vip'],
  servico: ['servico', 'grupoServico'],
  ippool: ['ippool'],
};

/** Chamados que dependem de `id` (tarefa_dependencias.depende_de = id). */
const dependentesDe = (banco, id) => {
  const ids = new Set(
    (banco.tabelas.tarefa_dependencias ?? []).filter((d) => d.depende_de === id).map((d) => d.tarefa_id)
  );
  return (banco.tabelas.tasks ?? []).filter((x) => ids.has(x.id));
};

/** Dependências de `id` cujo chamado não está concluído. */
const dependenciasPendentes = (banco, id) => {
  const ids = new Set(
    (banco.tabelas.tarefa_dependencias ?? []).filter((d) => d.tarefa_id === id).map((d) => d.depende_de)
  );
  return (banco.tabelas.tasks ?? []).filter((x) => ids.has(x.id) && x.status !== 'concluido');
};

/**
 * 021: dependentes_em_cascata. A cadeia de dependentes abertos/em andamento/aguardando de `id` (concluído e cancelado
 * param), sem repetição; `via` = o chamado da cadeia (ou `id`) do qual cada um depende direto, o de menor número.
 */
function dependentesEmCascata(banco, id) {
  const tarefas = banco.tabelas.tasks ?? [];
  const deps = banco.tabelas.tarefa_dependencias ?? [];
  const naCadeia = new Set();
  let fronteira = [Number(id)];
  while (fronteira.length) {
    const proxima = [];
    for (const atual of fronteira) {
      for (const d of deps.filter((x) => x.depende_de === atual)) {
        const t = tarefas.find((x) => x.id === d.tarefa_id);
        if (!t || !STATUS_ABERTOS.includes(t.status) || naCadeia.has(t.id) || t.id === Number(id)) continue;
        naCadeia.add(t.id);
        proxima.push(t.id);
      }
    }
    fronteira = proxima;
  }
  const porNumero = (a, b) => (a.numero ?? Infinity) - (b.numero ?? Infinity) || a.id - b.id;
  return tarefas
    .filter((t) => naCadeia.has(t.id))
    .map((t) => {
      const candidatas = deps
        .filter((d) => d.tarefa_id === t.id && (d.depende_de === Number(id) || naCadeia.has(d.depende_de)))
        .map((d) => tarefas.find((x) => x.id === d.depende_de))
        .filter(Boolean)
        .sort(porNumero);
      return {
        id: t.id,
        numero: t.numero ?? null,
        nome: t.nome,
        type: t.type,
        status: t.status,
        via: candidatas[0]?.id ?? null,
      };
    })
    .sort(porNumero);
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

/** CHECK de eventos_seguranca.tipo (022). */
const TIPOS_EVENTO_SEGURANCA = [
  'login',
  'senha_alterada',
  'senha_redefinida',
  'sessoes_encerradas',
  'mfa_ativada',
  'mfa_desativada',
  'mfa_desativada_admin',
  'mfa_codigo_recuperacao',
  'mfa_codigos_novos',
  'mfa_bloqueio',
];

/** Apaga os códigos de recuperação da pessoa e grava os novos (022). */
function trocarCodigosMfa(banco, id, hashes) {
  const t = banco.tabelas;
  t.usuario_mfa_codigos = (t.usuario_mfa_codigos ?? []).filter((c) => String(c.usuario_id) !== String(id));
  for (const codigo_hash of hashes ?? []) {
    t.usuario_mfa_codigos.push({
      id: ++banco.seq,
      usuario_id: id,
      codigo_hash,
      usado_em: null,
      created_at: new Date().toISOString(),
    });
  }
}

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

  /**
   * 016: como importar_config_cifrado, com `tipo`/`membros` (cifrado) das interfaces, `categoria` dos objetos (dedup e
   * upsert por espaço + hash) e, na localidade, `regras_nomes` (cifrado) e `importado_em`. Os CHECKs de valor cifrado
   * e de categoria da 016 também valem aqui.
   */
  importar_config_t0(banco, args) {
    return importarT0OuT1(banco, args);
  },

  /** 017: a importar_config_t0 + `ngfw_modo` na localidade (CHECK profile-based | policy-based). */
  importar_config_t1(banco, args) {
    if (args.p_ngfw_modo && !['profile-based', 'policy-based'].includes(args.p_ngfw_modo)) return erroSql('23514');
    return importarT0OuT1(banco, { ...args, t1: true });
  },

  /** 023: a importar_config_t1 + `central_nat` (true | false | null, sempre o que recebeu). */
  importar_config_nat(banco, args) {
    const r = FUNCOES.importar_config_t1(banco, args);
    if (r.error) return r;
    const { p_empresa: e, p_localidade: loc } = args;
    banco.tabelas.localidades.find((l) => l.empresa === e && l.nome === loc).central_nat = args.p_central_nat ?? null;
    return r;
  },

  /**
   * 024: a importar_config_nat + `detalhes` das zonas SD-WAN e `vpn_nomes` (cifrados). O túnel de um chamado ainda não
   * concluído fica, a não ser que o arquivo já o traga (sem o alias e sem diferenciar maiúsculas).
   */
  importar_config_vpn(banco, args) {
    if (!cifradoOuVazio(args.p_vpn_nomes)) return erroSql('23514');
    const r = FUNCOES.importar_config_nat(banco, { ...args, vpn: true });
    if (r.error) return r;
    const { p_empresa: e, p_localidade: loc } = args;
    banco.tabelas.localidades.find((l) => l.empresa === e && l.nome === loc).vpn_nomes = args.p_vpn_nomes || null;
    return r;
  },

  /** 011: status + evento (+ remoção dos objetos ao cancelar) numa transação. */
  mudar_status_tarefa(banco, args) {
    return FUNCOES.mudar_status_chamado(banco, { ...args, p_papel: 'pai' });
  },

  /** 014: a de cima com o papel de quem muda (o cliente não pede aguardando_cliente; cancelar limpa a Administradora). */
  mudar_status_chamado(
    banco,
    { p_empresa: e, p_papel: papel, p_tarefa: id, p_status: status, p_texto, p_usuario, p_autor_nome }
  ) {
    const quem = { autor_usuario: p_usuario ?? null, autor_nome: p_autor_nome ?? null };
    const texto = p_texto || null;
    if (!['pai', 'filha'].includes(papel)) return erroSql('IS422');
    if (!STATUS_VALIDOS.includes(status)) return erroSql('IS422');
    const tarefa = tarefaDoPapel(banco, e, papel, id);
    if (!tarefa) return erroSql('IS404');
    const anterior = tarefa.status;
    let evento = null;
    let mudou = false;
    const desbloqueados = [];
    const afetados = []; // 021: sempre vazio (a chave continua no retorno)
    const canceladosEmCascata = [];
    if (anterior === status) {
      if (!texto) {
        return {
          data: {
            mudou: false,
            anterior,
            status,
            numero: tarefa.numero,
            evento: null,
            desbloqueados,
            afetados,
            cancelados_em_cascata: canceladosEmCascata,
          },
          error: null,
        };
      }
      evento = inserirEvento(banco, {
        tarefa_id: tarefa.id,
        autor_papel: papel,
        autor_uuid: e,
        tipo: 'mensagem',
        texto,
        ...quem,
      });
    } else {
      if (papel === 'filha' && status === 'aguardando_cliente') return erroSql('IS422');
      if (status === 'aguardando_cliente' && !texto) return erroSql('IS422');
      // 018: concluir com dependência não concluída (inclusive cancelada) = IS409.
      if (status === 'concluido' && dependenciasPendentes(banco, tarefa.id).length) return erroSql('IS409');
      tarefa.status = status;
      mudou = true;
      evento = inserirEvento(banco, {
        tarefa_id: tarefa.id,
        autor_papel: papel,
        autor_uuid: e,
        tipo: 'status',
        texto,
        status_anterior: anterior,
        status_novo: status,
        ...quem,
      });
      if (status === 'cancelado' && tarefa.empresa_destino_uuid) removerDoInventario(banco, tarefa);
      const quemEvento = { autor_papel: papel, autor_uuid: e, automatico: true, ...quem };
      // 018: concluído → desbloqueia quem ficou sem dependência pendente.
      if (status === 'concluido') {
        for (const dep of dependentesDe(banco, tarefa.id)) {
          if (!STATUS_ABERTOS.includes(dep.status) || dependenciasPendentes(banco, dep.id).length) continue;
          inserirEvento(banco, {
            tarefa_id: dep.id,
            tipo: 'dependencia',
            evento: 'desbloqueada',
            dependencia_tarefa_id: tarefa.id,
            ...quemEvento,
          });
          desbloqueados.push({
            id: dep.id,
            numero: dep.numero,
            nome: dep.nome,
            responsavel_usuario: dep.responsavel_usuario ?? null,
            empresa_destino_uuid: dep.empresa_destino_uuid,
          });
        }
      }
      // 021: cancelado → cancela em cascata quem dependia dele (direta ou indiretamente) e ainda não foi concluído.
      if (status === 'cancelado') {
        for (const item of dependentesEmCascata(banco, tarefa.id).sort((a, b) => a.id - b.id)) {
          const dep = (banco.tabelas.tasks ?? []).find((x) => x.id === item.id);
          if (!STATUS_ABERTOS.includes(dep.status)) continue;
          const statusAnterior = dep.status;
          dep.status = 'cancelado';
          if (dep.empresa_destino_uuid) removerDoInventario(banco, dep);
          const ev = inserirEvento(banco, {
            tarefa_id: dep.id,
            tipo: 'dependencia',
            evento: 'cancelada_cascata',
            dependencia_tarefa_id: item.via,
            ...quemEvento,
          });
          Object.assign(dep, {
            ultima_msg_em: ev.created_at,
            ultima_msg_papel: papel,
            [`lida_${papel}_em`]: ev.created_at,
          });
          const via = (banco.tabelas.tasks ?? []).find((x) => x.id === item.via);
          canceladosEmCascata.push({
            id: dep.id,
            numero: dep.numero ?? null,
            nome: dep.nome,
            type: dep.type,
            status_anterior: statusAnterior,
            via: item.via,
            via_numero: via?.numero ?? null,
            via_nome: via?.nome ?? null,
            responsavel_usuario: dep.responsavel_usuario ?? null,
            empresa_origem_uuid: dep.empresa_origem_uuid,
            empresa_destino_uuid: dep.empresa_destino_uuid,
          });
        }
      }
    }
    if (texto) {
      Object.assign(tarefa, {
        ultima_msg_em: evento.created_at,
        ultima_msg_papel: papel,
        [`lida_${papel}_em`]: evento.created_at,
      });
    }
    return {
      data: {
        mudou,
        anterior,
        status,
        numero: tarefa.numero,
        evento,
        desbloqueados,
        afetados,
        cancelados_em_cascata: canceladosEmCascata,
      },
      error: null,
    };
  },

  /**
   * 018: chamado + dependências + objeto no inventário + religação, numa transação (aqui: nada é gravado se o objeto
   * colidir no unique).
   */
  /** 021: a cadeia de dependentes que um cancelamento levaria junto (o diálogo e o próprio cancelamento). */
  dependentes_em_cascata(banco, { p_tarefa: id }) {
    return { data: dependentesEmCascata(banco, id), error: null };
  },

  /** 020: reserva o próximo número do chamado da Administradora (o mesmo contador do trigger da 011). */
  reservar_numero_chamado(banco, { p_empresa: e }) {
    if (!e) return erroSql('IS422');
    return { data: proximoNumero(banco, e), error: null };
  },

  criar_chamado(banco, { p_empresa: e, p_tarefa: linha, p_depende_de: candidatos, p_objeto: objeto }) {
    const t = banco.tabelas;
    if (
      String(linha?.empresa_destino_uuid) !== String(e) ||
      !linha.empresa_origem_uuid ||
      !linha.localidade ||
      !linha.type
    ) {
      return erroSql('IS422');
    }
    // CHECKs de valor cifrado (os da 010/016/017 que valem para as colunas que o servidor grava).
    for (const c of ['script', 'autor', 'perfis', 'protocolo', 'nat_info', 'vpn_info', 'ia_pedido']) {
      if (linha[c] != null && linha[c] !== '' && !String(linha[c]).startsWith('enc:v')) return erroSql('23514');
    }
    // 020: o número reservado antes do script (reservar_numero_chamado). Tem que ser > 0 e já reservado pela empresa
    // (<= o contador); repetido cai no índice único (empresa_destino_uuid, numero). Null = o trigger numera.
    if (linha.numero != null) {
      const numero = Number(linha.numero);
      if (!Number.isInteger(numero) || numero <= 0 || numero > ultimoNumero(banco, e)) return erroSql('IS422');
      if ((t.tasks ?? []).some((x) => String(x.empresa_destino_uuid) === String(e) && x.numero === numero)) {
        return {
          data: null,
          error: {
            code: '23505',
            message: 'duplicate key value violates unique constraint "tasks_destino_numero_key"',
          },
        };
      }
    }
    const tarefa = {
      ...linha,
      ...(linha.numero != null ? { numero: Number(linha.numero) } : {}),
      id: ++banco.seq,
      created_at: new Date().toISOString(),
      status: 'aberto',
      empresa_destino_uuid: e,
      script_formato: linha.script_formato ?? 'texto',
      responsavel_usuario: null,
      // 025: ausente = false.
      criada_com_ia: linha.criada_com_ia ?? false,
    };
    if (objeto) {
      const r = banco
        .from('objetos')
        .insert([{ ...objeto, localidade: linha.localidade, empresa: e, origem: 'tarefa', tarefa_id: tarefa.id }])
        .executar();
      if (r.error) return { data: null, error: r.error };
    }
    // 024: o túnel do chamado de VPN entra no inventário na mesma transação (23505 se já há outro pedido com o nome).
    if (linha.type === 'vpn') {
      const tunel = { nome: linha.nome, localidade: linha.localidade, empresa: e, tipo: 'vpn', origem: 'tarefa' };
      const r = banco
        .from('interfaces')
        .insert([{ ...tunel, tarefa_id: tarefa.id }])
        .executar();
      if (r.error) return { data: null, error: r.error };
    }
    numerarTarefa(banco, tarefa);
    (t.tasks ??= []).push(tarefa);

    const deps = (t.tarefa_dependencias ??= []);
    for (const id of new Set((candidatos ?? []).map(Number))) {
      const alvo = t.tasks.find(
        (x) =>
          x.id === id &&
          x.id !== tarefa.id &&
          String(x.empresa_destino_uuid) === String(e) &&
          x.localidade === linha.localidade &&
          STATUS_ABERTOS.includes(x.status)
      );
      if (alvo)
        deps.push({ id: ++banco.seq, created_at: new Date().toISOString(), tarefa_id: tarefa.id, depende_de: id });
    }
    const dependencias = deps
      .filter((d) => d.tarefa_id === tarefa.id)
      .map((d) => t.tasks.find((x) => x.id === d.depende_de))
      .map(({ id, numero, nome, type, status }) => ({ id, numero, nome, type, status }));

    const religadas = [];
    const tipos = Object.values(TIPOS_POR_ESPACO).find((lista) => lista.includes(linha.type));
    if (tipos) {
      const norm = (s) =>
        String(s ?? '')
          .trim()
          .toLowerCase();
      const candidatas = deps
        .filter((d) => {
          const c = t.tasks.find((x) => x.id === d.depende_de);
          const dep = t.tasks.find((x) => x.id === d.tarefa_id);
          return (
            c?.status === 'cancelado' &&
            String(c.empresa_destino_uuid) === String(e) &&
            c.localidade === linha.localidade &&
            tipos.includes(c.type) &&
            norm(c.nome) === norm(linha.nome) &&
            dep &&
            dep.id !== tarefa.id &&
            STATUS_ABERTOS.includes(dep.status)
          );
        })
        .sort((a, b) => a.tarefa_id - b.tarefa_id || a.id - b.id);
      for (const d of candidatas) {
        if (deps.some((x) => x.tarefa_id === d.tarefa_id && x.depende_de === tarefa.id)) {
          deps.splice(deps.indexOf(d), 1);
          continue;
        }
        d.depende_de = tarefa.id;
        const dep = t.tasks.find((x) => x.id === d.tarefa_id);
        const quem = {
          autor_papel: 'filha',
          autor_uuid: String(linha.empresa_origem_uuid),
          automatico: true,
          autor_usuario: linha.autor_usuario ?? null,
          autor_nome: linha.autor_nome ?? null,
        };
        inserirEvento(banco, {
          tarefa_id: dep.id,
          tipo: 'dependencia',
          evento: 'religada',
          dependencia_tarefa_id: tarefa.id,
          ...quem,
        });
        const statusMudou = dep.status === 'aguardando_cliente';
        if (statusMudou) {
          dep.status = 'em_andamento';
          inserirEvento(banco, {
            tarefa_id: dep.id,
            tipo: 'status',
            status_anterior: 'aguardando_cliente',
            status_novo: 'em_andamento',
            ...quem,
          });
        }
        religadas.push({ id: dep.id, numero: dep.numero, status_mudou: statusMudou });
      }
    }
    return { data: { id: tarefa.id, numero: tarefa.numero, dependencias, religadas }, error: null };
  },

  /** 011: mensagem; o Cliente respondendo aguardando_cliente volta o chamado para em_andamento. */
  enviar_mensagem_tarefa(
    banco,
    { p_empresa: e, p_papel: papel, p_tarefa: id, p_texto: texto, p_usuario, p_autor_nome }
  ) {
    const quem = { autor_usuario: p_usuario ?? null, autor_nome: p_autor_nome ?? null };
    if (!['pai', 'filha'].includes(papel) || !texto) return erroSql('IS422');
    const tarefa = tarefaDoPapel(banco, e, papel, id);
    if (!tarefa) return erroSql('IS404');
    const mensagem = inserirEvento(banco, {
      tarefa_id: tarefa.id,
      autor_papel: papel,
      autor_uuid: e,
      tipo: 'mensagem',
      texto,
      ...quem,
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
        ...quem,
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

  /** 015: responsável pelo chamado (só entre os do lado de quem chama; ativos; no cliente, só Admin). */
  definir_responsavel_chamado(
    banco,
    { p_empresa: e, p_papel: papel, p_tarefa: id, p_responsavel: alvoId, p_usuario, p_autor_nome }
  ) {
    if (!['pai', 'filha'].includes(papel)) return erroSql('IS422');
    const tarefa = tarefaDoPapel(banco, e, papel, id);
    if (!tarefa) return erroSql('IS404');
    let responsavel = null;
    if (alvoId != null) {
      const alvo = (banco.tabelas.usuarios ?? []).find(
        (u) =>
          String(u.id) === String(alvoId) &&
          String(u.empresa_uuid) === String(e) &&
          u.convite_pendente === false &&
          (papel === 'pai' || u.perfil === 'admin')
      );
      if (!alvo) return erroSql('IS422');
      responsavel = { id: alvo.id, nome: alvo.nome ?? null };
    }
    if ((tarefa.responsavel_usuario ?? null) === (alvoId ?? null)) {
      return { data: { mudou: false, responsavel, evento: null }, error: null };
    }
    tarefa.responsavel_usuario = alvoId ?? null;
    const evento = inserirEvento(banco, {
      tarefa_id: tarefa.id,
      autor_papel: papel,
      autor_uuid: e,
      tipo: 'responsavel',
      texto: null,
      autor_usuario: p_usuario ?? null,
      autor_nome: p_autor_nome ?? null,
      responsavel_nome: responsavel ? (responsavel.nome ?? '') : null,
    });
    return { data: { mudou: true, responsavel, evento }, error: null };
  },

  /** 012: cópias da 011 que gravam quem fez (autor_usuario, autor_nome). */
  mudar_status_tarefa_usuario: (banco, args) => FUNCOES.mudar_status_tarefa(banco, args),
  enviar_mensagem_tarefa_usuario: (banco, args) => FUNCOES.enviar_mensagem_tarefa(banco, args),

  /** 012: usuário + empresa numa consulta; null se não existe. 013: + `conta` (estado da Administradora). */
  sessao_usuario(banco, { p_usuario: id }) {
    const u = (banco.tabelas.usuarios ?? []).find((x) => String(x.id) === String(id));
    const e = u && (banco.tabelas.empresas ?? []).find((x) => x.uuid === u.empresa_uuid);
    if (!u || !e) return { data: null, error: null };
    const adminUuid = e.destinataria === true ? e.uuid : e.empresaPai_uuid;
    const a = (banco.tabelas.empresas ?? []).find((x) => x.uuid === adminUuid && x.destinataria === true);
    const ate = a?.acesso_ate ? new Date(a.acesso_ate).getTime() : null;
    const agora = Date.now();
    const estado = ate !== null && ate <= agora ? 'expirada' : a?.plano === 'teste' && ate !== null ? 'teste' : 'ativa';
    return {
      data: {
        usuario: u.id,
        empresa: u.empresa_uuid,
        nome: u.nome ?? null,
        perfil: u.perfil,
        dono: u.dono === true,
        convite_pendente: u.convite_pendente === true,
        sessao_versao: u.sessao_versao ?? 1,
        destinataria: e.destinataria === true,
        empresa_pai: e.empresaPai_uuid ?? null,
        conta: {
          estado,
          plano: a?.plano ?? null,
          acesso_ate: a?.acesso_ate ?? null,
          dias_restantes: a?.plano === 'teste' && ate > agora ? Math.ceil((ate - agora) / 86400000) : null,
          administradora_nome: a?.nome ?? null,
        },
      },
      error: null,
    };
  },

  /** 013: Administradora em teste (sem prazo) + proprietário pendente; IS409 se o hash já é usado. */
  cadastrar_administradora(banco, args) {
    const t = banco.tabelas;
    const hash = args.p_email_hash;
    if (!hash || !String(args.p_email_cifrado_empresa).startsWith('enc:v')) return erroSql('22023');
    if ((t.empresas ?? []).some((e) => e.email_hash === hash) || (t.usuarios ?? []).some((u) => u.email_hash === hash))
      return erroSql('IS409');
    const uuid = crypto.randomUUID();
    const agora = new Date().toISOString();
    (t.empresas ??= []).push({
      id: ++banco.seq,
      created_at: agora,
      uuid,
      nome: args.p_nome_empresa.trim(),
      email: args.p_email_cifrado_empresa,
      email_hash: hash,
      destinataria: true,
      empresaPai_uuid: null,
      senha: args.p_senha_hash,
      idioma: args.p_idioma,
      convite_pendente: true,
      convite_enviado_em: null,
      plano: 'teste',
      acesso_ate: null,
      origem: 'cadastro',
      cadastro_ip_hash: args.p_ip_hash || null,
      isDemo: false,
    });
    (t.usuarios ??= []).push({
      ...PADRAO_USUARIO,
      id: uuid,
      created_at: agora,
      empresa_uuid: uuid,
      nome: args.p_nome?.trim() || null,
      email: args.p_email_cifrado_usuario,
      email_hash: hash,
      senha: args.p_senha_hash,
      perfil: 'admin',
      dono: true,
      convite_pendente: true,
      idioma: args.p_idioma,
      aviso_conta_em: null,
    });
    return { data: { uuid }, error: null };
  },

  /** 013: cadastros da última hora (total e do IP). */
  contar_cadastros(banco, { p_ip_hash: ip }) {
    const desde = Date.now() - 60 * 60 * 1000;
    const recentes = (banco.tabelas.empresas ?? []).filter((e) => new Date(e.created_at).getTime() >= desde);
    return {
      data: {
        total_hora: recentes.filter((e) => e.origem === 'cadastro').length,
        ip_hora: ip ? recentes.filter((e) => e.cadastro_ip_hash === ip).length : 0,
      },
      error: null,
    };
  },

  /** 013: acesso_ate = agora + dias, só em teste e sem prazo começado. */
  iniciar_teste(banco, { p_empresa: uuid, p_dias: dias }) {
    const e = (banco.tabelas.empresas ?? []).find((x) => x.uuid === uuid);
    if (!e || e.plano !== 'teste' || e.acesso_ate) return { data: null, error: null };
    e.acesso_ate = new Date(Date.now() + dias * 86400000).toISOString();
    return { data: e.acesso_ate, error: null };
  },

  /** 013: o aceite do convite numa transação (+ o início do teste de um cadastro). */
  aceitar_convite(banco, { p_usuario: id, p_hash_antigo: antigo, p_senha_nova: nova, p_nome, p_dias_teste }) {
    const u = (banco.tabelas.usuarios ?? []).find(
      (x) => String(x.id) === String(id) && x.convite_pendente === true && x.senha === antigo
    );
    if (!u) return { data: { ok: false, iniciou_teste: false, acesso_ate: null }, error: null };
    Object.assign(u, { senha: nova, convite_pendente: false, nome: u.nome ?? (p_nome?.trim() || null) });
    let ate = null;
    if (u.dono) {
      const e = (banco.tabelas.empresas ?? []).find((x) => x.uuid === u.empresa_uuid);
      if (e) {
        e.convite_pendente = false;
        if (e.origem === 'cadastro')
          ate = FUNCOES.iniciar_teste(banco, { p_empresa: e.uuid, p_dias: p_dias_teste }).data;
      }
    }
    return { data: { ok: true, iniciou_teste: ate !== null, acesso_ate: ate }, error: null };
  },

  /** 022: conta uma tentativa por chave (janela fixa); janela vencida recomeça. */
  registrar_tentativas(banco, { p_limites: limites }) {
    const agora = Date.now();
    const tabela = (banco.tabelas.tentativas_acesso ??= []);
    let segundos = 0;
    const estourou = [];
    for (const { chave, max, janela_s: janela } of limites) {
      let linha = tabela.find((x) => x.chave === chave);
      if (!linha) tabela.push((linha = { chave, total: 0, expira_em: new Date(0).toISOString() }));
      if (new Date(linha.expira_em).getTime() <= agora) {
        Object.assign(linha, { total: 0, expira_em: new Date(agora + janela * 1000).toISOString() });
      }
      linha.total += 1;
      if (linha.total > max) {
        segundos = Math.max(segundos, Math.ceil((new Date(linha.expira_em).getTime() - agora) / 1000), 1);
        if (linha.total === max + 1) estourou.push(chave);
      }
    }
    return { data: { bloqueado: segundos > 0, segundos, estourou_agora: estourou }, error: null };
  },

  /** 025: apaga o texto das conversas paradas há mais de 7 dias. */
  limpar_conversas_ia(banco) {
    const limite = Date.now() - 7 * 86400000;
    const paradas = (banco.tabelas.ia_conversas ?? []).filter(
      (c) => c.conteudo != null && new Date(c.atualizada_em).getTime() < limite
    );
    for (const c of paradas) c.conteudo = null;
    return { data: paradas.length, error: null };
  },

  /** 022: zera as chaves da pessoa e devolve uma tentativa nas compartilhadas. */
  liberar_tentativas(banco, { p_zerar: zerar, p_devolver: devolver }) {
    const t = banco.tabelas;
    t.tentativas_acesso = (t.tentativas_acesso ?? []).filter((x) => !(zerar ?? []).includes(x.chave));
    for (const x of t.tentativas_acesso) if ((devolver ?? []).includes(x.chave)) x.total = Math.max(x.total - 1, 0);
    return { data: null, error: null };
  },

  /** 022: evento da atividade recente; os da pessoa com mais de 90 dias saem. */
  registrar_evento_seguranca(banco, { p_usuario: id, p_tipo: tipo, p_navegador: navegador, p_pais: pais }) {
    if (!TIPOS_EVENTO_SEGURANCA.includes(tipo) || (navegador ?? '').length > 60) return erroSql('23514');
    if (pais != null && !/^[A-Z]{2}$/.test(pais)) return erroSql('23514');
    const t = banco.tabelas;
    if (!(t.usuarios ?? []).some((u) => String(u.id) === String(id))) return erroSql('23503');
    const agora = Date.now();
    (t.eventos_seguranca ??= []).push({
      id: ++banco.seq,
      usuario_id: id,
      tipo,
      navegador: navegador ?? null,
      pais: pais ?? null,
      created_at: new Date(agora).toISOString(),
    });
    const limite = agora - 90 * 86400000;
    t.eventos_seguranca = t.eventos_seguranca.filter(
      (e) => String(e.usuario_id) !== String(id) || new Date(e.created_at).getTime() >= limite
    );
    return { data: null, error: null };
  },

  /** 022: conclui a ativação (só com o mesmo segredo e ainda não ativa); null = não valeu. */
  mfa_ativar(banco, { p_usuario: id, p_segredo: segredo, p_passo: passo, p_hashes: hashes }) {
    const u = (banco.tabelas.usuarios ?? []).find((x) => String(x.id) === String(id));
    if (!u || segredo == null || u.mfa_segredo !== segredo || u.mfa_ativado_em) return { data: null, error: null };
    u.mfa_ativado_em = new Date().toISOString();
    u.mfa_ultimo_passo = passo;
    u.sessao_versao = (u.sessao_versao ?? 1) + 1;
    trocarCodigosMfa(banco, id, hashes);
    return { data: u.sessao_versao, error: null };
  },

  /** 022: desliga e derruba as sessões; null = não estava ativa. */
  mfa_desativar(banco, { p_usuario: id }) {
    const u = (banco.tabelas.usuarios ?? []).find((x) => String(x.id) === String(id));
    if (!u?.mfa_ativado_em) return { data: null, error: null };
    Object.assign(u, { mfa_segredo: null, mfa_ativado_em: null, mfa_ultimo_passo: null });
    u.sessao_versao = (u.sessao_versao ?? 1) + 1;
    trocarCodigosMfa(banco, id, []);
    return { data: u.sessao_versao, error: null };
  },

  /** 022: códigos de recuperação novos; false = a verificação não está ativa. */
  mfa_trocar_codigos(banco, { p_usuario: id, p_hashes: hashes }) {
    const u = (banco.tabelas.usuarios ?? []).find((x) => String(x.id) === String(id));
    if (!u?.mfa_ativado_em) return { data: false, error: null };
    trocarCodigosMfa(banco, id, hashes);
    return { data: true, error: null };
  },

  /** 013: plano e prazo de uma Administradora. */
  liberar_conta(banco, { p_empresa: uuid, p_plano: plano, p_ate: ate }) {
    if (!['teste', 'gratis', 'starter', 'pro', 'enterprise'].includes(plano)) return erroSql('IS422');
    const e = (banco.tabelas.empresas ?? []).find((x) => x.uuid === uuid && x.destinataria === true);
    if (!e) return erroSql('IS404');
    Object.assign(e, { plano, acesso_ate: ate ?? null });
    return { data: { uuid, nome: e.nome, plano, acesso_ate: ate ?? null }, error: null };
  },

  /** 012: usuário pendente; e-mail livre (usuarios, ou empresa ainda sem usuário); até 50 por empresa. */
  criar_usuario(banco, args) {
    const t = banco.tabelas;
    const { p_empresa: empresa, p_email_hash: hash } = args;
    if (!(t.empresas ?? []).some((e) => e.uuid === empresa)) return erroSql('IS404');
    if (!hash || !String(args.p_email_cifrado).startsWith('enc:v')) return erroSql('22023');
    const usuarios = (t.usuarios ??= []);
    const semUsuario = (e) => !usuarios.some((u) => u.empresa_uuid === e.uuid);
    if (
      usuarios.some((u) => u.email_hash === hash) ||
      (t.empresas ?? []).some((e) => e.email_hash === hash && semUsuario(e))
    )
      return erroSql('IS409');
    if (usuarios.filter((u) => u.empresa_uuid === empresa).length >= 50) return erroSql('IS422');
    const id = crypto.randomUUID();
    usuarios.push({
      ...PADRAO_USUARIO,
      id,
      created_at: new Date().toISOString(),
      empresa_uuid: empresa,
      nome: args.p_nome?.trim() || null,
      email: args.p_email_cifrado,
      email_hash: hash,
      senha: args.p_senha_hash,
      perfil: args.p_perfil,
      dono: false,
      convite_pendente: true,
      idioma: args.p_idioma ?? null,
      convidado_por: args.p_convidado_por ?? null,
    });
    return { data: { id }, error: null };
  },

  /** 012: criar_cliente_cifrado + o usuário proprietário (id = uuid da empresa), numa transação. */
  criar_cliente_com_usuario(banco, args) {
    const t = banco.tabelas;
    const { p_pai: pai, p_email_hash: hash } = args;
    if (!(t.empresas ?? []).some((e) => e.uuid === pai && e.destinataria === true)) return erroSql('IS404');
    if (!hash) return erroSql('22023');
    if ((t.empresas ?? []).some((e) => e.email_hash === hash) || (t.usuarios ?? []).some((u) => u.email_hash === hash))
      return erroSql('IS409');
    const uuid = crypto.randomUUID();
    t.empresas.push({
      id: ++banco.seq,
      created_at: new Date().toISOString(),
      uuid,
      nome: args.p_nome_empresa,
      email: args.p_email_cifrado_empresa,
      email_hash: hash,
      destinataria: false,
      empresaPai_uuid: pai,
      senha: args.p_senha_hash,
      idioma: args.p_idioma,
      convite_pendente: true,
      convite_enviado_em: null,
      origem: 'convite', // trigger empresas_origem_cliente (013)
      isDemo: false,
    });
    (t.usuarios ??= []).push({
      ...PADRAO_USUARIO,
      id: uuid,
      created_at: new Date().toISOString(),
      empresa_uuid: uuid,
      nome: args.p_nome_responsavel?.trim() || null,
      email: args.p_email_cifrado_usuario,
      email_hash: hash,
      senha: args.p_senha_hash,
      perfil: 'admin',
      dono: true,
      convite_pendente: true,
      idioma: args.p_idioma,
      convidado_por: args.p_convidado_por ?? null,
    });
    return { data: { uuid, nome: args.p_nome_empresa, usuario: uuid }, error: null };
  },

  /** 012: convites da última hora dos usuários da Administradora e dos clientes dela. */
  contar_convites_hora(banco, { p_pai: pai }) {
    const empresas = new Set(
      (banco.tabelas.empresas ?? []).filter((e) => e.uuid === pai || e.empresaPai_uuid === pai).map((e) => e.uuid)
    );
    const desde = Date.now() - 60 * 60 * 1000;
    const n = (banco.tabelas.usuarios ?? []).filter(
      (u) => empresas.has(u.empresa_uuid) && u.convite_enviado_em && new Date(u.convite_enviado_em).getTime() >= desde
    ).length;
    return { data: n, error: null };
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

/** Corpo de importar_config_t0 (016) e importar_config_t1 (017, com `t1`: grava também `ngfw_modo`). */
function importarT0OuT1(banco, args) {
  const t = banco.tabelas;
  const { p_empresa: e, p_localidade: loc, p_interfaces, p_objetos, p_regras_nomes, p_ngfw_modo, t1, vpn } = args;
  if (banco.falharImport) return erroSql('XX000');
  const localidade = (t.localidades ?? []).find((l) => l.empresa === e && l.nome === loc);
  if (!localidade) return erroSql('IS404');
  const interfaceInvalida = (i) =>
    ![i.membros, i.detalhes].every(cifradoOuVazio) || !TIPOS_DE_INTERFACE.includes(i.tipo || 'interface');
  if (!cifradoOuVazio(p_regras_nomes) || p_interfaces.some(interfaceInvalida)) return erroSql('23514');
  if (p_objetos.some((o) => o.categoria && !CATEGORIAS.includes(o.categoria))) return erroSql('23514');
  const daLocalidade = (x) => x.empresa === e && x.localidade === loc;
  const tarefaAberta = (o) =>
    o.origem === 'tarefa' && (t.tasks ?? []).some((tk) => tk.id === o.tarefa_id && STATUS_ABERTOS.includes(tk.status));

  const comparavel = (nome) =>
    nome
      .replace(/\s*\(alias:.*\)$/, '')
      .trim()
      .toLowerCase();
  const noArquivo = new Set(p_interfaces.filter((i) => i.nome).map((i) => comparavel(i.nome)));
  t.interfaces = (t.interfaces ?? []).filter(
    (i) => !daLocalidade(i) || (vpn && tarefaAberta(i) && !noArquivo.has(i.nome.trim().toLowerCase()))
  );
  t.objetos = (t.objetos ?? []).filter((o) => !daLocalidade(o) || tarefaAberta(o));

  const vistosIf = new Set();
  for (const i of p_interfaces) {
    if (!i.nome || vistosIf.has(i.nome)) continue;
    vistosIf.add(i.nome);
    t.interfaces.push({
      id: ++banco.seq,
      nome: i.nome,
      tipo: i.tipo || 'interface',
      membros: i.membros || null,
      detalhes: i.detalhes || null,
      origem: 'import',
      tarefa_id: null,
      localidade: loc,
      empresa: e,
    });
  }

  const vistos = new Set();
  let objetos = 0;
  for (const o of p_objetos) {
    const categoria = o.categoria || 'endereco';
    const chave = `${espacoDe(categoria)}|${o.nome_hash}`;
    if (!o.nome || !o.nome_hash || vistos.has(chave)) continue;
    vistos.add(chave);
    const existente = t.objetos.find(
      (x) => daLocalidade(x) && x.nome_hash === o.nome_hash && espacoDe(x.categoria) === espacoDe(categoria)
    );
    const linha = {
      nome: o.nome,
      nome_hash: o.nome_hash,
      tipo: o.tipo,
      info: o.info,
      categoria,
      localidade: loc,
      empresa: e,
      origem: 'import',
    };
    if (existente) Object.assign(existente, linha, { tarefa_id: null });
    else t.objetos.push({ id: ++banco.seq, ...linha, tarefa_id: null });
    objetos++;
  }
  const mantidos = t.objetos.filter((x) => daLocalidade(x) && x.origem === 'tarefa').length;
  localidade.regras_nomes = p_regras_nomes || null;
  localidade.importado_em = new Date().toISOString();
  if (t1) localidade.ngfw_modo = p_ngfw_modo || 'profile-based';
  return {
    data: {
      interfaces: vistosIf.size,
      objetos,
      objetos_de_tarefa_mantidos: mantidos,
      importado_em: localidade.importado_em,
    },
    error: null,
  };
}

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
