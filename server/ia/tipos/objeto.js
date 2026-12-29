/*
 * Tipo de pedido `objeto`: os 8 de Enviar objeto. O que cada chave é: server/ia/tipos/index.js.
 */
import { z } from 'zod';
import { interfacesParaVip, TIPOS_IPPOOL } from '../../fortios/nat.js';
import { problemasDasLinhas, PROTOCOLOS_COM_PORTAS, resumoDasLinhas } from '../../fortios/servico.js';
import { normalizarMac, separarPortas } from '../../net.js';
import { INTERFACE_SEMPRE, MEMBROS_ACEITOS, motivoSemNat } from '../../regra-inventario.js';
import { ehByte, MAX_MACS, MAX_NOME_OBJETO, problemasDoPool, problemasDoVip } from '../../validar-pedido.js';
import {
  apelidosDoTipo,
  candidatoDaInterface,
  candidatoDoObjeto,
  fqdnDe,
  interfaceEmFalta,
  macsDe,
  procurarEndereco,
  procurarInterface,
  procurarNome,
  procurarServico,
} from '../casar.js';
import {
  dobrar,
  intervaloDoInfo,
  lerFaixa,
  lerIpDigitado,
  lerTermo,
  normalizarTermo,
  numeroParaIp,
} from '../termos.js';
import { daLista, diferenca, escolherValor, invalido, naoSuportado, servicoDoTermo, valor } from './comum.js';

export const id = 'objeto';

export const resumo =
  'criar, cadastrar ou agrupar um endereço, serviço ou porta, publicar um servidor na internet ou redirecionar uma porta para ele, sem falar em quem acessa';

export const pistas = [
  /\b(?:cri[ae]r?|cadastr\w*|agrup\w*|create|register|add)\b/,
  /\b(?:objetos?|objects?|grupos?|groups?|vip|pool)\b/,
  /\b(?:public(?:a|ar|ado|acao)|publish\w*|redirecion\w*|redirect\w*|port forward\w*|encaminh\w*)\b/,
];

const CLASSES = ['ip', 'fqdn', 'mac', 'addressGroup', 'servico', 'grupoServico', 'vip', 'ippool'];

export const instrucoes = `- classe: "ip" (um IP ou uma rede), "fqdn" (domínio), "mac", "addressGroup" (grupo de endereços), "servico" (portas), "grupoServico" (grupo de serviços), "vip" (publicar ou redirecionar para um servidor interno), "ippool" (faixa de IPs para NAT de saída). Em dúvida, "".
- nome: só o nome que a pessoa deu ao objeto novo.
- enderecos: IP, rede ou faixa "a-b", com a máscara se foi dita, num termo só ("IP_1 255.0.0.0").
- dominio, macs: o valor do objeto.
- membros: o que entra num grupo, um termo por item, sejam nomes, IPs ou portas.
- servicos: uma linha por protocolo e porta; protocolo só se foi dito. porta_origem é rara.
- icmp_tipo, protocolo_numero: só o número, se foi dito.
- Só no VIP: ip_externo é o endereço público; ip_interno, o servidor publicado (IP ou nome); interface, por onde o acesso entra; porta_externa e porta_interna (só se for outra); protocolo_vip.
- tipo_pool: como foi escrito ("overload", "one-to-one").`;

export const exemplos = `"cadastra a impressora do térreo, IP_1, com o nome PRN-TERREO"
{"tipo":"objeto","assunto_fora":"nenhum","classe":"ip","nome":"PRN-TERREO","enderecos":["IP_1"]}
"redireciona a 8080 tcp do IP_1 pra 80 do NOME_1"
{"tipo":"objeto","assunto_fora":"nenhum","classe":"vip","ip_externo":"IP_1","ip_interno":"NOME_1","porta_externa":"8080","porta_interna":"80","protocolo_vip":"TCP"}`;

export const campos = ({ termo, lista }) => ({
  classe: z.enum([...CLASSES, '']),
  nome: termo,
  enderecos: lista(termo),
  dominio: termo,
  macs: lista(termo),
  membros: lista(termo),
  servicos: lista(
    z.object({ protocolo: z.enum([...PROTOCOLOS_COM_PORTAS, 'ICMP', 'IP', '']), porta: termo, porta_origem: termo })
  ),
  icmp_tipo: termo,
  protocolo_numero: termo,
  ip_externo: termo,
  ip_interno: termo,
  interface: termo,
  porta_externa: termo,
  porta_interna: termo,
  protocolo_vip: z.enum(['TCP', 'UDP', '']),
  tipo_pool: termo,
});

