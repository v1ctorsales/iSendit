import { describe, expect, it } from 'vitest';
import en from '@/i18n/dicionarios/en/app';
import pt from '@/i18n/dicionarios/pt-BR/app';
import { criarT } from '@/i18n/traduzir';
import { INITIAL, reducer } from '@/features/regras/regra-estado';
import { INITIAL as OBJETO, reducer as objetoReducer } from '@/features/objetos/objeto-estado';
import { INITIAL as VPN, reducer as vpnReducer } from '@/features/vpn/vpn-estado';
import { tirarSegredos } from '@/lib/segredos';
import {
  apelidoParaLembrar,
  blocosDaResposta,
  chaveDaPergunta,
  CONVERSA_INICIAL,
  conversaReducer,
  ehConfirmacao,
  mudancasDaEscolha,
  naoUsadosDe,
  perguntasAbertas,
  perguntaSuperada,
  prepararResposta,
  proximoPasso,
  respostaSemPedido,
  semProtocolo,
  temConversa,
  valoresDoObjeto,
} from './conversa-estado';
import { nomeSugerido } from './nome-da-regra';
import { comTentativa } from './nome-livre';
import { TIPOS } from './tipos';

const t = criarT({ dicionario: pt, locale: 'pt-BR' });
const tEn = criarT({ dicionario: en, locale: 'en-US' });
const INTERFACES = [{ nome: 'any' }, { nome: 'port1 (alias: LAN)' }, { nome: 'dmz', tipo: 'zona', membros: ['port5'] }];
const VAZIO = { regra: INITIAL, objeto: OBJETO, vpn: VPN };
const resposta = (extra) => ({
  conversaId: 'c1',
  assuntoFora: 'nenhum',
  pergunta: '',
  variasRegras: false,
  mudancas: [],
  removidos: [],
  naoUsados: [],
  ...extra,
});
const preparar = (extra, form, { tipo = 'regra', abriu = false } = {}) =>
  prepararResposta(TIPOS[tipo], form ?? VAZIO[tipo], resposta(extra), INTERFACES, abriu);
const blocosDe = (extra, { form, tradutor = t, tipo = 'regra', abriu } = {}) =>
  blocosDaResposta(tradutor, TIPOS[tipo], preparar(extra, form, { tipo, abriu }), 'ao lado');
const textos = (extra, opcoes) => blocosDe(extra, opcoes).map((b) => [b.tipo, b.texto]);
/** O texto do primeiro bloco nos dois idiomas. */
const nosDois = (extra, opcoes) => [t, tEn].map((tradutor) => textos(extra, { ...opcoes, tradutor })[0][1]);
const ok = (campo, termo, via, ...nomes) => ({ campo, termo, via, situacao: 'preenchido', nomes });

