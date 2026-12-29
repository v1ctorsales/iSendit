/*
 * Tipo de pedido `regra`: uma regra de firewall (formulário de /firewall). O que cada chave é: server/ia/tipos/index.js.
 */
import { z } from 'zod';
import { lerFaixaDePorta, separarPortas } from '../../net.js';
import { aceitaNoCampo, ehVip } from '../../regra-inventario.js';
import {
  apelidosDoTipo,
  candidatoDaInterface,
  candidatoDoObjeto,
  interfaceEmFalta,
  procurarEndereco,
  procurarInterface,
  procurarNome,
  procurarServico,
} from '../casar.js';
import { chaveDoTermo } from '../termos.js';

export const id = 'regra';

export const resumo = 'liberar ou bloquear um acesso, ou completar e corrigir esse pedido';

export const pistas = [
  /\b(?:des)?(?:bloque|liber|permit|allow|block|den(?:y|ie))/,
  /\b(?:acess|access|reach|entrar)|\babr[aei]r?\b|\bopen\b/,
  // "libera X pra Y": quem fala em liberar para alguém quer uma regra, mesmo citando um objeto ou uma VPN.
  /\b(?:liber|bloque|allow|block)[^.]*\b(?:pra|pro|pras|pros|para|ate|to|from|pela|pelo)\b/,
];

export const instrucoes = `- origem, destino: quem acessa e o que é acessado. Em "de/do/da A para/pro/pra B", A é sempre a origem e B o destino, mesmo com o serviço antes. Internet é um termo: devolva "internet", nunca "*". Use "*" só se a pessoa disse qualquer um, todos, any.
- servicos: nome como foi escrito ("RDP", "HTTPS"), sem adivinhar a porta; porta só se foi dita ("443" ou "9000-9100"); protocolo só se foi dito. Todos os serviços: nome "*".
- interface_origem, interface_destino: só se a pessoa citou a interface ou zona.
- usuarios, grupos_usuarios: quem faz login na regra, só se foi dito.
- acao: "permitir" (liberar, abrir) ou "negar" (bloquear, fechar).
- log_tudo: "sim" ou "nao", só se a pessoa falou de log.
- Se um pedido com internet também puder ser publicar um servidor, preencha a regra e pergunte quem inicia o acesso.`;

export const exemplos = `"precisamos do VNC do notebook da Ana até o NOME_1, é pro fechamento do mês"
{"tipo":"regra","assunto_fora":"nenhum","origem":["notebook da Ana"],"destino":["NOME_1"],"servicos":[{"nome":"VNC","protocolo":"","porta":""}],"acao":"permitir","finalidade":"fechamento do mês"}
"bloqueia qualquer um de chegar no IP_1 na 8080 tcp"
{"tipo":"regra","assunto_fora":"nenhum","origem":["*"],"destino":["IP_1"],"servicos":[{"nome":"","protocolo":"TCP","porta":"8080"}],"acao":"negar"}`;

export const campos = ({ termo, lista }) => ({
  origem: lista(termo),
  destino: lista(termo),
  servicos: lista(z.object({ nome: termo, protocolo: z.enum(['TCP', 'UDP', 'SCTP', 'ICMP', '']), porta: termo })),
  interface_origem: termo,
  interface_destino: termo,
  usuarios: lista(termo),
  grupos_usuarios: lista(termo),
  acao: z.enum(['permitir', 'negar', '']),
  log_tudo: z.enum(['sim', 'nao', '']),
});

export const soEndereco = ['origem', 'destino'];

export const camposDoFormulario = [
  ...['origem', 'destino', 'portas', 'users', 'grupos'],
  ...['interfaceOrigem', 'interfaceDestino', 'action', 'logTodo', 'desc'],
];

/* ------------------------------------------------------------------ */
/* Interpretação nova x anterior                                       */
/* ------------------------------------------------------------------ */

/** Termos por campo: acima disso a frase não é uma regra. */
const MAX_TERMOS = 20;

