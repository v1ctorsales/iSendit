/*
 * Tira senhas e chaves de uma mensagem do "Pedir com IA". A chave pré-compartilhada da VPN não pode chegar ao servidor: o
 * navegador limpa a mensagem antes do envio, e o servidor limpa de novo.
 *
 * ⚠ Não pega tudo: uma chave curta e sem rótulo ("usa Abc123") passa. src/lib/segredos.js é uma cópia deste arquivo:
 * segredos.test.js confere que são iguais e roda os mesmos casos nos dois.
 */

export const SEGREDO = '[SEGREDO]';

/** Minúsculas, sem acento e com um separador só: o mesmo nome escrito de outro jeito. */
const chaveDoNome = (nome) =>
  String(nome ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s_-]/g, '-');

/* ------------------------------------------------------------------ */
/* Rótulos                                                             */
/* ------------------------------------------------------------------ */

const FONTE_DO_ROTULO =
  '(?<![\\p{L}\\p{N}])(?:pre[\\s-]*shared(?:[\\s-]*(?:key|secret))?|pr[eé][\\s-]*compartilhad[ao]s?|' +
  'shared[\\s-]*(?:key|secret)|psksecret|psk|senhas?|passwords?|passphrase|passwd|pwd|chaves?|tokens?|secrets?|' +
  'segredos?|api[ _-]?key)(?![\\p{L}\\p{N}])';
const ROTULO = new RegExp(FONTE_DO_ROTULO, 'giu');
const COMECA_COM_ROTULO = new RegExp(`^\\s*${FONTE_DO_ROTULO}`, 'iu');
const ENTRE_ASPAS = '"[^"]+"|\'[^\']+\'|“[^”]+”|`[^`]+`';
/** `ENC xxxx` é a chave como o FortiGate a exporta. */
const VALOR = `(?:${ENTRE_ASPAS}|ENC\\s+\\S+|\\S+)`;
const VALORES = new RegExp(VALOR, 'giu');

/** `senha do wifi é X`, `psk: X`, `chave pré-compartilhada = X`: até 4 palavras antes do sinal (grupo 1) e o valor (grupo 2). */
const COM_SINAL = new RegExp(
  `^((?:[^\\S\\n]+[^\\s:=|.,;]+){0,4}?)(?:\\s*(?:->|=>|[:=|])|\\s+(?:é|eh|is|será)(?![\\p{L}\\p{N}])\\s*[:=]?)\\s*(${VALOR})`,
  'iu'
);
/** `X é a psk`, `X is the pre-shared key`: o texto que vem antes do rótulo. */
const ANTES = new RegExp(
  `(?:^|\\s)(${ENTRE_ASPAS}|\\S+)\\s+(?:é|eh|is|será)\\s+(?:(?:a|o|as|os|the|nossa|minha|sua|nova|our|my|your|new)\\s+){0,2}$`,
  'iu'
);
const ALCANCE_ANTES = 200;
const TOKENS_DEPOIS = 6;

const palavras = (texto) => new Set(texto.split(' '));
const LIGACAO = palavras(
  'a o as os um uma de do da dos das e ou em no na nos nas ao aos com sem por para pra pro que se the of to for in on and or with'
);
/** "qual é a senha?" não diz a senha. */
const NAO_E_VALOR = palavras(
  'qual quais essa esse esta este isso isto aquela ela aqui onde what which this that it here'
);