describe('mensagens por situação', () => {
  it('preenchido: o nome e como achou', () => {
    expect(
      textos({
        mudancas: [
          ok('destino', 'ERP', 'apelido', 'SRV-TOTVS-01'),
          ok('origem', '10.0.0.5', 'ip', 'PC-ANA'),
          ok('interfaceOrigem', 'lan', 'nome', 'port1'),
          { campo: 'action', termo: 'x', situacao: 'preenchido', valor: 'deny' },
          { campo: 'logTodo', termo: 'x', situacao: 'preenchido', valor: true },
          { campo: 'desc', termo: 'x', situacao: 'preenchido', valor: 'mudança do mês' },
        ],
      })
    ).toEqual([
      ['preenchido', 'Destino: SRV-TOTVS-01, pelo apelido ERP'],
      ['preenchido', 'Origem: PC-ANA, pelo endereço 10.0.0.5'],
      ['preenchido', 'Interface de origem: port1, pelo nome'],
      ['preenchido', 'Ação: Negar'],
      ['preenchido', 'Log: todo o tráfego'],
      ['preenchido', 'Descrição: mudança do mês'],
    ]);
  });

  it('qualquer: alerta com "libera" ou, com Negar, "bloqueia"', () => {
    const qualquer = ok('origem', '*', 'qualquer', 'all');
    expect(textos({ mudancas: [qualquer] })).toEqual([
      ['alerta', 'Origem: all. Isso libera para qualquer endereço. Confira.'],
    ]);
    expect(textos({ mudancas: [qualquer] }, { form: { ...INITIAL, action: 'deny' } })[0][1]).toContain('bloqueia');
    expect(textos({ mudancas: [ok('portas', '*', 'qualquer', 'ALL')] })[0][1]).toContain('qualquer serviço');
  });

  it('escolher: a pergunta, as opções e quantas ficaram de fora', () => {
    const m = {
      campo: 'destino',
      termo: 'ERP',
      situacao: 'escolher',
      opcoes: [{ nome: 'A', info: 'set subnet 1' }, { nome: 'B' }],
      total: 11,
    };
    const [bloco] = blocosDe({ mudancas: [m] });
    expect(bloco.texto).toBe('Achei 11 opções para ERP no destino. Qual é?');
    expect(bloco.mais).toBe('Mostro 2 de 11. Se não for nenhuma destas, procure no campo ao lado.');
    expect(bloco.opcoes.map((o) => o.rotulo)).toEqual(['A', 'B']);
    const [uma] = blocosDe({ mudancas: [{ ...m, opcoes: [{ nome: 'A' }], total: 1 }] });
    expect(uma).toMatchObject({ texto: 'Achei 1 opção parecida com ERP no destino. É esta?', mais: null });
  });

  it('internet: oferece `all`, ou aponta o campo quando ele não existe', () => {
    const m = { campo: 'destino', termo: 'internet', situacao: 'escolher', conferirInterface: 'interfaceDestino' };
    expect(textos({ mudancas: [{ ...m, opcoes: [{ nome: 'all' }], total: 1 }] })[0][1]).toContain(
      'é all, que vale para qualquer endereço'
    );
    expect(textos({ mudancas: [{ ...m, opcoes: [], total: 0 }] })[0][1]).toBe(
      'Não achei um objeto para internet no destino. Escolha no campo ao lado.'
    );
  });

  it('ordem: preenchido, tirado, alerta, escolher, não encontrado, pergunta e várias regras', () => {
    const form = reducer(INITIAL, { type: 'aplicarIa', mudancas: [ok('users', 'ana', 'nome', 'ana')] });
    const blocos = textos(
      {
        pergunta: '<b>Quem</b> inicia o acesso?',
        variasRegras: true,
        removidos: [{ campo: 'users', termo: 'Ana' }],
        mudancas: [
          { campo: 'destino', termo: '10.0.0.50', situacao: 'nao_encontrado' },
          { campo: 'destino', termo: 'ERP', situacao: 'escolher', opcoes: [{ nome: 'A' }, { nome: 'B' }], total: 2 },
          ok('origem', '*', 'qualquer', 'all'),
          ok('portas', 'https', 'nome', 'HTTPS'),
        ],
      },
      { form }
    );
    expect(blocos.map(([tipo]) => tipo)).toEqual([
      'preenchido',
      'tirado',
      'alerta',
      'escolher',
      'naoEncontrado',
      'pergunta',
      'texto',
    ]);
    expect(blocos[1][1]).toBe('Tirei: ana (Usuário)');
    expect(blocos[4][1]).toBe('Não achei 10.0.0.50 nesta localidade.');
    // O texto livre sai como veio, para ser mostrado como texto puro.
    expect(blocos[5][1]).toBe('<b>Quem</b> inicia o acesso?');
    expect(blocos[6][1]).toBe('Preparei a primeira. Crie esta e depois peça a outra.');
  });

  it('naoUsados: os termos como vieram, nos três tipos; não abre pergunta', () => {
    const naoUsados = [
      { termo: 'ESTAGIO', tipo: 'grupo_usuario' },
      { termo: '<b>10.0.0.9</b>', tipo: 'ip' },
    ];
    for (const tipo of ['regra', 'objeto', 'vpn']) {
      const blocos = blocosDe({ naoUsados }, { tipo });
      expect(blocos).toEqual([{ tipo: 'naoUsados', termos: ['ESTAGIO', '<b>10.0.0.9</b>'] }]);
      expect(perguntasAbertas(TIPOS[tipo], blocos, {})).toEqual([]);
    }
    expect(t('ia.naoUsados', { termos: 'ESTAGIO' })).toBe(
      'Não usei no formulário: ESTAGIO. Confira se falta preencher algum campo.'
    );
    expect(tEn('ia.naoUsados', { termos: 'ESTAGIO' })).toContain('I did not use this in the form: ESTAGIO.');
  });

  it('interface não informada e descrição já escrita não viram mensagem', () => {
    const mudancas = [
      { campo: 'interfaceOrigem', termo: '', situacao: 'escolher', opcoes: [], total: 12 },
      { campo: 'desc', termo: 'x', situacao: 'preenchido', valor: 'nova' },
    ];
    expect(textos({ mudancas }, { form: { ...INITIAL, desc: 'minha' } })).toEqual([['texto', 'Nada mudou na regra.']]);
  });

  it('indefinido: a pergunta e um botão por tipo', () => {
    const sem = (extra, tradutor = t) =>
      blocosDaResposta(tradutor, null, respostaSemPedido(resposta(extra)), 'ao lado').map((b) => [b.tipo, b.texto]);
    expect(sem({ tipoDetectado: 'indefinido', pergunta: 'O quê?' })).toEqual([
      ['pergunta', 'O quê?'],
      ['tipos', undefined],
    ]);
    expect(sem({ tipoDetectado: 'indefinido' })[0][1]).toBe('O que você quer pedir?');
    const fora = (assuntoFora, tradutor) => sem({ tipoDetectado: 'fora', assuntoFora }, tradutor);
    expect(fora('vpn_outro_tipo')[0][1]).toContain('VPN entre redes');
    expect(fora('nat')[0][1]).toContain('O NAT se ajusta no formulário de regra');
    expect(fora('alterar_ou_excluir')[0][1]).toContain('só crio pedidos novos');
    expect(fora('alterar_ou_excluir', tEn)[0][1]).toContain('I only create new requests');
    expect(fora('nenhum')).toHaveLength(1);
    expect(sem({ tipoDetectado: 'duvida' })[0][0]).toBe('texto');
  });

  it('outro tipo no meio do pedido: só pergunta', () => {
    const [b] = blocosDaResposta(t, null, respostaSemPedido(resposta(), { sugerido: 'objeto' }), 'ao lado');
    expect(b).toMatchObject({
      tipo: 'trocar',
      para: 'objeto',
      texto: 'Isso parece um objeto novo. O que você quer fazer?',
    });
  });

  it('o que entendeu vem primeiro, só quando o formulário entra', () => {
    expect(textos({}, { tipo: 'vpn', abriu: true })).toEqual([
      ['entendi', 'Entendi: uma VPN IPsec.'],
      ['texto', 'Não escreva a chave aqui. Quem aplicar o script informa a chave na hora de copiar.'],
    ]);
    expect(textos({}, { tipo: 'vpn', abriu: true, tradutor: tEn })[0][1]).toBe('Got it: an IPsec VPN.');
    expect(textos({}, { tipo: 'vpn' })).toEqual([['texto', 'Nada mudou na VPN.']]);
  });
});