/** Campo da interpretação → campo do formulário, o do payload (`aceitaNoCampo`) e o tipo de apelido. */
const LISTAS = [
  { de: 'origem', campo: 'origem', payload: 'objetoorigem', apelido: 'endereco', procurar: procurarEndereco },
  { de: 'destino', campo: 'destino', payload: 'objetodestino', apelido: 'endereco', procurar: procurarEndereco },
  { de: 'servicos', campo: 'portas', payload: 'porta', apelido: 'servico', procurar: procurarServico },
  { de: 'usuarios', campo: 'users', payload: 'objetouser', apelido: 'usuario', procurar: procurarNome },
  { de: 'grupos_usuarios', campo: 'grupos', payload: 'objetogrupo', apelido: 'grupo_usuario', procurar: procurarNome },
];
const INTERFACES = [
  { de: 'interface_origem', campo: 'interfaceOrigem' },
  { de: 'interface_destino', campo: 'interfaceDestino' },
];

const rotuloDoServico = ({ nome, protocolo, porta }) => [nome || protocolo, porta].filter(Boolean).join(' ');

/** Um item por porta; porta que não é porta sai; protocolo sem porta que faça sentido fica como nome. */
function servicosDe(lista) {
  return lista.flatMap((s) => {
    const portas = separarPortas(s.porta).filter((p) => lerFaixaDePorta(p));
    const base = { nome: s.nome, protocolo: s.protocolo };
    const itens =
      portas.length && s.protocolo !== 'ICMP' ? portas.map((porta) => ({ ...base, porta })) : [{ ...base, porta: '' }];
    return itens.map((servico) => ({
      termo: rotuloDoServico(servico),
      chave: Object.values(servico).join('|'),
      servico,
    }));
  });
}

function termosDe(interpretacao, { de }) {
  const lista = interpretacao?.[de] ?? [];
  const itens = de === 'servicos' ? servicosDe(lista) : lista.map((termo) => ({ termo }));
  return new Map(
    itens
      .filter((i) => i.termo)
      .slice(0, MAX_TERMOS)
      .map((i) => [chaveDoTermo(i.chave ?? i.termo), i])
  );
}

/** Campos de valor único que não dependem do inventário: `valor` já é o do formulário. */
const VALORES = [
  { de: 'acao', campo: 'action', valores: { permitir: 'accept', negar: 'deny' } },
  { de: 'log_tudo', campo: 'logTodo', valores: { sim: true, nao: false } },
  { de: 'finalidade', campo: 'desc' },
];

/**
 * `{ mudancas, removidos }` do formulário. Só os termos que mudaram desde a interpretação `anterior` (null na primeira)
 * geram mudança: o que a pessoa ajustou à mão fica. Apelido cujo alvo sumiu do inventário é ignorado. `centralNat`: VIP só
 * com `false`.
 */
export function resolver(nova, anterior, { inventario, apelidos = [], centralNat }) {
  const mudancas = [];
  const removidos = [];

  for (const lista of LISTAS) {
    const [antes, agora] = [termosDe(anterior, lista), termosDe(nova, lista)];
    for (const [chave, { termo }] of antes) if (!agora.has(chave)) removidos.push({ campo: lista.campo, termo });
    const novos = [...agora].filter(([chave]) => !antes.has(chave));
    if (!novos.length) continue;
    const candidatos = inventario.objetos
      .filter((o) => aceitaNoCampo(lista.payload, o) && (centralNat === false || !ehVip(o)))
      .map(candidatoDoObjeto);
    for (const [, item] of novos) {
      const achado = lista.procurar({
        ...item,
        candidatos,
        apelidos: apelidosDoTipo(apelidos, lista.apelido),
        payload: lista.payload,
      });
      if (achado) mudancas.push({ campo: lista.campo, termo: item.termo, ...achado });
    }
  }

  const interfaces = inventario.interfaces.map(candidatoDaInterface);
  for (const { de, campo } of INTERFACES) {
    const [antes, termo] = [anterior?.[de] ?? '', nova[de]];
    if (!termo) {
      if (antes) removidos.push({ campo, termo: antes });
      mudancas.push(interfaceEmFalta(campo, interfaces));
    } else if (chaveDoTermo(termo) !== chaveDoTermo(antes)) {
      mudancas.push({
        campo,
        termo,
        ...procurarInterface({ termo, candidatos: interfaces, apelidos: apelidosDoTipo(apelidos, 'interface') }),
      });
    }
  }

  for (const { de, campo, valores } of VALORES) {
    const [antes, termo] = [anterior?.[de] ?? '', nova[de]];
    if (termo === antes) continue;
    if (termo) mudancas.push({ campo, termo, situacao: 'preenchido', valor: valores ? valores[termo] : termo });
    else removidos.push({ campo, termo: antes });
  }
  return { mudancas, removidos };
}