const semPontuacao = (s) => s.replace(/^[("'“`]+|[)"'”`.,;:!?]+$/g, '');

/* ------------------------------------------------------------------ */
/* O que parece segredo, sem rótulo                                    */
/* ------------------------------------------------------------------ */

const DOMINIO = /^(?:\*\.)?(?:[\p{L}\p{N}_-]+\.)+\p{L}{2,}(?::\d+)?(?:\/\S*)?$/u;
const EMAIL = /^[^\s@]+@[^\s@]+\.\p{L}{2,}$/u;
const URL_COMPLETA = /^[a-z][a-z0-9+.-]*:\/\//i;
/** MAC e IPv6. */
const HEXA = /^(?:[0-9a-f]{0,4}[:.-]){2,}[0-9a-f]{0,4}(?:\/\d+)?$/i;
/** Portas (`443/tcp,53/udp`), propostas (`AES256-GCM/SHA384`, `modp2048`) e tempos: sem estas palavras, não sobra letra. */
const TECNICAS =
  /aes|gcm|cbc|ctr|sha|md5|3?des|chacha|poly|prf|hmac|esp|ike(?:v[12])?|modp|ecp|dh|group|grupo|pfs|bits?|tcp|udp|sctp|icmp|seg|sec|min|hs|kb|h|s/gi;

/** Endereço, porta, proposta de criptografia ou nome do inventário: tem número e símbolo, mas não é segredo. */
function ehConhecido(t, nomes) {
  if (URL_COMPLETA.test(t) || EMAIL.test(t) || DOMINIO.test(t) || HEXA.test(t)) return true;
  return !/\p{L}/u.test(t.replace(TECNICAS, '')) || nomes.has(chaveDoNome(t));
}

/** `SRV-BI-PROD-02`, `vpn_filial_01`: um nome de objeto, com separadores comuns, uma caixa só e poucos números. */
function pareceNome(t) {
  const partes = t.split(/[-_.]/);
  const comNumero = partes.filter((p) => /\d/.test(p));
  return (
    partes.length > 1 &&
    (t === t.toUpperCase() || t === t.toLowerCase()) &&
    partes.every((p) => /^(?:\p{L}+\d{0,4}|\d{1,4})$/u.test(p)) &&
    comNumero.length <= 2
  );
}

/** `SRV-BI/HTTPS:8443`: várias coisas coladas, e uma delas é do inventário. */
function saoVariosConhecidos(t, nomes) {
  const partes = t.split(/[/,;:|()<>=]+|->/).filter(Boolean);
  return (
    partes.length > 1 &&
    partes.some((p) => nomes.has(chaveDoNome(p))) &&
    partes.every((p) => ehConhecido(p, nomes) || /^\p{L}+$/u.test(p))
  );
}

/** Perto de um rótulo ("a senha do servidor Abc@123!"): letra ou símbolo com número já basta. */
function pareceValor(token, nomes) {
  const t = semPontuacao(token);
  return t.length >= 4 && /\d/.test(t) && !/^\d+$/.test(t) && !ehConhecido(t, nomes);
}

/** Longe de qualquer rótulo: 12 ou mais com letra, número e símbolo, ou 20 ou mais misturando caixa e número. */
function pareceSegredo(token, nomes) {
  const t = semPontuacao(token);
  if (t.length < 12 || !/\p{L}/u.test(t) || !/\d/.test(t)) return false;
  const comSimbolo = /[^\p{L}\p{N}]/u.test(t);
  if (!comSimbolo && !(t.length >= 20 && /\p{Lu}/u.test(t) && /\p{Ll}/u.test(t))) return false;
  return !ehConhecido(t, nomes) && !pareceNome(t) && !saoVariosConhecidos(t, nomes);
}

/* ------------------------------------------------------------------ */
/* Trechos                                                             */
/* ------------------------------------------------------------------ */

/** `X é a psk`: onde está o X, `[inicio, fim]`, ou null. */
function valorAntes(texto, inicio, nomes) {
  const comeco = Math.max(0, inicio - ALCANCE_ANTES);
  const achado = ANTES.exec(texto.slice(comeco, inicio));
  if (!achado) return null;
  const palavra = semPontuacao(achado[1]).toLowerCase();
  if (NAO_E_VALOR.has(palavra) || LIGACAO.has(palavra) || nomes.has(chaveDoNome(palavra))) return null;
  const de = comeco + achado.index + achado[0].indexOf(achado[1]);
  return [de, de + achado[1].length];
}

/** `psk: X` ou `psk X`: onde está o X, `[inicio, fim]`, ou null. */
function valorDepois(texto, fim, nomes) {
  const resto = texto.slice(fim);
  const comSinal = COM_SINAL.exec(resto);
  if (comSinal) {
    const [tudo, meio, valor] = comSinal;
    const ate = fim + tudo.length;
    // `psk Abc12=xyz`: o sinal colado numa palavra pode ser parte da chave. A palavra sai junto.
    const ultima = /\S+$/.exec(meio)?.[0] ?? '';
    const sinal = tudo.slice(meio.length, tudo.length - valor.length);
    const colado = ultima && !/^\s/.test(sinal) && (!/\s$/.test(sinal) || /\d/.test(ultima));
    return [colado ? fim + meio.length - ultima.length : ate - valor.length, ate];
  }
  // Outro rótulo logo depois é tratado na vez dele.
  if (!/^\s/.test(resto) || COMECA_COM_ROTULO.test(resto)) return null;
  const tokens = [];
  for (const t of resto.matchAll(VALORES)) if (tokens.push(t) === TOKENS_DEPOIS) break;
  if (!tokens.length) return null;
  const achado = LIGACAO.has(semPontuacao(tokens[0][0]).toLowerCase())
    ? tokens.find((t) => t[0].includes(SEGREDO) || pareceValor(t[0], nomes))
    : tokens[0];
  if (!achado) return null;
  const enc = /^ENC\s+/i.exec(achado[0])?.[0].length ?? 0;
  return [fim + achado.index + enc, fim + achado.index + achado[0].length];
}

/** Onde estão os segredos: `[{ inicio, fim }]`, em ordem e sem sobreposição. `nomes`: os do inventário. */
export function trechosDeSegredo(texto, nomes = []) {
  const doInventario = new Set(nomes.map(chaveDoNome));
  const trechos = [];
  const juntar = (de, ate) => {
    const livre = trechos.every((t) => ate <= t.inicio || de >= t.fim);
    if (livre) trechos.push({ inicio: de, fim: ate });
    return livre;
  };
  const semValor = [...texto.matchAll(ROTULO)].filter((m) => {
    const valor = valorAntes(texto, m.index, doInventario);
    return !valor || !juntar(...valor);
  });
  for (const m of semValor) {
    const fim = m.index + m[0].length;
    // Um rótulo dentro de um valor ("minha chave longa") não é rótulo.
    if (trechos.some((t) => m.index >= t.inicio && fim <= t.fim)) continue;
    const valor = valorDepois(texto, fim, doInventario);
    if (valor) juntar(...valor);
  }
  for (const m of texto.matchAll(/\S+/g)) {
    if (pareceSegredo(m[0], doInventario)) juntar(m.index, m.index + m[0].length);
  }
  return trechos.sort((a, b) => a.inicio - b.inicio);
}

/** `{ texto, tirou }`: a mensagem com cada segredo trocado por `[SEGREDO]`, e se algum saiu agora. */
export function tirarSegredos(texto, nomes = []) {
  const original = String(texto ?? '').normalize('NFC');
  let limpo = '';
  let pos = 0;
  for (const { inicio, fim } of trechosDeSegredo(original, nomes)) {
    limpo += original.slice(pos, inicio) + SEGREDO;
    pos = fim;
  }
  limpo += original.slice(pos);
  return { texto: limpo, tirou: limpo !== original };
}