describe('mensagens de objeto e VPN, nos dois idiomas', () => {
  const objeto = { tipo: 'objeto' };
  const vpn = { tipo: 'vpn' };
  const valor = (campo, v, extra) => ({ campo, termo: 'x', situacao: 'valor', valor: v, ...extra });
  const recusado = (campo, termo, opcoes = []) => ({ campo, termo, situacao: 'nao_suportado', opcoes });

  it('valor, com e sem a máscara dita', () => {
    const rede = { ip: '10.0.5.0', masc: '/24' };
    expect(nosDois({ mudancas: [valor('ip', rede)] }, objeto)).toEqual(['IP: 10.0.5.0/24', 'IP: 10.0.5.0/24']);
    const host = valor('ip', { ip: '10.0.5.7', masc: '/32' }, { via: 'sem_mascara' });
    expect(nosDois({ mudancas: [host] }, objeto)).toEqual([
      '10.0.5.7/32, um endereço só. Se for uma rede, diga a máscara.',
      '10.0.5.7/32, a single address. If it is a network, say the mask.',
    ]);
    const linhas = [{ protocolo: 'TCP', portas: '8443', portaOrigem: '' }];
    expect(textos({ mudancas: [valor('linhasServico', linhas)] }, objeto)[0][1]).toBe('Portas: TCP 8443');
    expect(textos({ mudancas: [valor('fase1Proposta', 'aes256-sha256')] }, vpn)[0][1]).toContain('Proposta da fase 1');
    // O tipo do serviço e o interruptor das portas já aparecem nos outros campos.
    expect(textos({ mudancas: [valor('vip.portForward', true)] }, objeto)).toEqual([
      ['texto', 'Nada mudou no objeto.'],
    ]);
  });

  it('valor_invalido: o que foi escrito e o que se espera', () => {
    const invalido = (campo, termo, motivo) => ({ campo, termo, situacao: 'valor_invalido', motivo });
    expect(nosDois({ mudancas: [invalido('ip', '10.0.5.300', 'ip')] }, objeto)).toEqual([
      'Não usei 10.0.5.300 em IP. Escreva um IPv4, com ou sem máscara, como 10.0.5.7 ou 10.0.5.0/24.',
      'I did not use 10.0.5.300 in IP. Write an IPv4, with or without a mask, such as 10.0.5.7 or 10.0.5.0/24.',
    ]);
    expect(textos({ mudancas: [invalido('vip.extip', '1', 'ip')] }, objeto)[0][1]).toContain('sem máscara');
    const motivos =
      'ip dominio mac max numero tamanho membro_proprio porta quantidade faixa obrigatorio invalida origem repetida peer nome_vpn tempo proposta dh ike dpd';
    for (const motivo of motivos.split(' ')) {
      for (const texto of nosDois({ mudancas: [invalido('desc', 'x', motivo)] }, vpn))
        expect(texto).not.toContain('ia.');
    }
  });

  it('nao_suportado: a VPN lembra que os dois lados são iguais', () => {
    const opcoes = [{ nome: 'AES256-SHA256', valor: 'aes256-sha256' }];
    const [pt1, en1] = nosDois({ mudancas: [recusado('fase1Proposta', 'SHA1', opcoes)] }, vpn);
    expect(pt1).toBe(
      'O iSendIt não oferece SHA1 na fase 1. Os dois lados precisam ser iguais: combine com o outro lado uma destas opções:'
    );
    expect(en1).toContain('Both sides must match');
    const [bloco] = blocosDe({ mudancas: [recusado('fase1Proposta', 'SHA1', opcoes)] }, vpn);
    expect(bloco).toMatchObject({ tipo: 'escolher', alerta: true, semNenhuma: true });
    expect(textos({ mudancas: [recusado('peer', 'vpn.x.com')] }, vpn)).toEqual([
      ['alerta', 'O iSendIt só aceita o IP do outro lado, não um domínio como vpn.x.com.'],
    ]);
    expect(textos({ mudancas: [recusado('redesLocais', 'all')] }, vpn)[0][1]).toBe(
      'Não dá para usar all nas redes locais: numa VPN só entram sub-redes.'
    );
    expect(textos({ mudancas: [recusado('interfaceLocal', 'any')] }, vpn)[0][1]).toContain('não pode ser any');
  });

  it('faixa de IPs: vira IP pool com um clique', () => {
    const faixa = recusado('ip', '203.0.113.10 - 203.0.113.20', [{ nome: 'ippool', valor: 'ippool' }]);
    const [bloco] = blocosDe({ mudancas: [faixa] }, objeto);
    expect(bloco.opcoes[0].rotulo).toBe('IP Pool');
    const form = objetoReducer(OBJETO, {
      type: 'aplicarIa',
      mudancas: mudancasDaEscolha(TIPOS.objeto, bloco, bloco.opcoes[0]),
    });
    expect(form).toMatchObject({ tipo: 'ippool', ippool: { inicio: '203.0.113.10', fim: '203.0.113.20' } });
  });

  it('jaExiste: pergunta antes de criar outro', () => {
    const m = valor('ip', { ip: '10.0.5.7', masc: '/32' }, { jaExiste: 'SRV-BI' });
    const blocos = blocosDe({ mudancas: [m] }, objeto);
    expect(blocos.map((b) => b.tipo)).toEqual(['preenchido', 'jaExiste']);
    expect(blocos[1].texto).toContain('Já existe SRV-BI');
    expect(perguntasAbertas(TIPOS.objeto, blocos, {})).toHaveLength(1);
    expect(perguntasAbertas(TIPOS.objeto, blocos, { [blocos[1].chave]: { criar: true } })).toEqual([]);
  });

  it('aviso da localidade: na primeira resposta, com o texto do formulário', () => {
    expect(textos({ aviso: 'sem_wan' }, { ...vpn, abriu: true })[1]).toEqual(['alerta', t('formularios.vpn.semWan')]);
    for (const [motivo, chave] of Object.entries({ central_nat: 'central', reimportar: 'reimportar' })) {
      expect(textos({ aviso: 'nat_indisponivel', motivo }, { ...objeto, abriu: true })[1]).toEqual([
        'alerta',
        t(`formularios.regra.nat.${chave}`),
      ]);
    }
  });

  it('tipo e protocolo em dúvida', () => {
    const escolher = (campo, termo, opcoes) => ({ campo, termo, situacao: 'escolher', opcoes, total: opcoes.length });
    const tipo = escolher('tipo', '', [
      { nome: 'ip', valor: 'ip' },
      { nome: 'fqdn', valor: 'fqdn' },
    ]);
    const [bloco] = blocosDe({ mudancas: [tipo] }, objeto);
    expect(bloco).toMatchObject({ texto: 'Que tipo de objeto você quer criar?', semNenhuma: true });
    // Tipo já decidido: a pergunta não volta.
    expect(preparar({ mudancas: [tipo] }, { ...OBJETO, tipoDecidido: true }, objeto).mudancas).toEqual([]);
    const linhas = escolher('linhasServico', '8443', [{ nome: 'TCP 8443', valor: [] }]);
    expect(nosDois({ mudancas: [linhas] }, objeto)).toEqual([
      'Qual é o protocolo de 8443?',
      'What is the protocol of 8443?',
    ]);
  });

  it('rede que falta: pede pelo painel e lembra o bloqueio uma vez; membro de grupo não tem painel', () => {
    const falta = (campo, novoObjeto) => ({ campo, termo: '192.168.60.0/24', situacao: 'nao_encontrado', novoObjeto });
    const rede = falta('redesRemotas', { tipo: 'ip', ip: '192.168.60.0', masc: '/24' });
    const responder = (s, id) =>
      conversaReducer(s, { type: 'respondeu', id, resposta: preparar({ mudancas: [rede] }, undefined, vpn) });
    const s = responder(responder(CONVERSA_INICIAL, 'm1'), 'm2');
    const tiposDos = (m) => blocosDaResposta(t, TIPOS.vpn, m.resposta, 'ao lado').map((b) => b.tipo);
    expect(tiposDos(s.mensagens[0])).toEqual(['naoEncontrado', 'texto']);
    expect(tiposDos(s.mensagens[1])).toEqual(['naoEncontrado']);
    expect(blocosDe({ mudancas: [falta('membros', { tipo: 'ip' })] }, objeto)[0].novoObjeto).toBeNull();
  });

  it('pronta: a VPN diz a criptografia padrão, e o VIP lembra a regra', () => {
    const pronta = (tipo, form) => TIPOS[tipo].aoFicarPronta(t, { form });
    expect(pronta('vpn', VPN)).toMatch(/^Usei o padrão: .+ Confira se o outro lado usa o mesmo\.$/);
    const comDh = vpnReducer(VPN, { type: 'aplicarIa', mudancas: [valor('fase1Dh', '19')] });
    expect(pronta('vpn', comDh)).toBeNull();
    expect(pronta('objeto', { ...OBJETO, tipo: 'vip' })).toContain('peça a regra');
    expect(pronta('objeto', OBJETO)).toBeNull();
  });

  it('o que a pessoa preencheu fica, e a conversa diz', () => {
    const form = vpnReducer(VPN, { type: 'set', field: 'peer', value: '198.51.100.7' });
    const r = preparar({ mudancas: [valor('peer', '192.0.2.10')] }, form, vpn);
    expect(r).toMatchObject({ mudancas: [], mantidos: ['peer'] });
    expect(blocosDaResposta(t, TIPOS.vpn, r, 'ao lado')).toEqual([
      { tipo: 'texto', texto: 'Você já tinha preenchido IP do peer: não mudei.' },
    ]);
  });
});

