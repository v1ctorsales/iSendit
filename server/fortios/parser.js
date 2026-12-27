import { infoDoGrupoVip, infoDoPool, infoDoVip } from './nat.js';
import { espacoDe, NGFW_MODOS, NGFW_PADRAO, SECOES_DE_PERFIL } from './inventario.js';

/**
 * Parser do config exportado do FortiGate (saída de `show ...` no console; comandos em src/config/fortigate.js).
 *
 * Um só método para todas as seções, por linhas e profundidade:
 * - a seção começa na linha que é exatamente `config <seção>` e termina no `end` do MESMO nível
 *   (sub-blocos `config ... end` aninhados são contados), nunca no primeiro "end" do texto (B13);
 * - só `edit`/`next`/`end`/`config` em linha própria contam como estrutura, e uma string entre aspas
 *   que atravessa linhas é tratada como uma linha só: "end"/"next" dentro de nomes ou comentários
 *   não cortam nada;
 * - nomes entre aspas aceitam `\"` e `\\`;
 * - se uma seção aparece mais de uma vez (vários VDOMs), todas são lidas;
 * - só os `set` do próprio item contam (os de sub-blocos aninhados são ignorados), menos onde um sub-bloco é lido
 *   de propósito (`config members` do SD-WAN).
 *
 * Seções lidas: system zone, system interface, system sdwan, firewall address/addrgrp, firewall service custom/group,
 * user local/group e as linhas `set name "..."` soltas (saída de `show firewall policy | grep "set name"`).
 * T1: system settings (só `ngfw-mode`) e os perfis de segurança (firewall profile-group, firewall ssl-ssh-profile,
 * antivirus profile, webfilter profile, dnsfilter profile, application list, ips sensor): só o NOME de cada `edit` de
 * primeiro nível (os `edit` numéricos de `config entries`, `config filters` etc. ficam nos sub-blocos e não contam) e,
 * em AV e Web Filter, `proxy` se `set feature-set proxy`, senão `flow`.
 * NAT (023): firewall vip, vipgrp e ippool (`info` em JSON, server/fortios/nat.js; o `show` omite os padrões, que são
 * completados aqui) e o `central-nat` de system settings.
 * VPN (024): só os NOMES de phase1 e phase2 (`nomesDeVpn`), os túneis (`set type tunnel` em system interface) e, nas zonas
 * SD-WAN, o alias e o IP estático de cada membro.
 *
 * SEGURANÇA: de `user local` e `user group` só `type` e `member` são lidos (lista de permissão). Senhas (`passwd`),
 * tokens, e-mails, telefones e qualquer outro campo nunca chegam ao retorno, e o texto original não fica em nenhuma
 * propriedade. Nada do arquivo vai para log. Das seções de VPN, nenhum `set` é lido (`psksecret`, `psksecret-remote` e todo
 * o resto): só as linhas `edit`.
 *
 * Retorno:
 * - `interfaces`: [{ nome, tipo: 'interface' | 'zona' | 'sdwan' | 'vpn', membros }]: zonas comuns, zonas SD-WAN e depois as
 *   interfaces e os túneis (com " (alias: X)" no nome quando houver). Membros de zona comum ou SD-WAN não entram como
 *   interface. Sem nomes repetidos (vale o primeiro). As zonas SD-WAN têm também
 *   `detalhes`: { "<membro>": { alias, ip, tunel } }.
 * - `vpnNomes`: nomes de phase1 e phase2 numa lista só, sem repetição (a saída do grep não distingue um do outro).
 * - `objetos`: [{ nome, categoria, info }], únicos por espaço de nomes (`espacoDe`; vale o primeiro).
 * - `regras`: nomes de regras de firewall (sem repetição exata).
 * - `zonas`: só as zonas comuns (informativo).
 * - `sdwan`: { habilitado, zonas }.
 * - `ngfwModo`: `profile-based` | `policy-based` (`set ngfw-mode` de `config system settings`; sem a linha ou sem a
 *   seção, `profile-based`, o padrão do FortiOS). `settingsPresente`: a seção veio no arquivo.
 * - `centralNat`: true (algum `set central-nat enable`), false (o arquivo trouxe system settings, firewall vip e firewall
 *   ippool, mesmo vazias) ou null (arquivo gerado com os comandos antigos: não se sabe).
 * - `contagem`: quantos de cada (números, nunca nomes).
 */
