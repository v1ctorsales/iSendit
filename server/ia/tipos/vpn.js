/*
 * Tipo de pedido `vpn`: um túnel IPsec site-to-site (formulário de /vpn). O que cada chave é: server/ia/tipos/index.js.
 *
 * ⚠ Não existe campo para a chave pré-compartilhada: ela nem chega aqui (server/segredos.js).
 */
import { z } from 'zod';
import { filtroDeRedes } from '../../fortios/redes.js';
import {
  DPDS,
  GRUPOS_DH,
  KEYLIFE,
  NOME_VPN,
  PROPOSTA_GCM,
  PROPOSTAS_VPN,
  SELETORES,
  VERSOES_IKE,
  wansDaLocalidade,
} from '../../fortios/vpn.js';
import { aceitaNoCampo } from '../../regra-inventario.js';
import { ehPeerValido } from '../../validar-pedido.js';
import {
  apelidosDoTipo,
  candidatoDaInterface,
  candidatoDoObjeto,
  interfaceEmFalta,
  procurarEndereco,
  procurarInterface,
  procurarServico,
} from '../casar.js';
import { lerDpd, lerGruposDh, lerPropostas, lerTempo, lerVersoesIke } from '../cripto-vpn.js';
import { lerIpDigitado, lerTermo } from '../termos.js';
import { daLista, diferenca, invalido, naoSuportado, servicoDoTermo, valor } from './comum.js';

export const id = 'vpn';

export const resumo =
  'ligar duas redes, filiais ou empresas por um túnel IPsec site-to-site novo; liberar um acesso por uma VPN que já existe é "regra"';

export const pistas = [
  /\b(?:vpn|ipsec|site.?to.?site|tunel|tunnel)\b/,
  /\b(?:peer|ike(?:v[12])?|phase ?[12]|fase ?[12]|psk|dh ?group)\b/,
  /\b(?:fechar?|subir|montar?|interlig\w*|conectar|ligar|connect|set up)\b[^.]*\b(?:vpn|tunel|tunnel|filia\w*|matriz|branch)\b/,
];

export const instrucoes = `- Só VPN entre redes. VPN de usuário, acesso remoto ou SSL VPN: tipo "fora", assunto_fora "vpn_outro_tipo".
- nome: o nome que a pessoa deu à VPN.
- peer: o endereço público do outro lado.
- redes_locais: as redes do lado de quem escreve ("nossa", "daqui", "local"). redes_remotas: as do outro lado, do parceiro ou da filial ("deles", "de lá", "remote"). Um termo por rede, com a máscara se foi dita. Numa tabela mandada pelo parceiro, "local" e "remote" são do ponto de vista dele: só troque se a pessoa disse que a tabela é dele.
- wan: o link de internet daqui. interface_local: a interface ou zona das redes daqui.
- servicos: nomes ou portas liberados pela VPN. gerar_regras: "nao" só se a pessoa não quer as regras.
- Criptografia: copie como está escrito, inclusive o que parecer antigo. fase1_proposta e fase2_proposta juntam cifra e hash ("AES-128 SHA1"); fase1_dh e fase2_dh, o grupo; fase1_tempo e fase2_tempo, a duração com a unidade. Dita uma vez, sem dizer a fase, vale nas duas; o grupo da fase 2 é o do PFS.
- pfs: "sim" ou "nao". dpd: o modo, só se foi dito. seletores: "especificos" se a fase 2 tem que usar as redes exatas.
- Nunca peça nem copie a chave pré-compartilhada.`;

export const exemplos = `"levanta um túnel para a transportadora, peer IP_1, a rede de lá é IP_2 e a daqui NOME_1"
{"tipo":"vpn","assunto_fora":"nenhum","peer":"IP_1","redes_locais":["NOME_1"],"redes_remotas":["IP_2"]}
"Phase 1: IKEv2, AES-128, SHA-256, DH group 19, 24h"
{"tipo":"vpn","assunto_fora":"nenhum","ike":"IKEv2","fase1_proposta":"AES-128 SHA-256","fase1_dh":"group 19","fase1_tempo":"24h"}`;