describe('prepararResposta', () => {
  it('devolve às interfaces o nome da lista, com o alias', () => {
    const r = preparar({
      mudancas: [
        ok('interfaceOrigem', 'lan', 'nome', 'port1'),
        { campo: 'interfaceDestino', termo: 'x', situacao: 'escolher', opcoes: [{ nome: 'port1' }], total: 1 },
      ],
    });
    expect(r.mudancas[0].nomes).toEqual(['port1 (alias: LAN)']);
    expect(r.mudancas[1].opcoes[0].nome).toBe('port1 (alias: LAN)');
  });

  it('não diz que tirou o que volta na mesma resposta ou é da pessoa', () => {
    let form = reducer(INITIAL, { type: 'set', field: 'origem', value: ['LAN'] });
    form = reducer(form, { type: 'aplicarIa', mudancas: [ok('origem', 'rede', 'nome', 'LAN', 'DMZ', 'WIFI')] });
    const r = preparar(
      { removidos: [{ campo: 'origem', termo: 'rede' }], mudancas: [ok('origem', 'wifi', 'nome', 'WIFI')] },
      form
    );
    expect(r.tirados).toEqual([{ campo: 'origem', nomes: ['DMZ'] }]);
  });
});

describe('próximo passo', () => {
  const { regra, objeto } = TIPOS;
  const regraCom = (missing, interfaces = INTERFACES) =>
    regra.faltas({ missing, interfaces: { data: interfaces } }, (c) => c);
  const IF = ['regra-if-origem', 'f.ifOrigem'];
  const NOME = ['regra-nome', 'f.nome'];
  it('interface em falta traz botões, sem `any`; com muitas, aponta o campo', () => {
    expect(proximoPasso(regra, regraCom([IF, NOME]), [])).toMatchObject({
      tipo: 'interface',
      campo: 'interfaceOrigem',
      opcoes: [
        { valor: 'port1 (alias: LAN)', nome: 'port1', info: 'LAN' },
        { nome: 'dmz', info: 'port5' },
      ],
    });
    const muitas = Array.from({ length: 9 }, (_, i) => ({ nome: `port${i}` }));
    expect(proximoPasso(regra, regraCom([IF], muitas), []).opcoes).toEqual([]);
  });
  it('não repete o que uma pergunta aberta já trata, nem diz que está pronta', () => {
    const abertas = [{ tipo: 'escolher', campo: 'destino' }];
    expect(proximoPasso(regra, regraCom([['regra-obj-destino', 'x'], NOME]), abertas, true)).toBeNull();
    expect(proximoPasso(regra, [], [], true)).toBeNull();
    expect(proximoPasso(regra, [], [])).toEqual({ tipo: 'pronta' });
    expect(proximoPasso(regra, regraCom([NOME]), [])).toEqual({ tipo: 'campo', id: 'regra-nome', texto: 'f.nome' });
  });
  it('objeto: o nome por último, menos nos grupos; sem tipo, nada mais importa', () => {
    const problems = [
      ['obj-nome', 'o nome'],
      ['obj-ip', 'o IP'],
    ];
    expect(proximoPasso(objeto, objeto.faltas({ problems, ehGrupo: false }), []).id).toBe('obj-ip');
    expect(proximoPasso(objeto, objeto.faltas({ problems, ehGrupo: true }), []).id).toBe('obj-nome');
    expect(proximoPasso(objeto, objeto.faltas({ problems }), [{ campo: 'tipo' }])).toBeNull();
  });
});

