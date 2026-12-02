/**
 * Mede o tempo das LEITURAS da API contra um `vercel dev` rodando. Nunca cria, altera nem apaga dados.
 *
 * Uso:
 *   npm run medir                 # API nova (backend fase 1)
 *   npm run medir -- --api=antiga # API antiga (12 funções), para a linha de base
 *   npm run medir -- --direto     # API nova chamando os handlers no próprio Node (sem vercel dev):
 *                                 # mede o servidor + Supabase sem o ruído de ~1,5 s do vercel dev no Windows
 *
 * Variáveis (.env.local): MEDIR_EMAIL, MEDIR_SENHA (conta Pai) e, se houver, MEDIR_EMAIL_FILHA,
 * MEDIR_SENHA_FILHA. MEDIR_URL (padrão http://localhost:3000) e MEDIR_VEZES (padrão 10).
 */

const BASE = (process.env.MEDIR_URL || 'http://localhost:3000').replace(/\/$/, '');
const VEZES = Number(process.env.MEDIR_VEZES || 10);
const API = (process.argv.find((a) => a.startsWith('--api=')) || '--api=nova').split('=')[1];
const DIRETO = process.argv.includes('--direto');

if (!['nova', 'antiga'].includes(API) || (DIRETO && API !== 'nova')) {
  console.error('Use --api=nova ou --api=antiga (--direto só com a API nova)');
  process.exit(1);
}

/** --direto: os handlers de /api importados aqui mesmo, chamados com req/res falsos. */
const handlers = {};
async function chamarDireto(caminho, corpo, token) {
  const ep = caminho.replace('/api/', '');
  handlers[ep] ??= (await import(new URL('../api/' + ep + '.js', import.meta.url))).default;
  const { chamar: chamarHandler } = await import(new URL('../server/test/chamar.js', import.meta.url));
  const inicio = performance.now();
  const r = await chamarHandler(handlers[ep], { body: corpo ?? {}, token });
  return { ms: performance.now() - inicio, status: r.status, dados: r.body };
}

async function chamar(caminho, { metodo = 'POST', corpo, token } = {}) {
  if (DIRETO) return chamarDireto(caminho, corpo, token);
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const inicio = performance.now();
  const resp = await fetch(`${BASE}${caminho}`, {
    method: metodo,
    headers,
    body: metodo === 'POST' ? JSON.stringify(corpo ?? {}) : undefined,
  });
  const dados = await resp.json().catch(() => null);
  return { ms: performance.now() - inicio, status: resp.status, dados };
}

const qs = (o) => new URLSearchParams(o).toString();