export const soEndereco = ['enderecos', 'dominio', 'macs', 'membros', 'ip_externo', 'ip_interno'];

const LISTAS = ['membros'];
export const camposDoFormulario = [
  ...['tipo', 'nomeObj', 'ip', 'fqdn', 'macs', ...LISTAS, 'desc'],
  ...['tipoServico', 'linhasServico', 'icmpTipo', 'protocoloNumero'],
  ...['extip', 'mappedip', 'extintf', 'portForward', 'protocolo', 'extport', 'mappedport'].map((c) => `vip.${c}`),
  ...['tipo', 'inicio', 'fim'].map((c) => `ippool.${c}`),
];

/* ------------------------------------------------------------------ */
/* Classe                                                              */
/* ------------------------------------------------------------------ */

const algum = (...valores) => valores.some((v) => (Array.isArray(v) ? v.length > 0 : Boolean(v)));

/** As classes que os dados pedem por si: um domínio é um FQDN, uma faixa é um IP pool. */
function classesDosDados(p) {
  const faixas = p.enderecos.filter((e) => lerFaixa(e));
  const dados = {
    ip: p.enderecos.length > faixas.length,
    fqdn: algum(p.dominio),
    mac: algum(p.macs),
    addressGroup: algum(p.membros),
    servico: algum(p.servicos, p.icmp_tipo, p.protocolo_numero),
    grupoServico: algum(p.membros),
    vip: algum(p.ip_externo, p.ip_interno, p.porta_externa, p.porta_interna),
    ippool: algum(faixas, p.tipo_pool),
  };
  return CLASSES.filter((c) => dados[c]);
}

/** Dados que cabem numa classe dita pela pessoa, além dos dela: um grupo aceita endereços soltos. */
const TAMBEM_CABE = {
  ip: (p) => algum(p.enderecos),
  ippool: (p) => algum(p.enderecos),
  addressGroup: (p) => algum(p.enderecos, p.dominio, p.macs),
  grupoServico: (p) => algum(p.servicos),
};

/** A classe da IA se os dados combinam; senão, as que os dados pedem. Sem dado nenhum, vale o que ela disse. */
function classesPossiveis(p) {
  const dosDados = classesDosDados(p);
  if (p.classe && (!dosDados.length || dosDados.includes(p.classe) || TAMBEM_CABE[p.classe]?.(p))) return [p.classe];
  return dosDados.length ? dosDados : CLASSES;
}

/* ------------------------------------------------------------------ */
/* Cada classe                                                         */
/* ------------------------------------------------------------------ */

/** Aviso, nunca bloqueio: já existe um objeto com exatamente este valor. */
function comIgual(mudanca, objetos, mesmoValor) {
  const igual = objetos.find(mesmoValor);
  return igual ? { ...mudanca, jaExiste: igual.nome } : mudanca;
}

function lerEndereco({ enderecos: [termo] }, { objetos }) {
  if (!termo) return [];
  if (lerFaixa(termo)) return [naoSuportado('ip', termo, ['ippool'])];
  const rede = lerIpDigitado(termo);
  if (!rede) return [invalido('ip', termo, 'ip')];
  const extra = rede.temMascara ? undefined : { via: 'sem_mascara' };
  const mudanca = valor('ip', termo, { ip: rede.ip, masc: `/${rede.prefixo}` }, extra);
  return [
    comIgual(mudanca, objetos, (o) => {
      const dele = intervaloDoInfo(o.info);
      return dele?.prefixo && dele.inicio === rede.inicio && dele.fim === rede.fim;
    }),
  ];
}

function lerDominio({ dominio: termo }, { objetos }) {
  if (!termo) return [];
  const lido = lerTermo(termo);
  if (lido.tipo !== 'dominio') return [invalido('fqdn', termo, 'dominio')];
  return [comIgual(valor('fqdn', termo, lido.dominio), objetos, (o) => fqdnDe(o.info) === lido.dominio)];
}

const mesmoConjunto = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

