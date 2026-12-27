/*
 * Seção Segurança (migration 022): regra nova de senha, limite de tentativas, sair dos outros dispositivos, atividade
 * recente e o e-mail de senha alterada. Supabase falso em memória, sem e-mail real.
 */
import bcrypt from 'bcryptjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { banco, emails, falhar } = vi.hoisted(() => ({
  banco: { atual: null },
  emails: [],
  falhar: { email: false, rpc: null },
}));

vi.mock('../supabase.js', async (original) => {
  const { criarBancoFalso } = await import('../test/fake-supabase.js');
  const falso = criarBancoFalso();
  const { rpc } = falso;
  falso.rpc = (nome, args) => {
    if (falhar.rpc === nome) return Promise.resolve({ data: null, error: { code: 'XX000', message: 'falhou' } });
    if (falhar.rpc === `${nome}:lanca`) return Promise.reject(new Error('rede'));
    return rpc(nome, args);
  };
  banco.atual = falso;
  return { ...(await original()), supabase: falso };
});
vi.mock('../mailer.js', async (original) => ({
  ...(await original()),
  enviarEmail: vi.fn(async (msg) => {
    if (falhar.email) throw Object.assign(new Error('falhou'), { code: 'rede' });
    emails.push(msg);
    return { id: 'falso-id' };
  }),
}));

import account from '../../api/account.js';
import { assinarConvite, assinarReset } from '../auth.js';
import { emailDeSeguranca } from '../avisos-seguranca.js';
import { cifrarLinha } from '../campos-cifrados.js';
import { esquecerConferencia, indiceEmail, indiceIp } from '../cripto.js';
import { chamar } from '../test/chamar.js';
import { linhasCriptoChaves } from '../test/cripto-banco.js';
import { proprietariosDe, tokenDe, usuario } from '../test/usuarios.js';

const PAI = 'aaaaaaaa-0000-4000-8000-00000000000a';
const FILHA = 'aaaaaaaa-1111-4000-8000-0000000000a1';
const BETO = 'aaaaaaaa-2222-4000-8000-0000000000b2';
const CARLA = 'aaaaaaaa-3333-4000-8000-0000000000c3'; // pendente
const DANI = 'aaaaaaaa-4444-4000-8000-0000000000d4';
// Senha antiga: 6 caracteres, sem especial (fora da regra nova).
const ANTIGA = 'abc123';
const HASH = bcrypt.hashSync(ANTIGA, 4);
const NOVA = 'abcdefg!';
const IP = '203.0.113.7';
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36';

const paiEmpresa = { id: 1, uuid: PAI, nome: 'MSP', email: 'a@pai.example', destinataria: true, empresaPai_uuid: null };
const filha = { id: 2, uuid: FILHA, nome: 'Cli', email: 'a@cli.example', destinataria: false, empresaPai_uuid: PAI };
// Assinados no beforeEach, no relógio falso (valem 8 h a partir dele).
const tk = {};

const db = () => banco.atual;
const u = (id) =>
  db()
    .linhas('usuarios')
    .find((x) => x.id === id);
const eventos = () => db().linhas('eventos_seguranca');
const total = (chave) =>
  db()
    .linhas('tentativas_acesso')
    .find((x) => x.chave === chave)?.total;

const acc = (body, token, { ip = IP, ...headers } = {}) =>
  chamar(account, {
    body,
    token,
    headers: {
      ...(ip ? { 'x-forwarded-for': ip } : {}),
      'user-agent': CHROME,
      'x-vercel-ip-country': 'BR',
      ...headers,
    },
  });
