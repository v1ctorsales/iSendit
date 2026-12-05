import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { chavesCripto } from './env.js';
import { HttpError } from './http.js';

/**
 * Criptografia de campos (docs/cripto.md). AES-256-GCM com IV aleatório de 12 bytes e tag de 16; o valor gravado é
 * texto: `enc:<kid>:<iv>:<tag>:<dados>` (base64url). AAD = `isendit:<tabela>.<coluna>`: um valor copiado para outra
 * coluna não decifra. `null`, `undefined` e `''` ficam como estão. Valor sem o prefixo (legado, texto puro) é lido como
 * está, para a transição. Índices cegos: HMAC-SHA256 em hex com uma chave separada.
 *
 * Nunca logar valor, chave, IV nem texto decifrado: os erros citam só tabela, coluna, id e kid.
 */

/** Falha ao decifrar (tag inválida, kid desconhecido, formato quebrado). Vira 500 `interno` no defineEndpoint. */
export class CriptoError extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'CriptoError';
  }
}

const IV_BYTES = 12;
const TAG_BYTES = 16;

const aad = (tabela, coluna) => Buffer.from(`isendit:${tabela}.${coluna}`, 'utf8');
const hmacHex = (chave, texto) => createHmac('sha256', chave).update(texto, 'utf8').digest('hex');

/** Texto com o formato cifrado (`enc:v…` e 5 partes). Não diz se decifra. */
export function ehCifrado(v) {
  return typeof v === 'string' && v.startsWith('enc:v') && v.split(':').length === 5;
}

/** `kid` de um valor cifrado (`v1`, `v2`…), ou null. */
export function kidDe(v) {
  return ehCifrado(v) ? v.split(':')[1] : null;
}

/** Impressão digital de uma chave (não revela a chave): HMAC(chave, "isendit:impressao"). */
export function impressao(chave) {
  return hmacHex(chave, 'isendit:impressao');
}

/** Normalização do e-mail para o índice: NFC, sem espaços nas pontas, minúsculo. */
export const normalizarEmail = (v) => String(v).normalize('NFC').trim().toLowerCase();

/**
 * Instância com uma configuração de chaves (`{ chaves: Map<kid, Buffer>, ativa, indice, indiceAnterior }`). O servidor
 * usa a do ambiente (exports abaixo); os testes e o script criam outras (ex.: a ativa trocada para v2).
 */