describe('a conversa', () => {
  const ESCOLHER = { campo: 'destino', termo: 'ERP', situacao: 'escolher', opcoes: [{ nome: 'A' }], total: 1 };
  const rodar = (...eventos) => eventos.reduce(conversaReducer, CONVERSA_INICIAL);
  const enviou = (id) => ({ type: 'enviou', id, texto: 'oi' });
  const respondeu = (id, extra) => ({ type: 'respondeu', id, resposta: preparar(extra) });

  it('erro: a bolha sai, a conversa e a escolha feita ficam', () => {
    const chave = chaveDaPergunta(ESCOLHER);
    const s = rodar(
      enviou('m1'),
      respondeu('m1', { mudancas: [ESCOLHER] }),
      { type: 'escolheu', id: 'm1-r', chave, escolha: { nome: 'A' } },
      enviou('m2'),
      { type: 'falhou', id: 'm2', erro: { code: 'ia_limite', texto: 'x' } }
    );
    expect(s.mensagens.map((m) => m.id)).toEqual(['m1', 'm1-r', 'm2-e']);
    expect(s).toMatchObject({ conversaId: 'c1', encerrada: false, semCota: false });
    const blocos = blocosDaResposta(t, TIPOS.regra, s.mensagens[1].resposta, 'ao lado');
    expect(perguntasAbertas(TIPOS.regra, blocos, {})).toHaveLength(1);
    expect(perguntasAbertas(TIPOS.regra, blocos, s.mensagens[1].escolhas)).toEqual([]);
    // O erro sai na próxima mensagem.
    expect(conversaReducer(s, enviou('m3')).mensagens.map((m) => m.id)).toEqual(['m1', 'm1-r', 'm3']);
  });

  it('conversa longa encerra; a cota acabada sobrevive ao Recomeçar', () => {
    const falhou = (code) => ({ type: 'falhou', id: 'm1', erro: { code, texto: 'x' } });
    expect(rodar(enviou('m1'), falhou('conversa_longa')).encerrada).toBe(true);
    expect(rodar(enviou('m1'), falhou('ia_cota'), { type: 'recomecar' })).toMatchObject({
      mensagens: [],
      semCota: true,
    });
  });

  it('pergunta repetida ou removida depois deixa de valer', () => {
    const s = rodar(enviou('m1'), respondeu('m1', { mudancas: [ESCOLHER] }), enviou('m2'), respondeu('m2', {}));
    expect(perguntaSuperada(s.mensagens, 'm1-r', ESCOLHER)).toBe(false);
    const depois = conversaReducer(s, respondeu('m3', { removidos: [{ campo: 'destino', termo: 'erp' }] }));
    expect(perguntaSuperada(depois.mensagens, 'm1-r', ESCOLHER)).toBe(true);
  });
});