function lerMacs({ macs }, { objetos }) {
  const lidos = macs.map((termo) => ({ termo, mac: normalizarMac(termo) ?? lerTermo(termo).mac }));
  const validos = [...new Set(lidos.map((l) => l.mac).filter(Boolean))];
  const errados = lidos.filter((l) => !l.mac).map((l) => invalido('macs', l.termo, 'mac'));
  if (!validos.length) return errados;
  const termo = lidos.flatMap((l) => (l.mac ? [l.termo] : [])).join(', ');
  if (validos.length > MAX_MACS) return [invalido('macs', termo, 'max')];
  return [comIgual(valor('macs', termo, validos), objetos, (o) => mesmoConjunto(macsDe(o.info), validos)), ...errados];
}

/** `TCP 443 8443 · UDP 53` → `['TCP 443', 'TCP 8443', 'UDP 53']`, para comparar serviços. */
const portasDoResumo = (info) =>
  String(info ?? '')
    .split(' · ')
    .flatMap((parte) => {
      const [protocolo, ...portas] = parte.split(' ');
      return PROTOCOLOS_COM_PORTAS.includes(protocolo) ? portas.map((p) => `${protocolo} ${p}`) : [parte];
    });
const mesmoServico = (resumo) => (o) =>
  o.categoria === 'servico' && mesmoConjunto(portasDoResumo(o.info), portasDoResumo(resumo));

const comProtocolo = (linhas, protocolos) =>
  linhas.flatMap((l) => (l.protocolo ? [l] : protocolos.map((protocolo) => ({ ...l, protocolo }))));

function lerLinhas(p, { objetos }) {
  const termos = [];
  const errados = [];
  let linhas = [];
  for (const { protocolo, porta, porta_origem: portaOrigem } of p.servicos) {
    const portas = separarPortas(porta).join(' ');
    if (!portas || ['ICMP', 'IP'].includes(protocolo)) continue;
    const linha = { protocolo, portas, portaOrigem };
    const termo = [protocolo, portas].filter(Boolean).join(' ');
    // As linhas de antes já passaram: o problema é sempre da última. Sem protocolo, confere como TCP.
    const problema = problemasDasLinhas(comProtocolo([...linhas, linha], ['TCP']))[0];
    if (problema) {
      errados.push(invalido('linhasServico', problema.valor ?? termo, problema.motivo));
    } else {
      linhas = [...linhas, linha];
      termos.push(termo);
    }
  }
  if (!linhas.length) return errados;
  const termo = termos.join(', ');
  const tipo = valor('tipoServico', termo, 'portas');
  if (linhas.every((l) => l.protocolo)) {
    return [
      tipo,
      comIgual(valor('linhasServico', termo, linhas), objetos, mesmoServico(resumoDasLinhas(linhas))),
      ...errados,
    ];
  }
  // Porta sem protocolo não é adivinhada: cada opção já traz as linhas completas.
  const opcoes = [['TCP'], ['UDP'], ['TCP', 'UDP']]
    .map((protocolos) => ({ nome: protocolos.join('/'), info: null, valor: comProtocolo(linhas, protocolos) }))
    .filter((o) => !problemasDasLinhas(o.valor).length);
  return [tipo, escolherValor('linhasServico', termo, opcoes), ...errados];
}

/** ICMP e IP: um número opcional (ICMP) ou obrigatório (IP), sem portas. */
function lerProtocolo(p, { objetos }) {
  const tem = (protocolo) => p.servicos.some((s) => s.protocolo === protocolo);
  const [tipo, campo, numero, info] =
    p.icmp_tipo || tem('ICMP')
      ? ['ICMP', 'icmpTipo', p.icmp_tipo, p.icmp_tipo ? `ICMP tipo ${p.icmp_tipo}` : 'ICMP']
      : ['IP', 'protocoloNumero', p.protocolo_numero, `IP ${p.protocolo_numero}`];
  if (tipo === 'IP' && !numero && !tem('IP')) return [];
  const doTipo = valor('tipoServico', numero || tipo, tipo);
  if (!numero) return [tipo === 'ICMP' ? comIgual(doTipo, objetos, mesmoServico(info)) : doTipo];
  if (!ehByte(numero)) return [doTipo, invalido(campo, numero, 'numero')];
  return [doTipo, comIgual(valor(campo, numero, numero), objetos, mesmoServico(info))];
}

function lerServico(p, contexto) {
  const linhas = lerLinhas(p, contexto);
  return linhas.length ? linhas : lerProtocolo(p, contexto);
}