export function criarCripto(config) {
  function chaveAtiva() {
    const chave = config.chaves?.get(config.ativa);
    if (!chave) throw new HttpError(500, 'http.configuracao', 'configuracao');
    return chave;
  }
  function chaveIndice() {
    if (!config.indice) throw new HttpError(500, 'http.configuracao', 'configuracao');
    return config.indice;
  }

  function cifrar(valor, { tabela, coluna }) {
    if (valor === null || valor === undefined || valor === '') return valor;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', chaveAtiva(), iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(aad(tabela, coluna));
    const dados = Buffer.concat([cipher.update(String(valor), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `enc:${config.ativa}:${iv.toString('base64url')}:${tag.toString('base64url')}:${dados.toString('base64url')}`;
  }

  function decifrar(valor, { tabela, coluna, id }) {
    if (typeof valor !== 'string' || !valor.startsWith('enc:')) return valor; // legado (texto puro), null, número
    const partes = valor.split(':');
    const kid = partes[1] ?? '?';
    const falhar = () => {
      const kidLog = /^v\d+$/.test(kid) ? kid : '?';
      console.error(`[cripto] falha ao decifrar ${tabela}.${coluna} id=${id ?? '?'} kid=${kidLog}`);
      return new CriptoError(`falha ao decifrar ${tabela}.${coluna} id=${id ?? '?'} kid=${kidLog}`);
    };
    if (partes.length !== 5) throw falhar();
    const chave = config.chaves?.get(kid);
    if (!chave) throw falhar();
    try {
      const iv = Buffer.from(partes[2], 'base64url');
      const tag = Buffer.from(partes[3], 'base64url');
      if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new Error('tamanho');
      const decipher = createDecipheriv('aes-256-gcm', chave, iv, { authTagLength: TAG_BYTES });
      decipher.setAAD(aad(tabela, coluna));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(Buffer.from(partes[4], 'base64url')), decipher.final()]).toString('utf8');
    } catch {
      throw falhar();
    }
  }

  /** `empresas.email_hash`: global (a unicidade do e-mail é entre todas as empresas). */
  const indiceEmail = (email, chave = chaveIndice()) => hmacHex(chave, `email:${normalizarEmail(email)}`);

  /** Hashes para procurar um e-mail: o da chave atual e, durante a troca da chave de índice, o da anterior. */
  const indicesEmailParaBusca = (email) => [
    indiceEmail(email),
    ...(config.indiceAnterior ? [indiceEmail(email, config.indiceAnterior)] : []),
  ];

  /**
   * `objetos.nome_hash`: empresa (uuid da Pai) + nome EXATO (o FortiOS diferencia maiúsculas). Sem a localidade, para o
   * renomear_localidade não invalidar os hashes; a localidade está na coluna própria do índice único.
   */
  const indiceObjeto = (empresa, nome, chave = chaveIndice()) => {
    if (!empresa) throw new Error('indiceObjeto sem empresa');
    return hmacHex(chave, `objeto:${empresa}:${nome}`);
  };

  /**
   * IP do cadastro (013, `empresas.cadastro_ip_hash`): HMAC com a chave de índice e o prefixo `ip:`. Só serve para contar
   * cadastros por IP; o IP nunca é gravado nem logado.
   */
  const indiceIp = (ip, chave = chaveIndice()) => hmacHex(chave, `ip:${String(ip).trim().toLowerCase()}`);

  return {
    config,
    cifrar,
    decifrar,
    indiceEmail,
    indicesEmailParaBusca,
    indiceObjeto,
    indiceIp,
    impressaoAtiva: () => impressao(chaveAtiva()),
    impressaoIndice: () => impressao(chaveIndice()),
  };
}

const padrao = criarCripto(chavesCripto);
export const { cifrar, decifrar, indiceEmail, indicesEmailParaBusca, indiceObjeto, indiceIp } = padrao;
export const criptoPadrao = padrao;

/* ------------------------------------------------------------------ */
/* Impressão digital das chaves (tabela cripto_chaves, migration 010)  */
/* ------------------------------------------------------------------ */

const iguais = (a, b) =>
  typeof a === 'string' &&
  typeof b === 'string' &&
  a.length === b.length &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));

let conferido = null;

/**
 * Antes da primeira escrita cifrada de cada instância: a impressão da chave ativa e a do índice batem com as
 * registradas em `cripto_chaves`? Chave diferente num ambiente (o banco é um só) gravaria dados que o resto não lê:
 * nesse caso, 500 `configuracao` e nada é gravado. O sucesso fica em cache no módulo; a falha não (corrigir a tabela
 * ou a variável vale sem redeploy). Leituras não dependem disso (a tag do GCM já recusa chave errada).
 */
export async function conferirImpressoes(supabase, cripto = padrao) {
  if (conferido === cripto) return;
  const ativa = cripto.config.ativa;
  const { data, error } = await supabase.from('cripto_chaves').select('kid, impressao').in('kid', [ativa, 'indice']);
  if (error) {
    console.error(`[cripto] não foi possível ler cripto_chaves (${error.code || 'sem código'})`);
    throw new HttpError(500, 'http.configuracao', 'configuracao');
  }
  const registradas = new Map((data ?? []).map((l) => [l.kid, l.impressao]));
  if (!iguais(registradas.get(ativa), cripto.impressaoAtiva())) {
    console.error(`[cripto] chave ativa ${ativa} não confere com o banco`);
    throw new HttpError(500, 'http.configuracao', 'configuracao');
  }
  if (!iguais(registradas.get('indice'), cripto.impressaoIndice())) {
    console.error('[cripto] chave de índice não confere com o banco');
    throw new HttpError(500, 'http.configuracao', 'configuracao');
  }
  conferido = cripto;
}

/** Só para os testes: esquece a conferência feita. */
export function esquecerConferencia() {
  conferido = null;
}