export function parseFortigateConfig(texto) {
  const linhas = linhasLogicas(normalizar(texto));

  // 1. Zonas comuns: os membros (set interface "a" "b") não viram interface.
  const zonas = [];
  const membrosDeZona = new Set();
  for (const { nome, sets } of itensDaSecao(linhas, 'config system zone')) {
    const membros = valores(sets, 'interface');
    zonas.push({ nome, tipo: 'zona', membros });
    for (const m of membros) membrosDeZona.add(m);
  }

  const interfacesDoArquivo = itensDaSecao(linhas, 'config system interface');

  // 2. SD-WAN (só com `set status enable` no nível da seção): zona → membros. Sem `set zone`, virtual-wan-link.
  const sdwan = lerSdwan(linhas);
  const wans = new Map(interfacesDoArquivo.map(({ nome, sets }) => [nome, detalheDaWan(sets)]));
  for (const z of sdwan.zonas) {
    for (const m of z.membros) membrosDeZona.add(m);
    z.detalhes = Object.fromEntries(z.membros.map((m) => [m, wans.get(m) ?? detalheDaWan([])]));
  }

  // 3. Interfaces e túneis (inclusive os que o FortiOS cria, como ssl.root), com o alias como sufixo do nome.
  const interfaces = [];
  for (const { nome, sets } of interfacesDoArquivo) {
    if (membrosDeZona.has(nome)) continue;
    const alias = valores(sets, 'alias')[0];
    interfaces.push({
      nome: alias ? `${nome} (alias: ${alias})` : nome,
      tipo: ehTunel(sets) ? 'vpn' : 'interface',
      membros: [],
    });
  }

  const objetos = [...enderecos(linhas), ...servicos(linhas), ...usuarios(linhas), ...perfis(linhas), ...nat(linhas)];
  const { ngfwModo, settingsPresente, centralNat } = lerSettings(linhas);
  const unicosObjetos = unicos(objetos, (o) => `${espacoDe(o.categoria)}:${o.nome}`);
  const todasInterfaces = unicos([...zonas, ...sdwan.zonas, ...interfaces], (i) => i.nome);
  const regras = nomesDeRegras(linhas);
  const vpnNomes = nomesDeVpn(linhas);

  const porCategoria = (c) => unicosObjetos.filter((o) => o.categoria === c).length;
  const porTipo = (tipo) => todasInterfaces.filter((i) => i.tipo === tipo).length;

  return {
    interfaces: todasInterfaces,
    objetos: unicosObjetos,
    regras,
    vpnNomes,
    zonas: unicos(
      zonas.map((z) => z.nome),
      (z) => z
    ),
    sdwan: { habilitado: sdwan.habilitado, zonas: sdwan.zonas.map((z) => z.nome) },
    ngfwModo,
    settingsPresente,
    centralNat,
    contagem: {
      interfaces: porTipo('interface'),
      tuneis: porTipo('vpn'),
      zonas: porTipo('zona'),
      sdwan: porTipo('sdwan'),
      enderecos: porCategoria('endereco'),
      gruposEndereco: porCategoria('grupo_endereco'),
      servicos: porCategoria('servico'),
      gruposServico: porCategoria('grupo_servico'),
      usuarios: porCategoria('usuario'),
      gruposUsuario: porCategoria('grupo_usuario'),
      regras: regras.length,
      gruposPerfis: porCategoria('grupo_perfis'),
      perfisSsl: porCategoria('perfil_ssl'),
      perfisAv: porCategoria('perfil_av'),
      perfisWeb: porCategoria('perfil_web'),
      perfisDns: porCategoria('perfil_dns'),
      perfisApp: porCategoria('perfil_app'),
      perfisIps: porCategoria('perfil_ips'),
      vips: porCategoria('vip'),
      gruposVip: porCategoria('grupo_vip'),
      ippools: porCategoria('ippool'),
      nomesVpn: vpnNomes.length,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Seções                                                              */
/* ------------------------------------------------------------------ */

function lerSdwan(linhas) {
  const porZona = new Map();
  let habilitado = false;
  for (const secao of blocosDaSecao(linhas, 'config system sdwan')) {
    if (ultimo(secao.sets, 'status')?.bruto !== 'enable') continue;
    habilitado = true;
    // Só o sub-bloco `config members`; `config zone`, `config health-check`, `config service` etc. ficam de fora.
    for (const membros of secao.blocos.filter((b) => b.cabecalho === 'config members')) {
      for (const { sets } of membros.itens) {
        const iface = valores(sets, 'interface')[0];
        if (!iface) continue;
        const zona = valores(sets, 'zone')[0] || 'virtual-wan-link';
        if (!porZona.has(zona)) porZona.set(zona, []);
        if (!porZona.get(zona).includes(iface)) porZona.get(zona).push(iface);
      }
    }
  }
  return {
    habilitado,
    zonas: [...porZona].map(([nome, membros]) => ({ nome, tipo: 'sdwan', membros })),
  };
}

const ehTunel = (sets) => valores(sets, 'type')[0] === 'tunnel';

/**
 * Uma WAN do SD-WAN (024): `{ alias, ip, tunel }`. `ip` só no modo estático (o `show` omite a linha `set mode` nele) e
 * diferente de 0.0.0.0. Sem os `set` (membro que não veio em system interface): tudo vazio.
 */
function detalheDaWan(sets) {
  const modo = valores(sets, 'mode')[0] ?? 'static';
  const ip = valores(sets, 'ip')[0];
  const estatico = modo === 'static' && /^\d{1,3}(\.\d{1,3}){3}$/.test(ip ?? '') && ip !== '0.0.0.0';
  return { alias: valores(sets, 'alias')[0] || null, ip: estatico ? ip : null, tunel: ehTunel(sets) };
}

/** firewall address (subnet, iprange, MAC, FQDN) e addrgrp. `info` guarda o valor como veio no config. */
function enderecos(linhas) {
  const saida = [];
  for (const { nome, sets } of itensDaSecao(linhas, 'config firewall address')) {
    const bruto = (chave) => ultimo(sets, chave)?.bruto;
    let info = null;
    if (bruto('type') === 'mac' && bruto('macaddr')) {
      info = `set macaddr ${bruto('macaddr')}`;
    } else if (bruto('subnet')) {
      info = `set subnet ${bruto('subnet')}`;
    } else if (bruto('start-ip')) {
      info = `set start-ip ${bruto('start-ip')}`;
      if (bruto('end-ip')) info += ` set end-ip ${bruto('end-ip')}`;
    } else if (bruto('macaddr')) {
      info = `set macaddr ${bruto('macaddr')}`;
    } else if (bruto('fqdn')) {
      info = `set fqdn ${bruto('fqdn')}`;
    }
    saida.push({ nome, categoria: 'endereco', info });
  }
  // set member pode ocupar várias linhas. Sem membros = ignorado.
  for (const { nome, sets } of itensDaSecao(linhas, 'config firewall addrgrp')) {
    const membros = valores(sets, 'member');
    if (membros.length === 0) continue;
    saida.push({ nome, categoria: 'grupo_endereco', info: `set member ${membros.join(', ')}` });
  }
  return saida;
}

/** service custom e service group. Os serviços padrão (ALL, HTTP, HTTPS…) vêm no próprio `show`. */
function servicos(linhas) {
  const saida = [];
  for (const { nome, sets } of itensDaSecao(linhas, 'config firewall service custom')) {
    saida.push({ nome, categoria: 'servico', info: resumoDoServico(sets) });
  }
  for (const { nome, sets } of itensDaSecao(linhas, 'config firewall service group')) {
    const membros = valores(sets, 'member');
    saida.push({ nome, categoria: 'grupo_servico', info: membros.length ? `set member ${membros.join(', ')}` : null });
  }
  return saida;
}

/** `TCP 443`, `TCP 8443 9000-9100 · UDP 53`, `ICMP tipo 8`, `IP 47` ou null. */
function resumoDoServico(sets) {
  const protocolo = (valores(sets, 'protocol')[0] ?? '').toUpperCase();
  const partes = [];
  for (const [chave, rotulo] of [
    ['tcp-portrange', 'TCP'],
    ['udp-portrange', 'UDP'],
    ['sctp-portrange', 'SCTP'],
  ]) {
    const faixas = valores(sets, chave);
    if (faixas.length) partes.push(`${rotulo} ${faixas.join(' ')}`);
  }
  if (partes.length) return partes.join(' · ');
  if (protocolo === 'ICMP' || protocolo === 'ICMP6') {
    const tipo = valores(sets, 'icmptype')[0];
    return tipo ? `${protocolo} tipo ${tipo}` : protocolo;
  }
  if (protocolo === 'IP') {
    const numero = valores(sets, 'protocol-number')[0];
    return numero ? `IP ${numero}` : 'IP';
  }
  return null;
}

/**
 * user local e user group. LISTA DE PERMISSÃO: só `type` (usuário) e `member` (grupo) são lidos; o resto (passwd,
 * two-factor, fortitoken, email-to, sms-phone, ppk-secret, ldap-server…) é descartado aqui.
 */
function usuarios(linhas) {
  const saida = [];
  for (const { nome, sets } of itensDaSecao(linhas, 'config user local')) {
    const tipo = valores(sets, 'type')[0];
    saida.push({ nome, categoria: 'usuario', info: tipo ? String(tipo) : null });
  }
  // Grupo sem membros entra (grupos de FSSO/RADIUS existem sem membros locais).
  for (const { nome, sets } of itensDaSecao(linhas, 'config user group')) {
    const membros = valores(sets, 'member');
    saida.push({ nome, categoria: 'grupo_usuario', info: membros.length ? `set member ${membros.join(', ')}` : null });
  }
  return saida;
}

/**
 * `config system settings` não tem `edit`: os `set` são do nível da seção (os de sub-blocos não contam). Vários VDOMs:
 * vale o último `ngfw-mode` lido. Valor desconhecido = o padrão.
 */
function lerSettings(linhas) {
  const blocos = blocosDaSecao(linhas, 'config system settings');
  let ngfwModo = NGFW_PADRAO;
  for (const b of blocos) {
    const valor = valores(b.sets, 'ngfw-mode')[0];
    if (valor) ngfwModo = NGFW_MODOS.includes(valor) ? valor : NGFW_PADRAO;
  }
  const settingsPresente = blocos.length > 0;
  // Vários VDOMs: qualquer `enable` liga o aviso. Desligado só se o arquivo tem as seções novas (o `show` de uma tabela
  // vazia traz `config ... end`); sem elas, null = comandos antigos.
  const ligado = blocos.some((b) => valores(b.sets, 'central-nat').includes('enable'));
  const comandosNovos =
    settingsPresente &&
    ['config firewall vip', 'config firewall ippool'].every((secao) => blocosDaSecao(linhas, secao).length > 0);
  return { ngfwModo, settingsPresente, centralNat: ligado ? true : comandosNovos ? false : null };
}

/** VIPs, grupos de VIP e IP pools (023), com os padrões que o `show` omite. Sub-blocos (`realservers`) não contam. */
function nat(linhas) {
  const saida = [];
  for (const { nome, sets } of itensDaSecao(linhas, 'config firewall vip')) {
    const v = (chave) => valores(sets, chave)[0];
    const mapeados = valores(sets, 'mappedip');
    saida.push({
      nome,
      categoria: 'vip',
      info: infoDoVip({
        tipo: v('type'),
        extip: v('extip'),
        mappedip: mapeados.length ? mapeados.join(', ') : v('mapped-addr'),
        extintf: v('extintf'),
        portforward: v('portforward') === 'enable',
        protocolo: v('protocol'),
        extport: v('extport'),
        mappedport: v('mappedport'),
      }),
    });
  }
  for (const { nome, sets } of itensDaSecao(linhas, 'config firewall vipgrp')) {
    const info = infoDoGrupoVip({ extintf: valores(sets, 'interface')[0], membros: valores(sets, 'member') });
    saida.push({ nome, categoria: 'grupo_vip', info });
  }
  for (const { nome, sets } of itensDaSecao(linhas, 'config firewall ippool')) {
    const v = (chave) => valores(sets, chave)[0];
    saida.push({
      nome,
      categoria: 'ippool',
      info: infoDoPool({ tipo: v('type'), inicio: v('startip'), fim: v('endip') }),
    });
  }
  return saida;
}

/**
 * Perfis de segurança (T1): só o nome dos `edit` de primeiro nível de cada seção. Por segurança, um `edit` de primeiro
 * nível com nome só de dígitos e SEM aspas também é ignorado (os perfis vêm entre aspas; os ids internos, não).
 */
function perfis(linhas) {
  const saida = [];
  for (const { secao, categoria, featureSet } of SECOES_DE_PERFIL) {
    for (const { nome, sets, entreAspas } of itensDaSecao(linhas, secao)) {
      if (!entreAspas && /^\d+$/.test(nome)) continue;
      const info = featureSet ? (valores(sets, 'feature-set')[0] === 'proxy' ? 'proxy' : 'flow') : null;
      saida.push({ nome, categoria, info });
    }
  }
  return saida;
}

/**
 * Nomes de regras: as linhas `set name "..."` de profundidade zero (fora de toda seção), que é a saída de
 * `show firewall policy | grep "set name"`. As de dentro de seções (ex.: `config service` do SD-WAN) não contam.
 */
function nomesDeRegras(linhas) {
  const nomes = [];
  let profundidade = 0;
  for (const linha of linhas) {
    const t = linha.trim();
    if (t === 'end') {
      if (profundidade > 0) profundidade--;
    } else if (ehConfig(t)) {
      profundidade++;
    } else if (profundidade === 0 && /^set\s+name(\s|$)/.test(t)) {
      const nome = tokens(t.replace(/^set\s+name/, ''))[0];
      if (nome) nomes.push(nome);
    }
  }
  return unicos(nomes, (n) => n);
}

const SECOES_DE_VPN = ['config vpn ipsec phase1-interface', 'config vpn ipsec phase2-interface'];
/** A linha inteira tem que ser `edit "<nome>"`: o grep também traz comentários e segredos cifrados que contêm "edit". */
const EDIT_COM_ASPAS = /^edit\s+"((?:[^"\\]|\\.)+)"$/;