/** Login e montagem das leituras para cada API. */
const ADAPTADORES = {
  nova: {
    login: async (email, senha) => {
      const r = await chamar('/api/account', { corpo: { type: 'login', username: email, password: senha } });
      if (!r.dados?.success) throw new Error(`login falhou (${r.status})`);
      return {
        token: r.dados.token,
        uuid: r.dados.uuid,
        pai: r.dados.destinataria,
        empresaPai: r.dados.empresaPai_uuid,
      };
    },
    leituras: async (s) => {
      const post =
        (ep, type, p = {}) =>
        () =>
          chamar(`/api/${ep}`, { corpo: { type, ...p }, token: s.token });
      const lista = await post('tasks', 'list')();
      const locs = await post('localidades', 'list')();
      const taskId = lista.dados?.tasks?.[0]?.id;
      const localidade = Array.isArray(locs.dados) ? locs.dados[0]?.nome : undefined;
      return {
        'tarefas (lista)': post('tasks', 'list'),
        ...(taskId ? { 'tarefa (detalhe)': post('tasks', 'get', { taskId }) } : {}),
        localidades: post('localidades', 'list'),
        ...(localidade
          ? {
              interfaces: post('interfaces', 'list', { localidade }),
              objetos: post('objetos', 'list', { localidade }),
            }
          : {}),
        'info da empresa': post('account', 'me'),
      };
    },
  },
  antiga: {
    login: async (email, senha) => {
      const r = await chamar('/api/handleAccount', { corpo: { action: 'login', username: email, password: senha } });
      if (!r.dados?.success) throw new Error(`login falhou (${r.status})`);
      return { uuid: r.dados.uuid, pai: r.dados.destinataria, empresaPai: r.dados.empresaPai_uuid };
    },
    leituras: async (s) => {
      const rotaTarefas = s.pai ? '/api/getTasksDestinataria' : '/api/getTasks';
      const empresa = s.pai ? s.uuid : s.empresaPai;
      const lista = await chamar(rotaTarefas, { corpo: { uuid: s.uuid } });
      const locs = await chamar(`/api/getInterfaceOuLocalidade?${qs({ type: 'localidades', empresa })}`, {
        metodo: 'GET',
      });
      const taskId = lista.dados?.tasks?.[0]?.id;
      const localidade = Array.isArray(locs.dados) ? locs.dados[0]?.nome : undefined;
      return {
        'tarefas (lista)': () => chamar(rotaTarefas, { corpo: { uuid: s.uuid } }),
        ...(taskId ? { 'tarefa (detalhe)': () => chamar(rotaTarefas, { corpo: { uuid: s.uuid, taskId } }) } : {}),
        localidades: () =>
          chamar(`/api/getInterfaceOuLocalidade?${qs({ type: 'localidades', empresa })}`, { metodo: 'GET' }),
        ...(localidade
          ? {
              interfaces: () =>
                chamar(`/api/getInterfaceOuLocalidade?${qs({ type: 'interfaces', localidade, empresa })}`, {
                  metodo: 'GET',
                }),
              objetos: () => chamar(`/api/handleObjects?${qs({ empresa, localidade })}`, { metodo: 'GET' }),
            }
          : {}),
        'info da empresa': () => chamar('/api/getEmpresaInfo', { corpo: { uuid: s.uuid, destinataria: s.pai } }),
      };
    },
  },
};

const percentil = (ordenados, p) =>
  ordenados[Math.min(ordenados.length - 1, Math.ceil((p / 100) * ordenados.length) - 1)];

async function medirConta(rotulo, email, senha) {
  const adaptador = ADAPTADORES[API];
  const sessao = await adaptador.login(email, senha);
  const leituras = await adaptador.leituras(sessao);
  const linhas = [];

  for (const [nome, fn] of Object.entries(leituras)) {
    await fn(); // aquecimento (cold start / compilação do vercel dev)
    const tempos = [];
    let erros = 0;
    for (let i = 0; i < VEZES; i++) {
      const r = await fn();
      if (r.status >= 400 && r.status !== 404) erros++;
      tempos.push(r.ms);
    }
    tempos.sort((a, b) => a - b);
    linhas.push({ conta: rotulo, leitura: nome, p50: percentil(tempos, 50), p95: percentil(tempos, 95), erros });
  }
  return linhas;
}

const contas = [['Pai', process.env.MEDIR_EMAIL, process.env.MEDIR_SENHA]];
if (process.env.MEDIR_EMAIL_FILHA) contas.push(['Filha', process.env.MEDIR_EMAIL_FILHA, process.env.MEDIR_SENHA_FILHA]);
if (!contas[0][1] || !contas[0][2]) {
  console.error('Defina MEDIR_EMAIL e MEDIR_SENHA no .env.local.');
  process.exit(1);
}

const resultado = [];
for (const [rotulo, email, senha] of contas) {
  try {
    resultado.push(...(await medirConta(rotulo, email, senha)));
  } catch (err) {
    console.error(`${rotulo}: ${err.message}`);
  }
}

console.log(
  `\nAPI ${API} · ${DIRETO ? 'direto (sem vercel dev)' : BASE} · ${VEZES} chamadas por leitura (depois de 1 de aquecimento)\n`
);
console.log('| Conta | Leitura | p50 (ms) | p95 (ms) | Erros |');
console.log('|---|---|---:|---:|---:|');
for (const l of resultado) {
  console.log(`| ${l.conta} | ${l.leitura} | ${Math.round(l.p50)} | ${Math.round(l.p95)} | ${l.erros} |`);
}
