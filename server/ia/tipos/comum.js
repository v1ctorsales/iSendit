/*
 * As mudanças dos tipos que têm valores digitados (IP, porta, nome), além das do inventário (server/ia/casar.js):
 * - `valor`: lido do texto, já no formato do formulário e aprovado pelas regras do envio;
 * - `valor_invalido`: a pessoa disse, mas não serve. `motivo` diz por quê;
 * - `nao_suportado`: existe, mas o iSendIt não oferece. `opcoes`: o que ele oferece;
 * - `escolher` sobre valores fixos: as opções levam `valor`, o que entra no formulário.
 */
import { lerFaixaDePorta } from '../../net.js';
import { chaveDoTermo } from '../termos.js';

export const valor = (campo, termo, v, extra) => ({ campo, termo, situacao: 'valor', valor: v, ...extra });
export const invalido = (campo, termo, motivo) => ({ campo, termo, situacao: 'valor_invalido', motivo });

const opcoesDe = (valores) => valores.map((v) => ({ nome: String(v), info: null, valor: v }));
export const naoSuportado = (campo, termo, aceitos) => ({
  campo,
  termo,
  situacao: 'nao_suportado',
  opcoes: opcoesDe(aceitos),
});
/** `opcoes`: valores, ou `{ nome, info, valor }` prontas. */
export const escolherValor = (campo, termo, opcoes) => ({
  campo,
  termo,
  situacao: 'escolher',
  opcoes: typeof opcoes[0] === 'object' ? opcoes : opcoesDe(opcoes),
  total: opcoes.length,
});

/** O que foi lido de um termo contra o que o iSendIt oferece. Só um lido e aceito preenche. */
export function daLista(campo, termo, lidos, aceitos, motivo) {
  if (!lidos.length) return invalido(campo, termo, motivo);
  const servem = lidos.filter((v) => aceitos.includes(v));
  if (!servem.length) return naoSuportado(campo, termo, aceitos);
  return lidos.length === 1 ? valor(campo, termo, servem[0]) : escolherValor(campo, termo, servem);
}

/** Um serviço dito num termo só: "HTTPS", "443", "tcp 8080-8090", "53/udp" → `{ nome, protocolo, porta }`. */
export function servicoDoTermo(termo) {
  const partes = /^(?:(tcp|udp|sctp)\W*)?(\d+(?:\s*-\s*\d+)?)(?:\W*(tcp|udp|sctp))?$/i.exec(termo.trim());
  const porta = partes?.[2].replace(/\s/g, '');
  if (!porta || !lerFaixaDePorta(porta)) return { nome: termo, protocolo: '', porta: '' };
  return { nome: '', protocolo: (partes[1] ?? partes[3] ?? '').toUpperCase(), porta };
}

const PREENCHE = new Set(['valor', 'preenchido']);
const SEM_EFEITO = new Set(['valor_invalido', 'nao_suportado']);
const assinatura = ({ campo, termo, situacao, ...m }) =>
  JSON.stringify([campo, chaveDoTermo(termo), situacao, m.valor ?? m.nomes ?? m.opcoes ?? m.motivo]);

/**
 * As mudanças de duas interpretações, lidas com o mesmo inventário → só o que é novo, e o que saiu. `listas`: os campos que
 * guardam vários termos; nos outros, um valor novo toma o lugar do antigo. Termo vazio = falta dizer: volta sempre.
 */
export function diferenca(antes, agora, listas = []) {
  const vistas = new Set(antes.map(assinatura));
  const continua = (m) =>
    agora.some(
      (a) =>
        a.campo === m.campo &&
        ((chaveDoTermo(a.termo) === chaveDoTermo(m.termo) && a.situacao === m.situacao) ||
          (!listas.includes(m.campo) && PREENCHE.has(a.situacao)))
    );
  return {
    mudancas: agora.filter((m) => !m.termo || !vistas.has(assinatura(m))),
    removidos: antes
      .filter((m) => m.termo && !SEM_EFEITO.has(m.situacao) && !continua(m))
      .map(({ campo, termo }) => ({ campo, termo })),
  };
}