/**
 * Nomes de phase1 e phase2 (024). Dois formatos: as linhas `edit "NOME"` de profundidade zero (saída de
 * `show vpn ipsec phase1-interface | grep edit`) ou a seção inteira (sem o grep), da qual só os `edit` de primeiro nível
 * são lidos. Percorre as linhas direto, sem `lerBloco`: nenhum `set` dessas seções (psksecret) é separado nem guardado.
 */
function nomesDeVpn(linhas) {
  const nomes = [];
  let profundidade = 0;
  let nivelDaSecao = null; // profundidade dos `edit` da seção de VPN aberta
  for (const linha of linhas) {
    const t = linha.trim();
    if (t === 'end') {
      if (profundidade === nivelDaSecao) nivelDaSecao = null;
      if (profundidade > 0) profundidade--;
    } else if (ehConfig(t)) {
      profundidade++;
      if (SECOES_DE_VPN.includes(t)) nivelDaSecao = profundidade;
    } else if (profundidade === 0 || profundidade === nivelDaSecao) {
      const nome = t.match(EDIT_COM_ASPAS)?.[1];
      if (nome) nomes.push(nome.replace(/\\(.)/g, '$1'));
    }
  }
  return unicos(nomes, (n) => n);
}

/* ------------------------------------------------------------------ */
/* Leitura estrutural                                                  */
/* ------------------------------------------------------------------ */