describe('IA fora do ar', () => {
  const falhou = (id, code) => ({ type: 'falhou', id, erro: { code, texto: 'x' } });
  const rodar = (...eventos) => eventos.reduce(conversaReducer, CONVERSA_INICIAL);
  it('oferece os formulários na hora, ou depois de duas mensagens não entendidas seguidas', () => {
    for (const code of ['ia_cota', 'ia_limite', 'ia_indisponivel'])
      expect(rodar(falhou('m1', code)).semSaida).toBe(true);
    const nao = (id) => falhou(id, 'ia_nao_entendeu');
    expect(rodar(nao('m1')).semSaida).toBe(false);
    expect(rodar(nao('m1'), nao('m2')).semSaida).toBe(true);
    const respondeu = { type: 'respondeu', id: 'm2', resposta: preparar({}) };
    expect(rodar(nao('m1'), respondeu, nao('m3')).semSaida).toBe(false);
  });
});

describe('conversa nova', () => {
  it('começa com a tarefa criada, que não conta como conversa a perder', () => {
    const criado = { id: 42, numero: 42, varios: true };
    const s = conversaReducer(CONVERSA_INICIAL, { type: 'recomecar', id: 'n1', primeira: { criado } });
    expect(s.mensagens).toMatchObject([{ id: 'n1-r', criado }]);
    expect(temConversa(s)).toBe(false);
    expect(temConversa(conversaReducer(s, { type: 'enviou', id: 'm1', texto: 'oi' }))).toBe(true);
  });
});

