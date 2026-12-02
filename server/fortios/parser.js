/**
 * Parser do config exportado do FortiGate (saída de `show ...` no console).
 *
 * Um só método para as quatro seções (zone, interface, address, addrgrp), por linhas e profundidade:
 * - a seção começa na linha que é exatamente `config <seção>` e termina no `end` do MESMO nível
 *   (sub-blocos `config ... end` aninhados são contados), nunca no primeiro "end" do texto (B13);
 * - só `edit`/`next`/`end`/`config` em linha própria contam como estrutura, e uma string entre aspas
 *   que atravessa linhas é tratada como uma linha só: "end"/"next" dentro de nomes ou comentários
 *   não cortam nada;
 * - nomes entre aspas aceitam `\"` e `\\`.
 *
 * Retorno:
 * - `interfaces`: nomes na ordem em que são gravados (zonas primeiro, depois as interfaces,
 *   com " (alias: X)" quando houver; membros de zona não entram). Sem repetidos.
 * - `objetos`: [{ nome, tipo: 'origem/destino', info }] (address e depois addrgrp). Sem nomes repetidos
 *   (vale o primeiro). Address sem subnet/iprange/mac/fqdn entra com info null; addrgrp sem membros
 *   não entra.
 * - `zonas`: só as zonas (informativo).
 *
 * Diferenças em relação ao parser da fase 1 (de propósito; ver parser.test.js):
 * - zone e addrgrp não são mais cortados por "end" dentro de nomes (ex.: "backend-srv");
 * - `edit` dentro de sub-blocos aninhados de uma interface não vira interface;
 * - se uma seção aparece mais de uma vez (vários VDOMs), todas são lidas;
 * - só os `set` do próprio item contam (os de sub-blocos aninhados são ignorados).
 */
export function parseFortigateConfig(texto) {
  const linhas = linhasLogicas(
    String(texto ?? '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
  );

  // 1. Zonas: os membros (set interface "a" "b") não viram interface.
  const zonas = [];
  const membrosDeZona = new Set();
  for (const { nome, sets } of itensDaSecao(linhas, 'config system zone')) {
    zonas.push(nome);
    for (const membro of valores(sets, 'interface')) membrosDeZona.add(membro);
  }

  // 2. Interfaces, com o alias como sufixo do nome.
  const nomesInterfaces = [];
  for (const { nome, sets } of itensDaSecao(linhas, 'config system interface')) {
    if (membrosDeZona.has(nome)) continue;
    const alias = valores(sets, 'alias')[0];
    nomesInterfaces.push(alias ? `${nome} (alias: ${alias})` : nome);
  }

  // 3. Objetos: firewall address. `info` guarda o valor como veio no config (com as aspas).
  const objetos = [];
  for (const { nome, sets } of itensDaSecao(linhas, 'config firewall address')) {
    const bruto = (chave) => ultimo(sets, chave)?.bruto;
    let info = null;
    if (bruto('subnet')) {
      info = `set subnet ${bruto('subnet')}`;
    } else if (bruto('start-ip')) {
      info = `set start-ip ${bruto('start-ip')}`;
      if (bruto('end-ip')) info += ` set end-ip ${bruto('end-ip')}`;
    } else if (bruto('macaddr')) {
      info = `set macaddr ${bruto('macaddr')}`;
    } else if (bruto('fqdn')) {
      info = `set fqdn ${bruto('fqdn')}`;
    }
    objetos.push({ nome, tipo: 'origem/destino', info });
  }

  // 4. Objetos: firewall addrgrp (set member pode ocupar várias linhas). Sem membros = ignorado.
  for (const { nome, sets } of itensDaSecao(linhas, 'config firewall addrgrp')) {
    const membros = valores(sets, 'member');
    if (membros.length === 0) continue;
    objetos.push({ nome, tipo: 'origem/destino', info: `set member ${membros.join(', ')}` });
  }

  return {
    zonas: unicos(zonas, (z) => z),
    interfaces: unicos([...zonas, ...nomesInterfaces], (n) => n),
    objetos: unicos(objetos, (o) => o.nome),
  };
}

/* ------------------------------------------------------------------ */
/* Leitura estrutural                                                  */
/* ------------------------------------------------------------------ */

/** Junta numa linha lógica as linhas físicas de uma string entre aspas que atravessa linhas. */
function linhasLogicas(conteudo) {
  const saida = [];
  let atual = null;
  let dentroDeAspas = false;
  for (const linha of conteudo.split('\n')) {
    atual = atual === null ? linha : `${atual}\n${linha}`;
    dentroDeAspas = aspasAbertas(linha, dentroDeAspas);
    if (!dentroDeAspas) {
      saida.push(atual);
      atual = null;
    }
  }
  if (atual !== null) saida.push(atual);
  return saida;
}

function aspasAbertas(linha, dentro) {
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (dentro && c === '\\') i++;
    else if (c === '"') dentro = !dentro;
  }
  return dentro;
}