const entrar = (username, password, headers) => acc({ type: 'login', username, password }, undefined, headers);
const repetir = async (n, fn) => {
  const rs = [];
  for (let i = 0; i < n; i++) rs.push(await fn());
  return rs;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-27T15:30:00Z'));
  Object.assign(tk, {
    pai: tokenDe(paiEmpresa),
    beto: tokenDe(paiEmpresa, { id: BETO, perfil: 'analista' }),
    dani: tokenDe(filha, { id: DANI, perfil: 'analista' }),
  });
  const empresas = [paiEmpresa, filha].map((e) => cifrarLinha('empresas', { ...e, senha: HASH, isDemo: false }));
  db().reset({
    cripto_chaves: linhasCriptoChaves(),
    empresas,
    usuarios: [
      ...proprietariosDe(empresas),
      usuario({ id: BETO, empresa: PAI, email: 'beto@pai.example', senha: HASH, nome: 'Beto' }),
      usuario({ id: CARLA, empresa: PAI, email: 'carla@pai.example', senha: HASH, nome: 'C', convite_pendente: true }),
      usuario({ id: DANI, empresa: FILHA, email: 'dani@cli.example', senha: HASH, nome: 'Dani', idioma: 'en' }),
    ],
    localidades: [],
  });
  esquecerConferencia();
  emails.length = 0;
  Object.assign(falhar, { email: false, rpc: null });
  for (const metodo of ['warn', 'error', 'log']) vi.spyOn(console, metodo).mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('regra de senha', () => {
  const ACOES = {
    acceptConvite: (s) =>
      acc({ type: 'acceptConvite', token: assinarConvite({ uuid: CARLA, senhaHash: HASH }), newPassword: s }),
    setNewPassword: (s) =>
      acc({ type: 'setNewPassword', token: assinarReset({ uuid: BETO, senhaHash: HASH }), newPassword: s }),
    changePassword: (s) => acc({ type: 'changePassword', senhaAtual: ANTIGA, novaSenha: s }, tk.beto),
  };

  it.each(Object.keys(ACOES))('%s: recusa as fracas e aceita abcdefg!', async (acao) => {
    for (const fraca of ['abcdef!', 'abcdefgh', 'senhaçãé1', 'abcd efg1']) {
      expect(await ACOES[acao](fraca), fraca).toMatchObject({ status: 400, body: { code: 'validacao' } });
    }
    expect((await ACOES[acao]('abcdefgh')).body.message).toBe(
      'A senha deve ter pelo menos um caractere especial (ex.: ! @ # $ %).'
    );
    expect((await ACOES[acao]('abcdef!')).body.message).toBe('A senha deve ter pelo menos 8 caracteres.');
    expect((await ACOES[acao](NOVA)).status).toBe(200);
  });

  it('a senha antiga (6 caracteres, sem especial) entra e serve de senha atual', async () => {
    expect((await entrar('beto@pai.example', ANTIGA)).status).toBe(200);
    expect((await acc({ type: 'changePassword', senhaAtual: ANTIGA, novaSenha: NOVA }, tk.beto)).status).toBe(200);
    expect((await entrar('beto@pai.example', NOVA)).status).toBe(200);
  });
});

describe('limite de tentativas no login', () => {
  it('a 11ª dá 429 mesmo com a senha certa; outro IP entra; a janela vencida recomeça', async () => {
    const erros = await repetir(10, () => entrar('beto@pai.example', 'errada'));
    expect(erros.map((r) => r.status)).toEqual(Array(10).fill(401));
    vi.setSystemTime(new Date('2026-12-27T15:30:30Z'));
    expect(await entrar('BETO@pai.example', ANTIGA)).toMatchObject({
      status: 429,
      body: { code: 'muitas_tentativas', segundos: 870, message: 'Muitas tentativas. Tente de novo em 15 min.' },
    });
    expect((await entrar('beto@pai.example', ANTIGA, { 'x-idioma': 'en' })).body.message).toBe(
      'Too many attempts. Try again in 15 min.'
    );
    expect((await entrar('beto@pai.example', ANTIGA, { ip: '198.51.100.9' })).status).toBe(200);
    vi.setSystemTime(new Date('2026-12-27T15:45:01Z'));
    expect((await entrar('beto@pai.example', ANTIGA)).status).toBe(200);
  });

  it('e-mail inexistente e convite pendente: a mesma sequência de respostas', async () => {
    const sequencia = async (email) =>
      (await repetir(12, () => entrar(email, 'errada'))).map((r) => [r.status, r.body]);
    const real = await sequencia('beto@pai.example');
    expect(await sequencia('ninguem@x.example')).toEqual(real);
    expect(await sequencia('carla@pai.example')).toEqual(real);
  });

  it('acertar zera as chaves da pessoa; a do IP só acumula erros', async () => {
    const hash = indiceEmail('beto@pai.example');
    const doIp = `login-ip:${indiceIp(IP)}`;
    await repetir(9, () => entrar('beto@pai.example', 'errada'));
    expect(total(doIp)).toBe(9);
    await repetir(3, () => entrar('beto@pai.example', ANTIGA));
    expect(total(`login:${hash}:${indiceIp(IP)}`)).toBeUndefined();
    expect(total(`login-email:${hash}`)).toBeUndefined();
    expect(total(doIp)).toBe(9);
    expect((await repetir(10, () => entrar('beto@pai.example', 'errada'))).at(-1).status).toBe(401);
  });

  it('60 erros do mesmo IP (e-mails diferentes) e 100 do mesmo e-mail (IPs diferentes) bloqueiam', async () => {
    for (let i = 0; i < 60; i++) expect((await entrar(`p${i}@x.example`, 'e')).status).toBe(401);
    expect((await entrar('beto@pai.example', ANTIGA)).status).toBe(429);
    for (let i = 0; i < 100; i++) {
      expect((await entrar('dani@cli.example', 'e', { ip: `198.51.100.${i}` })).status).toBe(401);
    }
    expect(await entrar('dani@cli.example', ANTIGA, { ip: '192.0.2.1' })).toMatchObject({
      status: 429,
      body: { segundos: 3600 },
    });
  }, 60_000);

  it('sem IP: usa sem-ip e não conta por IP', async () => {
    await entrar('beto@pai.example', 'errada', { ip: null });
    expect(
      db()
        .linhas('tentativas_acesso')
        .map((x) => x.chave)
        .sort()
    ).toEqual([`login-email:${indiceEmail('beto@pai.example')}`, `login:${indiceEmail('beto@pai.example')}:sem-ip`]);
  });

  it('nenhuma chave nem log tem o e-mail ou o IP em claro', async () => {
    await repetir(11, () => entrar('beto@pai.example', 'errada'));
    const gravado = JSON.stringify(db().linhas('tentativas_acesso'));
    // eslint-disable-next-line no-console
    const logs = JSON.stringify([...console.warn.mock.calls, ...console.error.mock.calls, ...console.log.mock.calls]);
    for (const texto of [gravado, logs]) {
      expect(texto).not.toContain('beto');
      expect(texto).not.toContain(IP);
    }
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(logs).not.toContain(indiceIp(IP));
  });

  it('falha ao contar = 500 sem conferir a senha; falha ao liberar não derruba o login', async () => {
    falhar.rpc = 'registrar_tentativas';
    expect((await entrar('beto@pai.example', ANTIGA)).status).toBe(500);
    falhar.rpc = 'liberar_tentativas';
    expect((await entrar('beto@pai.example', ANTIGA)).status).toBe(200);
  });
});

describe('changePassword', () => {
  it('11ª senha atual errada = 429, mesmo com a certa; acertar zera', async () => {
    const trocar = (senhaAtual, token = tk.beto) => acc({ type: 'changePassword', senhaAtual, novaSenha: NOVA }, token);
    const erros = await repetir(10, () => trocar('errada'));
    expect(erros.every((r) => r.status === 400 && r.body.code === 'senha_atual_incorreta')).toBe(true);
    expect(await trocar(ANTIGA)).toMatchObject({ status: 429, body: { code: 'muitas_tentativas', segundos: 900 } });
    expect(u(BETO).senha).toBe(HASH);
    // Só esta pessoa.
    expect((await trocar(ANTIGA, tk.dani)).status).toBe(200);
    expect(total(`senha-atual:${DANI}`)).toBeUndefined();
  });

  it('avisa por e-mail (idioma da pessoa, horário de Brasília, sem token) e grava o evento', async () => {
    await acc({ type: 'changePassword', senhaAtual: ANTIGA, novaSenha: NOVA }, tk.beto);
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({
      to: 'beto@pai.example',
      subject: 'Sua senha do iSendIt foi alterada',
      tipo: 'seguranca',
    });
    expect(emails[0].text).toContain('27 de dezembro de 2026 às 12:30 (horário de Brasília)');
    expect(emails[0].text).toContain('Chrome · Windows');
    expect(emails[0].text).toContain('/login');
    expect(emails[0].html + emails[0].text).not.toContain('token');
    expect(eventos()).toMatchObject([{ usuario_id: BETO, tipo: 'senha_alterada' }]);

    await acc({ type: 'changePassword', senhaAtual: ANTIGA, novaSenha: NOVA }, tk.dani);
    expect(emails[1].subject).toBe('Your iSendIt password was changed');
  });

  it('o e-mail falhando não derruba a troca; o navegador sai escapado', async () => {
    falhar.email = true;
    expect((await acc({ type: 'changePassword', senhaAtual: ANTIGA, novaSenha: NOVA }, tk.beto)).status).toBe(200);
    expect(emailDeSeguranca('pt-BR', 'senhaAlterada', { navegador: '<b>x' }).html).toContain('&lt;b&gt;x');
  });
});

describe('redefinição e convite', () => {
  it('redefinir avisa e grava senha_redefinida; o aceite do convite só grava login, sem e-mail', async () => {
    const token = assinarReset({ uuid: BETO, senhaHash: HASH });
    expect((await acc({ type: 'setNewPassword', token, newPassword: NOVA })).status).toBe(200);
    expect(eventos()).toMatchObject([{ usuario_id: BETO, tipo: 'senha_redefinida' }]);
    expect(emails.map((e) => e.to)).toEqual(['beto@pai.example']);

    const convite = assinarConvite({ uuid: CARLA, senhaHash: HASH });
    expect((await acc({ type: 'acceptConvite', token: convite, newPassword: NOVA })).status).toBe(200);
    expect(eventos().at(-1)).toMatchObject({ usuario_id: CARLA, tipo: 'login' });
    expect(emails).toHaveLength(1);
  });
});

describe('encerrarOutrasSessoes', () => {
  it('token antigo 401, novo 200; não mexe em outro usuário da empresa', async () => {
    const r = await acc({ type: 'encerrarOutrasSessoes', id: PAI }, tk.beto);
    expect(r).toMatchObject({ status: 200, body: { message: 'Você saiu dos outros dispositivos.' } });
    expect((await acc({ type: 'me' }, tk.beto)).status).toBe(401);
    expect((await acc({ type: 'me' }, r.body.token)).status).toBe(200);
    expect((await acc({ type: 'me' }, tk.pai)).status).toBe(200);
    expect(eventos()).toMatchObject([{ usuario_id: BETO, tipo: 'sessoes_encerradas' }]);
  });

  /** Outra mudança de versão entre a leitura e a gravação, `vezes` vezes. */
  const comCorrida = (vezes) => {
    const original = db().from;
    let faltam = vezes;
    vi.spyOn(db(), 'from').mockImplementation((tabela) => {
      const q = original(tabela);
      const update = q.update.bind(q);
      q.update = (valores) => {
        if (faltam-- > 0) u(BETO).sessao_versao += 1;
        return update(valores);
      };
      return q;
    });
  };

  it('perdeu a corrida uma vez: tenta de novo; duas: 409 sem token', async () => {
    comCorrida(1);
    const r = await acc({ type: 'encerrarOutrasSessoes' }, tk.beto);
    expect(r.status).toBe(200);
    expect(u(BETO).sessao_versao).toBe(3);
    expect((await acc({ type: 'me' }, r.body.token)).status).toBe(200);

    vi.mocked(db().from).mockRestore();
    comCorrida(2);
    expect(await acc({ type: 'encerrarOutrasSessoes' }, r.body.token)).toMatchObject({
      status: 409,
      body: { code: 'sessoes_conflito' },
    });
  });
});

describe('atividadeSeguranca', () => {
  it('só os da própria pessoa, até 10, do mais novo para o mais velho, sem IP', async () => {
    await entrar('dani@cli.example', ANTIGA);
    await repetir(12, () => entrar('beto@pai.example', ANTIGA));
    const { token } = (await acc({ type: 'encerrarOutrasSessoes' }, tk.beto)).body;
    const r = await acc({ type: 'atividadeSeguranca' }, token);
    expect(r.body).toHaveLength(10);
    expect(r.body[0]).toEqual({
      id: expect.any(Number),
      tipo: 'sessoes_encerradas',
      navegador: 'Chrome · Windows',
      pais: 'BR',
      em: '2026-12-27T15:30:00.000Z',
    });
    const ids = r.body.map((e) => e.id);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    expect((await acc({ type: 'atividadeSeguranca' }, tk.dani)).body).toHaveLength(1);
    expect(JSON.stringify(eventos())).not.toContain(IP);
  });

  it('funciona com a conta inativa', async () => {
    Object.assign(
      db()
        .linhas('empresas')
        .find((e) => e.uuid === PAI),
      { plano: 'pro', acesso_ate: '2026-12-01T00:00:00Z' }
    );
    expect((await acc({ type: 'listUsuarios' }, tk.pai)).body.code).toBe('conta_inativa');
    expect((await acc({ type: 'atividadeSeguranca' }, tk.beto)).status).toBe(200);
    expect((await acc({ type: 'encerrarOutrasSessoes' }, tk.dani)).status).toBe(200);
  });

  it('erro ao gravar o evento (resposta ou rede) não derruba o login', async () => {
    for (const rpc of ['registrar_evento_seguranca', 'registrar_evento_seguranca:lanca']) {
      falhar.rpc = rpc;
      expect((await entrar('beto@pai.example', ANTIGA)).status).toBe(200);
    }
    expect(eventos()).toHaveLength(0);
    expect(console.error).toHaveBeenCalledTimes(2);
  });
});