describe('naoUsados', () => {
  const comNaoUsados = (tipo, ...termos) =>
    conversaReducer(CONVERSA_INICIAL, {
      type: 'respondeu',
      id: 'm1',
      resposta: preparar({ naoUsados: termos.map((termo) => ({ termo, tipo: 'nome' })) }, undefined, { tipo }),
    });
  const objetos = [{ nome: 'PC-BIA', info: 'set subnet 10.0.0.9 255.255.255.255' }];

  it('aparece no tipo do pedido e não impede o envio', () => {
    for (const tipo of ['regra', 'objeto', 'vpn']) {
      const { naoUsados } = comNaoUsados(tipo, 'ESTAGIO');
      expect(naoUsadosDe(naoUsados, tipo, VAZIO[tipo], []), tipo).toEqual(['ESTAGIO']);
      const outro = tipo === 'vpn' ? 'regra' : 'vpn';
      expect(naoUsadosDe(naoUsados, outro, VAZIO[outro], [])).toEqual([]);
    }
  });

  it('some quando a pessoa põe o termo num campo, pelo nome ou pelo endereço do objeto', () => {
    const { naoUsados } = comNaoUsados('regra', 'Estagio', '10.0.0.9', 'lan');
    const por = (field, value) => reducer(INITIAL, { type: 'set', field, value });
    const faltam = (form) => naoUsadosDe(naoUsados, 'regra', form, objetos);
    expect(faltam(por('grupos', ['ESTAGIO']))).toEqual(['10.0.0.9', 'lan']);
    expect(faltam(por('origem', ['PC-BIA']))).toEqual(['Estagio', 'lan']);
    // Citar no comentário não é usar.
    expect(faltam(por('desc', 'estagio'))).toHaveLength(3);
    const vpn = vpnReducer(VPN, { type: 'set', field: 'redesLocais', value: ['REDE-A'] });
    expect(naoUsadosDe(comNaoUsados('vpn', 'rede-a').naoUsados, 'vpn', vpn, [])).toEqual([]);
    const objeto = objetoReducer(OBJETO, { type: 'set', field: 'ip', value: '10.0.0.9' });
    expect(naoUsadosDe(comNaoUsados('objeto', '10.0.0.9/32').naoUsados, 'objeto', objeto, [])).toEqual([]);
  });

  it('some quando a pessoa dispensa ou quando a conversa usa o termo', () => {
    const s = comNaoUsados('regra', 'A1', 'B2');
    expect(conversaReducer(s, { type: 'dispensou', termos: ['A1'] }).naoUsados.map((x) => x.termo)).toEqual(['B2']);
    const depois = {
      type: 'respondeu',
      id: 'm2',
      resposta: preparar({ mudancas: [ok('grupos', 'b2', 'nome', 'B2')] }),
    };
    expect(conversaReducer(s, depois).naoUsados.map((x) => x.termo)).toEqual(['A1']);
  });
});

it('conferirInterface: a regra avisa do lado certo; os outros tipos não têm o aviso', () => {
  const m = { campo: 'destino', termo: 'internet', situacao: 'escolher', opcoes: [{ nome: 'all' }], total: 1 };
  const form = reducer(INITIAL, { type: 'aplicarIa', mudancas: [{ ...m, conferirInterface: 'interfaceDestino' }] });
  expect(TIPOS.regra.avisoDoCampo(t, form, 'interfaceDestino')).toBe(
    t('formularios.regra.conferirInterface.interfaceDestino')
  );
  expect(TIPOS.regra.avisoDoCampo(t, form, 'interfaceOrigem')).toBeNull();
  expect(TIPOS.objeto.avisoDoCampo ?? TIPOS.vpn.avisoDoCampo).toBeUndefined();
});