const SIM_NAO = z.enum(['sim', 'nao', '']);
export const campos = ({ termo, lista }) => ({
  nome: termo,
  peer: termo,
  redes_locais: lista(termo),
  redes_remotas: lista(termo),
  wan: termo,
  interface_local: termo,
  servicos: lista(termo),
  gerar_regras: SIM_NAO,
  ike: termo,
  fase1_proposta: termo,
  fase1_dh: termo,
  fase1_tempo: termo,
  fase2_proposta: termo,
  fase2_dh: termo,
  fase2_tempo: termo,
  pfs: SIM_NAO,
  dpd: termo,
  seletores: z.enum([...SELETORES, '']),
});

export const soEndereco = ['peer', 'redes_locais', 'redes_remotas'];

const LISTAS = ['redesLocais', 'redesRemotas', 'servicos'];
export const camposDoFormulario = [
  ...['nome', 'desc', 'peer', 'wan', 'interfaceLocal', 'gerarRegras', ...LISTAS],
  ...['ike', 'fase1Proposta', 'fase1Dh', 'fase1Keylife', 'fase2Proposta', 'fase2Dh', 'fase2Keylife'],
  ...['pfs', 'dpd', 'seletores'],
];

/* ------------------------------------------------------------------ */
/* Lado local e remoto                                                 */
/* ------------------------------------------------------------------ */

function lerPeer(termo) {
  const lido = lerTermo(termo);
  if (lido.tipo === 'dominio') return naoSuportado('peer', termo, []);
  const ip = lerIpDigitado(termo);
  return ip?.prefixo === 32 && ehPeerValido(ip.ip) ? valor('peer', termo, ip.ip) : invalido('peer', termo, 'peer');
}

function lerRede(campo, termo, candidatos, apelidos) {
  const { tipo, prefixo } = lerTermo(termo);
  // Rota de VPN só aceita sub-rede: nem "todas", nem domínio, MAC ou faixa.
  if (['qualquer', 'dominio', 'mac'].includes(tipo) || (tipo === 'ip' && !prefixo))
    return naoSuportado(campo, termo, []);
  const achado = procurarEndereco({ termo, candidatos, apelidos });
  const pedir = achado.situacao === 'nao_encontrado' ? { novoObjeto: { tipo: 'ip' } } : {};
  return { campo, termo, ...pedir, ...achado };
}

function lerWan(termo, wans, apelidos) {
  const candidatos = wans.map(({ nome, alias, ip, zona }) => ({
    nome,
    nomes: [nome, alias, ip].filter(Boolean),
    info: [alias, ip].filter(Boolean).join(' · ') || null,
    membros: [zona],
  }));
  if (!termo) return interfaceEmFalta('wan', candidatos);
  return { campo: 'wan', termo, ...procurarInterface({ termo, candidatos, apelidos, comAny: false }) };
}

function lerInterfaceLocal(termo, interfaces, apelidos) {
  const campo = 'interfaceLocal';
  const candidatos = interfaces.map(candidatoDaInterface);
  if (!termo) return interfaceEmFalta(campo, candidatos);
  if (lerTermo(termo).tipo === 'qualquer') return naoSuportado(campo, termo, []);
  return { campo, termo, ...procurarInterface({ termo, candidatos, apelidos, comAny: false }) };
}

/* ------------------------------------------------------------------ */
/* Criptografia                                                        */
/* ------------------------------------------------------------------ */

function lerTempoDaFase(campo, termo) {
  const segundos = lerTempo(termo);
  const cabe = segundos !== null && segundos >= KEYLIFE.min && segundos <= KEYLIFE.max;
  return cabe ? valor(campo, termo, segundos) : invalido(campo, termo, 'tempo');
}