function lerMembros(classe, p, { objetos, apelidos }) {
  const candidatos = objetos.filter(MEMBROS_ACEITOS[classe]).map(candidatoDoObjeto);
  const deServico = classe === 'grupoServico';
  const soltos = deServico
    ? p.servicos.flatMap((s) => separarPortas(s.porta).map((porta) => [s.protocolo, porta].filter(Boolean).join(' ')))
    : [...p.enderecos, p.dominio, ...p.macs].filter(Boolean);
  const termos = [...new Map([...p.membros, ...soltos].map((t) => [normalizarTermo(t), t])).values()];
  const busca = { candidatos, apelidos: apelidosDoTipo(apelidos, deServico ? 'servico' : 'endereco') };
  return termos.map((termo) => {
    if (p.nome && dobrar(termo) === dobrar(p.nome)) return invalido('membros', termo, 'membro_proprio');
    const achado = deServico
      ? procurarServico({ termo, servico: servicoDoTermo(termo), ...busca })
      : procurarEndereco({ termo, ...busca });
    const pedir = achado.situacao === 'nao_encontrado' ? { novoObjeto: { tipo: deServico ? 'servico' : 'ip' } } : {};
    return { campo: 'membros', termo, ...pedir, ...achado };
  });
}

/** O IP do servidor publicado: digitado, ou o de um objeto de um endereço só. */
function lerIpInterno(termo, { objetos, apelidos }) {
  const lido = lerIpDigitado(termo);
  if (lido || lerTermo(termo).tipo !== 'texto') return { ip: lido?.prefixo === 32 ? lido.ip : termo };
  const servidores = objetos.flatMap((o) => {
    const rede = intervaloDoInfo(o.info);
    return rede?.prefixo === 32 ? [{ ...candidatoDoObjeto(o), ip: numeroParaIp(rede.inicio) }] : [];
  });
  const ipDe = (nome) => servidores.find((s) => s.nome === nome).ip;
  const achado = procurarNome({ termo, candidatos: servidores, apelidos: apelidosDoTipo(apelidos, 'endereco') });
  if (achado?.situacao === 'preenchido') return { ip: ipDe(achado.nomes[0]), via: achado.via };
  if (achado?.opcoes) return { opcoes: achado.opcoes.map((o) => ({ ...o, valor: ipDe(o.nome) })) };
  return { ip: termo };
}

/** As interfaces que o `extintf` aceita: as comuns e os membros das zonas, nunca a zona. */
function interfacesDoVip(interfaces) {
  const porNome = new Map(interfaces.map((i) => [i.nome, i]));
  const aliasDoMembro = (nome) => interfaces.map((i) => i.detalhes?.[nome]?.alias).find(Boolean) ?? null;
  return [...interfacesParaVip(interfaces)].map((nome) =>
    candidatoDaInterface(porNome.get(nome) ?? { nome, alias: aliasDoMembro(nome), membros: [] })
  );
}

function lerVip(p, contexto) {
  const comPortas = Boolean(p.porta_externa || p.porta_interna);
  const interno = p.ip_interno ? lerIpInterno(p.ip_interno, contexto) : {};
  const externo = lerIpDigitado(p.ip_externo);
  const vip = {
    extip: externo?.prefixo === 32 ? externo.ip : p.ip_externo,
    mappedip: interno.ip ?? '',
    portForward: comPortas,
    protocolo: p.protocolo_vip,
    extport: p.porta_externa,
    // Não dita, acompanha a externa, como no formulário.
    mappedport: p.porta_interna || p.porta_externa,
  };
  const comProblema = new Set(problemasDoVip(vip).map(([campo]) => campo));
  const mudancas = [];
  const digitado = (campo, termo, motivo, extra) => {
    if (!termo) return;
    const nome = `vip.${campo}`;
    mudancas.push(comProblema.has(campo) ? invalido(nome, termo, motivo) : valor(nome, termo, vip[campo], extra));
  };
  digitado('extip', p.ip_externo, 'ip');
  if (interno.opcoes) mudancas.push(escolherValor('vip.mappedip', p.ip_interno, interno.opcoes));
  else digitado('mappedip', p.ip_interno, 'ip', interno.via && { via: interno.via });

  const interfaces = interfacesDoVip(contexto.interfaces);
  const termo = p.interface;
  mudancas.push(
    termo
      ? {
          campo: 'vip.extintf',
          termo,
          ...procurarInterface({
            termo,
            candidatos: interfaces,
            apelidos: apelidosDoTipo(contexto.apelidos, 'interface'),
          }),
        }
      : interfaceEmFalta('vip.extintf', [{ nome: INTERFACE_SEMPRE, info: null }, ...interfaces])
  );
  if (!comPortas) return mudancas;

  const portas = p.porta_externa || p.porta_interna;
  mudancas.push(valor('vip.portForward', portas, true));
  mudancas.push(
    p.protocolo_vip
      ? valor('vip.protocolo', p.protocolo_vip, p.protocolo_vip)
      : escolherValor('vip.protocolo', portas, ['TCP', 'UDP'])
  );
  digitado('extport', p.porta_externa, 'porta');
  const quantidade = !comProblema.has('extport') && problemasDoVip({ ...vip, extport: vip.mappedport }).length === 0;
  digitado(
    'mappedport',
    p.porta_interna || p.porta_externa,
    quantidade ? 'quantidade' : 'porta',
    p.porta_interna ? undefined : { via: 'porta_externa' }
  );
  return mudancas;
}