const ehConfig = (t) => t === 'config' || t.startsWith('config ');
const PALAVRAS_DE_COMANDO = /^(set|unset|edit|next|end|config|append|select|unselect|purge|rename)(\s|$)/;

/**
 * Itens (`edit ... next`) de todas as ocorrências da seção `cabecalho`.
 * Cada item: { nome, sets: [{ chave, bruto, tokens }] } com só os `set` do próprio nível.
 */
function itensDaSecao(linhas, cabecalho) {
  const itens = [];
  for (let i = 0; i < linhas.length; i++) {
    if (linhas[i].trim() !== cabecalho) continue;

    let profundidade = 0; // relativa ao corpo da seção
    let item = null;
    let setAtual = null;

    for (i = i + 1; i < linhas.length; i++) {
      const t = linhas[i].trim();

      if (t === 'end') {
        if (profundidade === 0) break; // fim da seção
        profundidade--;
        continue;
      }
      if (ehConfig(t)) {
        profundidade++;
        setAtual = null;
        continue;
      }
      if (profundidade > 0) continue; // sub-bloco aninhado: ignorado

      if (t.startsWith('edit ') || t === 'edit') {
        if (item) itens.push(item);
        item = { nome: tokens(t.slice(4))[0] ?? '', sets: [] };
        setAtual = null;
      } else if (t === 'next') {
        if (item) itens.push(item);
        item = null;
        setAtual = null;
      } else if (item && t.startsWith('set ')) {
        const resto = t.slice(4).trim();
        const espaco = resto.search(/\s/);
        const chave = (espaco === -1 ? resto : resto.slice(0, espaco)).toLowerCase();
        setAtual = { chave, bruto: espaco === -1 ? '' : resto.slice(espaco).trim() };
        item.sets.push(setAtual);
      } else if (item && setAtual && t !== '' && !PALAVRAS_DE_COMANDO.test(t)) {
        // Continuação do set anterior (ex.: set member em várias linhas).
        setAtual.bruto = `${setAtual.bruto} ${t}`.trim();
      } else {
        setAtual = null;
      }
    }
    if (item) itens.push(item);
  }
  return itens.filter((it) => it.nome !== '');
}

/** Divide `"a b" c "d\"e"` em ['a b', 'c', 'd"e']. */
function tokens(texto) {
  const saida = [];
  const re = /"((?:[^"\\]|\\.)*)"|(\S+)/gs;
  for (const m of String(texto).matchAll(re)) {
    saida.push(m[1] !== undefined ? m[1].replace(/\\(.)/gs, '$1') : m[2]);
  }
  return saida;
}

const ultimo = (sets, chave) => sets.findLast((s) => s.chave === chave);

/** Valores (sem aspas) de todos os `set <chave>` do item. */
const valores = (sets, chave) => sets.filter((s) => s.chave === chave).flatMap((s) => tokens(s.bruto));

function unicos(lista, chaveDe) {
  const vistos = new Set();
  return lista.filter((item) => {
    const chave = chaveDe(item);
    if (vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });
}