/** Só o que foi dito: sem nada, o padrão do formulário vale. */
function lerCripto(p) {
  const ikes = lerVersoesIke(p.ike);
  const ikev1 = ikes.length === 1 && ikes[0] === 1;
  // GCM só existe no IKEv2.
  const propostas = PROPOSTAS_VPN.filter((proposta) => !ikev1 || proposta !== PROPOSTA_GCM);
  const semPfs = p.pfs === 'nao';
  const ler = [
    ['ike', p.ike, (c, t) => daLista(c, t, ikes, VERSOES_IKE, 'ike')],
    ['fase1Proposta', p.fase1_proposta, (c, t) => daLista(c, t, lerPropostas(t), propostas, 'proposta')],
    ['fase1Dh', p.fase1_dh, (c, t) => daLista(c, t, lerGruposDh(t), GRUPOS_DH, 'dh')],
    ['fase1Keylife', p.fase1_tempo, lerTempoDaFase],
    ['fase2Proposta', p.fase2_proposta, (c, t) => daLista(c, t, lerPropostas(t), propostas, 'proposta')],
    ['pfs', p.pfs, (c, t) => valor(c, t, !semPfs)],
    ['fase2Dh', semPfs ? '' : p.fase2_dh, (c, t) => daLista(c, t, lerGruposDh(t), GRUPOS_DH, 'dh')],
    ['fase2Keylife', p.fase2_tempo, lerTempoDaFase],
    ['dpd', p.dpd, (c, t) => daLista(c, t, lerDpd(t), DPDS, 'dpd')],
    ['seletores', p.seletores, (c, t) => valor(c, t, t)],
  ];
  return ler.filter(([, termo]) => termo).map(([campo, termo, f]) => f(campo, termo));
}

/* ------------------------------------------------------------------ */
/* O pedido                                                            */
/* ------------------------------------------------------------------ */

function lerTudo(p, { inventario, apelidos, wans, ehRede }) {
  if (!p) return [];
  const { objetos, interfaces } = inventario;
  const deEndereco = apelidosDoTipo(apelidos, 'endereco');
  const deInterface = apelidosDoTipo(apelidos, 'interface');
  const redes = objetos.filter(ehRede).map(candidatoDoObjeto);
  const servicos = objetos.filter((o) => aceitaNoCampo('porta', o)).map(candidatoDoObjeto);
  const comRegras = p.gerar_regras !== 'nao';
  return [
    p.nome && (NOME_VPN.test(p.nome) ? valor('nome', p.nome, p.nome) : invalido('nome', p.nome, 'nome_vpn')),
    p.peer && lerPeer(p.peer),
    ...p.redes_locais.map((t) => lerRede('redesLocais', t, redes, deEndereco)),
    ...p.redes_remotas.map((t) => lerRede('redesRemotas', t, redes, deEndereco)),
    wans.length > 0 && lerWan(p.wan, wans, deInterface),
    p.gerar_regras && valor('gerarRegras', p.gerar_regras, comRegras),
    comRegras && lerInterfaceLocal(p.interface_local, interfaces, deInterface),
    ...(comRegras ? p.servicos : []).map((termo) => ({
      campo: 'servicos',
      termo,
      ...procurarServico({
        termo,
        servico: servicoDoTermo(termo),
        candidatos: servicos,
        apelidos: apelidosDoTipo(apelidos, 'servico'),
      }),
    })),
    ...lerCripto(p),
    p.finalidade && valor('desc', p.finalidade, p.finalidade),
  ].filter(Boolean);
}

export function resolver(nova, anterior, { inventario, apelidos = [] }) {
  const wans = wansDaLocalidade(inventario.interfaces);
  const contexto = { inventario, apelidos, wans, ehRede: filtroDeRedes(inventario.objetos) };
  return {
    ...diferenca(lerTudo(anterior, contexto), lerTudo(nova, contexto), LISTAS),
    ...(wans.length ? {} : { aviso: 'sem_wan' }),
  };
}