const TIPOS_DE_POOL = [
  [/overload|sobrecarga|compartilhad|\bpat\b/, 'overload'],
  [/one.?to.?one|(?:um|1)\s*(?:para|pra|p\/|a|:|x)\s*(?:um|1)\b/, 'one-to-one'],
];

function lerPool(p) {
  const mudancas = [];
  if (p.tipo_pool) {
    const lido = TIPOS_DE_POOL.find(([regex]) => regex.test(dobrar(p.tipo_pool)))?.[1] ?? p.tipo_pool;
    mudancas.push(daLista('ippool.tipo', p.tipo_pool, [lido], TIPOS_IPPOOL));
  }
  if (!p.enderecos.length) return mudancas;
  // Um IP só é um pool de um endereço. Uma rede não: o primeiro e o último dela não são de uso.
  const [termo] = p.enderecos;
  const ip = lerIpDigitado(termo);
  const faixa = lerFaixa(termo) ?? (ip?.prefixo === 32 ? ip : null);
  const pool = faixa && { inicio: numeroParaIp(faixa.inicio), fim: numeroParaIp(faixa.fim) };
  if (!pool || p.enderecos.length > 1 || problemasDoPool(pool).length) {
    return [...mudancas, invalido('ippool.inicio', p.enderecos.join(', '), 'faixa')];
  }
  return [...mudancas, valor('ippool.inicio', termo, pool.inicio), valor('ippool.fim', termo, pool.fim)];
}

const LEITORES = {
  ip: lerEndereco,
  fqdn: lerDominio,
  mac: lerMacs,
  addressGroup: (p, c) => lerMembros('addressGroup', p, c),
  servico: lerServico,
  grupoServico: (p, c) => lerMembros('grupoServico', p, c),
  vip: lerVip,
  ippool: lerPool,
};

/** Toda a interpretação como mudanças. Com a classe em dúvida, os dados de cada classe possível entram: nada se perde. */
function lerTudo(p, contexto) {
  if (!p) return [];
  const classes = classesPossiveis(p);
  const mudancas = [
    classes.length === 1 ? valor('tipo', p.classe || classes[0], classes[0]) : escolherValor('tipo', '', classes),
  ];
  if (p.nome) {
    const cabe = p.nome.length <= MAX_NOME_OBJETO;
    mudancas.push(cabe ? valor('nomeObj', p.nome, p.nome) : invalido('nomeObj', p.nome, 'tamanho'));
  }
  // Sem nenhum dado, todas as classes são possíveis e não há o que ler.
  if (classes.length < CLASSES.length) for (const c of classes) mudancas.push(...LEITORES[c](p, contexto));
  if (p.finalidade) mudancas.push(valor('desc', p.finalidade, p.finalidade));
  return mudancas;
}

/** Um objeto por pedido. Em grupo e IP pool, vários endereços são um pedido só. */
const temVarios = (p, classes) => classes.length === 1 && classes[0] === 'ip' && p.enderecos.length > 1;

export function resolver(nova, anterior, { inventario, apelidos = [], centralNat }) {
  const contexto = { ...inventario, apelidos };
  const classes = classesPossiveis(nova);
  const motivo = classes.length === 1 && ['vip', 'ippool'].includes(classes[0]) ? motivoSemNat(centralNat) : null;
  return {
    ...diferenca(lerTudo(anterior, contexto), lerTudo(nova, contexto), LISTAS),
    variosPedidos: temVarios(nova, classes),
    ...(motivo ? { aviso: 'nat_indisponivel', motivo } : {}),
  };
}