/** CRLF/CR → LF; tira o `--More--` do paginador e os backspaces que o console usa para apagá-lo. */
function normalizar(texto) {
  return String(texto ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/--More--/g, '')
    .replaceAll('\b', '');
}

/**
 * Junta numa linha lógica as linhas físicas de uma string entre aspas que atravessa linhas. Só dentro de uma seção: fora
 * dela, cada linha é solta (saída de grep, prompt), e uma aspa sem par não pode engolir as linhas seguintes (024: o grep
 * traz só a primeira linha de um comentário de várias).
 */
function linhasLogicas(conteudo) {
  const saida = [];
  let atual = null;
  let dentroDeAspas = false;
  let profundidade = 0;
  for (const linha of conteudo.split('\n')) {
    if (!dentroDeAspas) {
      const t = linha.trim();
      if (ehConfig(t)) profundidade++;
      else if (t === 'end' && profundidade > 0) profundidade--;
      if (profundidade === 0) {
        saida.push(linha);
        continue;
      }
    }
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
 * Lê o corpo de um bloco `config ... end` a partir de `inicio` (a linha depois do cabeçalho), até o `end` do mesmo
 * nível. Devolve { sets (os do próprio nível, fora de itens), itens: [{ nome, entreAspas, sets, blocos }], blocos, fim }, com
 * `blocos` = sub-blocos `{ cabecalho, sets, itens, blocos }`. Os `set` de um sub-bloco nunca entram no item/bloco pai.
 */
function lerBloco(linhas, inicio) {
  const bloco = { sets: [], itens: [], blocos: [] };
  let item = null;
  let setAtual = null;
  let i = inicio;

  for (; i < linhas.length; i++) {
    const t = linhas[i].trim();

    if (t === 'end') break; // fim do bloco
    if (ehConfig(t)) {
      const sub = lerBloco(linhas, i + 1);
      (item ? item.blocos : bloco.blocos).push({ cabecalho: t, sets: sub.sets, itens: sub.itens, blocos: sub.blocos });
      i = sub.fim;
      setAtual = null;
      continue;
    }

    if (t.startsWith('edit ') || t === 'edit') {
      if (item) bloco.itens.push(item);
      const resto = t.slice(4).trim();
      item = { nome: tokens(resto)[0] ?? '', entreAspas: resto.startsWith('"'), sets: [], blocos: [] };
      setAtual = null;
    } else if (t === 'next') {
      if (item) bloco.itens.push(item);
      item = null;
      setAtual = null;
    } else if (t.startsWith('set ')) {
      const resto = t.slice(4).trim();
      const espaco = resto.search(/\s/);
      const chave = (espaco === -1 ? resto : resto.slice(0, espaco)).toLowerCase();
      setAtual = { chave, bruto: espaco === -1 ? '' : resto.slice(espaco).trim() };
      (item ? item.sets : bloco.sets).push(setAtual);
    } else if (setAtual && t !== '' && !PALAVRAS_DE_COMANDO.test(t)) {
      // Continuação do set anterior (ex.: set member em várias linhas).
      setAtual.bruto = `${setAtual.bruto} ${t}`.trim();
    } else {
      setAtual = null;
    }
  }
  if (item) bloco.itens.push(item);
  bloco.itens = bloco.itens.filter((it) => it.nome !== '');
  return { ...bloco, fim: i };
}

/** Todas as ocorrências da seção `cabecalho` (vários VDOMs), lidas por `lerBloco`. */
function blocosDaSecao(linhas, cabecalho) {
  const blocos = [];
  for (let i = 0; i < linhas.length; i++) {
    if (linhas[i].trim() !== cabecalho) continue;
    const bloco = lerBloco(linhas, i + 1);
    blocos.push(bloco);
    i = bloco.fim;
  }
  return blocos;
}

/** Itens (`edit ... next`) de todas as ocorrências da seção. */
const itensDaSecao = (linhas, cabecalho) => blocosDaSecao(linhas, cabecalho).flatMap((b) => b.itens);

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