it('segredo: a bolha e o pedido levam o texto já limpo', () => {
  const { texto, tirou } = tirarSegredos('vpn com peer 192.0.2.10, pre-shared key: Teste-123456', []);
  expect(tirou).toBe(true);
  const s = conversaReducer(CONVERSA_INICIAL, { type: 'enviou', id: 'm1', texto });
  expect(JSON.stringify(s)).not.toContain('Teste-123456');
  expect(s.mensagens[0].texto).toContain('[SEGREDO]');
});

it('"sim" e "pode criar" não vão para a IA; um pedido vai', () => {
  for (const s of ['sim', 'Pode criar!', 'pode criar a regra', 'ok, cria', 'yes', 'go ahead', 'create the rule'])
    expect(ehConfirmacao(s, false), s).toBe(true);
  for (const s of ['criar regra para o ERP', 'sim, mas sem o log', 'pode acessar o servidor', 'não'])
    expect(ehConfirmacao(s, false), s).toBe(false);
  expect(ehConfirmacao('sim', true)).toBe(false);
  expect(ehConfirmacao('pode criar', true)).toBe(true);
});

it('apelido só para palavras da pessoa', () => {
  const lembrar = (campo, termo, extra) =>
    apelidoParaLembrar(TIPOS.regra, INITIAL, { campo, termo, ...extra }, 'port1 (alias: LAN)');
  expect(lembrar('interfaceOrigem', 'rede interna')).toEqual({
    tipo: 'interface',
    termo: 'rede interna',
    alvo: 'port1',
  });
  expect(lembrar('portas', 'nota fiscal').tipo).toBe('servico');
  for (const termo of ['10.0.0.1', '10.0.0.0/24', '443', 'erp.loja.com', '*', 'a', 'aa:bb:cc:dd:ee:ff'])
    expect(lembrar('destino', termo), termo).toBeNull();
  expect(lembrar('portas', 'tcp 8443', { novoObjeto: { tipo: 'servico', linhas: [] } })).toBeNull();
  // Só um nome que não existe: continua sendo palavra da pessoa.
  expect(lembrar('portas', 'nota fiscal', { novoObjeto: { tipo: 'servico' } })).not.toBeNull();
});

it('objeto novo: os campos do formulário a partir do que o servidor sugeriu', () => {
  expect(valoresDoObjeto({ tipo: 'ip', ip: '10.0.0.50', masc: '/32' })).toEqual({
    tipo: 'ip',
    nome: 'HOST_10.0.0.50',
    valores: { ip: '10.0.0.50', masc: '/32' },
  });
  expect(valoresDoObjeto({ tipo: 'mac', macs: 'aa:bb:cc:dd:ee:ff' }).valores.macs).toEqual(['aa:bb:cc:dd:ee:ff']);
  expect(valoresDoObjeto({ tipo: 'ip' }, 'PC-NOVO')).toEqual({ tipo: 'ip', nome: 'PC-NOVO' });
  const linhas = [{ protocolo: '', portas: '8443', portaOrigem: '' }];
  expect(valoresDoObjeto({ tipo: 'servico', linhas }).valores.linhasServico).toEqual([
    { id: 1, protocolo: 'TCP', portas: '8443', portaOrigem: '' },
  ]);
  expect(semProtocolo({ linhas })).toBe(true);
  expect(semProtocolo({ linhas: [{ protocolo: 'UDP' }] })).toBe(false);
  expect(semProtocolo(null)).toBe(false);
});

describe('nome sugerido', () => {
  it('maiúsculas, sem acento e com o verbo da ação', () => {
    expect(nomeSugerido({ action: 'accept', destino: 'Servidor de Produção', servico: 'Web-8443' })).toBe(
      'LIBERA_SERVIDOR_DE_PRODUCA_WEB_8443'
    );
    expect(nomeSugerido({ action: 'deny', destino: 'ERP', servico: 'HTTPS' })).toBe('BLOQUEIA_ERP_HTTPS');
    expect(nomeSugerido({ action: 'accept', destino: '', servico: 'HTTPS' })).toBe('');
  });
  it('nunca passa de 35 caracteres, nem com o sufixo', () => {
    const nome = nomeSugerido({ action: 'deny', destino: 'X'.repeat(79), servico: 'Y'.repeat(79) });
    expect(nome).toHaveLength(35);
    expect(comTentativa(nome, 1, 35)).toBe(nome);
    expect(comTentativa(nome, 12, 35)).toMatch(/^.{32}_12$/);
    expect(comTentativa('LIBERA_A_B', 2, 35)).toBe('LIBERA_A_B_2');
  });
});
