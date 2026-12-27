/**
 * Chave pré-compartilhada (PSK) da VPN (T2): ela só existe no navegador. Ao importar, sai do arquivo antes do envio
 * (`removerPsk`); ao copiar o script, é posta no texto copiado (`inserirPsk`). Nada daqui guarda, registra ou envia a chave,
 * e nenhum erro lançado a contém.
 */

/** Linha que o servidor grava no lugar da chave: igual à de `server/fortios/vpn.js` (psk.test.js confere). */
export const LINHA_PSK_PENDENTE = 'set psksecret <PSK PENDENTE: copie o script pelo iSendIt>';

export const PSK_MIN = 16;
export const PSK_MAX = 128;
const PSK_GERADA = 32;
const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/**
 * ASCII visível, menos `?`, `"` e `\`. O console do FortiGate descarta o `?` colado (é a ajuda): a chave ficaria diferente
 * dos dois lados sem nenhum erro.
 */
const PERMITIDO = /^[\x21\x23-\x3E\x40-\x5B\x5D-\x7E]$/;

/** `{ motivo, vars? }` (`tarefas.psk.problemas.<motivo>`) ou null. O caractere proibido vem antes do tamanho. */
export function problemaDaPsk(valor) {
  const psk = String(valor ?? '');
  if (!psk) return { motivo: 'vazia' };
  const proibido = [...psk].find((c) => !PERMITIDO.test(c));
  if (proibido !== undefined) {
    if (/\s/.test(proibido)) return { motivo: 'espaco' };
    // Invisível (controle, largura zero): o código, porque o caractere sozinho não apareceria na mensagem.
    const invisivel = /[\p{C}\p{M}]/u.test(proibido);
    const codigo = `U+${proibido.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    return { motivo: 'caractere', vars: { caractere: invisivel ? codigo : proibido } };
  }
  if (psk.length < PSK_MIN) return { motivo: 'curta', vars: { min: PSK_MIN, atual: psk.length } };
  if (psk.length > PSK_MAX) return { motivo: 'longa', vars: { max: PSK_MAX, atual: psk.length } };
  return null;
}

/** Chave forte: 32 letras e números de `crypto.getRandomValues`, descartando os bytes que dariam viés de módulo. */
export function gerarPsk() {
  const limite = 256 - (256 % ALFABETO.length);
  let psk = '';
  while (psk.length < PSK_GERADA) {
    for (const byte of crypto.getRandomValues(new Uint8Array(PSK_GERADA * 2))) {
      if (byte < limite && psk.length < PSK_GERADA) psk += ALFABETO[byte % ALFABETO.length];
    }
  }
  return psk;
}

export const ehLinhaPskPendente = (linha) => linha.trim() === LINHA_PSK_PENDENTE;

/**
 * O script com a chave no lugar da linha pendente, no mesmo recuo. Lança erro se a chave não vale ou se a linha não aparece
 * exatamente uma vez. Troca a linha inteira, sem `String.replace`: um `$&` na chave entraria como padrão de substituição.
 */
export function inserirPsk(script, psk) {
  if (problemaDaPsk(psk)) throw new Error('PSK inválida');
  const linhas = String(script ?? '').split('\n');
  const pendentes = linhas.filter(ehLinhaPskPendente).length;
  if (pendentes !== 1) throw new Error(`Linha da PSK pendente encontrada ${pendentes} vezes no script`);
  return linhas
    .map((l) => (ehLinhaPskPendente(l) ? `${l.slice(0, l.indexOf(LINHA_PSK_PENDENTE))}set psksecret "${psk}"` : l))
    .join('\n');
}

const LINHA_DE_PSK = /^set\s+psksecret/i;
/** Resto de um valor cifrado que o console quebrou em várias linhas: só caracteres de base64 (e a aspa do fim). */
const RESTO_DO_VALOR = /^[A-Za-z0-9+/=]+"?$/;
const ESTRUTURA = /^(next|end|edit|config|set|unset)$/;

/**
 * Tira do arquivo do FortiGate as linhas `set psksecret ...` e `set psksecret-remote ...` ANTES do envio (024): a chave
 * pré-compartilhada da VPN nunca chega ao servidor, mesmo se a pessoa rodou o `show vpn ipsec` sem o `| grep edit`. Leva
 * junto a continuação do valor quando o terminal quebrou a linha. Sem nenhuma dessas linhas, devolve o texto como veio.
 */
export function removerPsk(texto) {
  let achou = false;
  let removendo = false;
  const linhas = String(texto ?? '')
    .split(/\r\n|\n|\r/)
    .filter((linha) => {
      // O paginador (`--More--`) e os backspaces que o apagam podem vir antes do comando.
      const t = linha.replaceAll('--More--', '').replaceAll('\b', '').trim();
      if (LINHA_DE_PSK.test(t)) {
        achou = true;
        removendo = true;
        return false;
      }
      removendo = removendo && RESTO_DO_VALOR.test(t) && !ESTRUTURA.test(t);
      return !removendo;
    });
  return achou ? linhas.join('\n') : texto;
}
