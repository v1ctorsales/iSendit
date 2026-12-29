/*
 * Um termo da pessoa → o objeto do inventário, em funções puras, para todos os tipos de pedido (server/ia/tipos). A IA só
 * separou a frase em termos: aqui cada um é procurado. Só o que é EXATO preenche sozinho; parecido vira opção para clicar.
 *
 * Os termos chegam sem marcadores. Quem chama escolhe os `candidatos`: só o que o campo do formulário aceita.
 */
import { descricaoDeNat, lerJsonDeNat } from '../fortios/nat.js';
import { PROTOCOLOS_COM_PORTAS } from '../fortios/servico.js';
import { lerFaixaDePorta } from '../net.js';
import { aceitaNoCampo, ehVip, INTERFACE_SEMPRE } from '../regra-inventario.js';
import {
  chaveDoTermo,
  dobrar,
  ehGenerica,
  intervaloDoInfo,
  lerTermo,
  normalizarTermo,
  numeroParaIp,
} from './termos.js';

export const MAX_OPCOES = 8;
/** Tipo de apelido → os campos do payload em que ele vale. */
const CAMPOS_DO_APELIDO = {
  endereco: ['objetoorigem', 'objetodestino'],
  servico: ['porta'],
  usuario: ['objetouser'],
  grupo_usuario: ['objetogrupo'],
};

/** O alvo de um apelido existe no inventário (nome exato)? */
export function alvoExiste(tipo, alvo, { interfaces, objetos }) {
  if (tipo === 'interface') return alvo === INTERFACE_SEMPRE || interfaces.some((i) => i.nome === alvo);
  return objetos.some((o) => o.nome === alvo && CAMPOS_DO_APELIDO[tipo].some((campo) => aceitaNoCampo(campo, o)));
}

/* ------------------------------------------------------------------ */
/* Candidatos e resultados                                             */
/* ------------------------------------------------------------------ */

/** O `info` como em `objetos.list`: o JSON de NAT nunca sai. */
function infoVisivel(o) {
  if (ehVip(o)) return descricaoDeNat(o.categoria, o.info);
  return o.categoria === 'usuario' && o.info ? `type: ${o.info}` : (o.info ?? null);
}
export const candidatoDoObjeto = (o) => ({ nome: o.nome, nomes: [o.nome], info: infoVisivel(o), objeto: o });

export const candidatoDaInterface = (i) => ({
  nome: i.nome,
  nomes: [i.nome, i.alias].filter(Boolean),
  info: i.alias ?? (i.membros.length ? i.membros.join(', ') : null),
  // O membro de uma zona não vai numa regra: quem o cita quer a zona.
  membros: [...i.membros, ...Object.values(i.detalhes ?? {}).map((d) => d?.alias)].filter(Boolean),
});

export const unicos = (candidatos) => [...new Map(candidatos.map((c) => [c.nome, c])).values()];

const preenchido = (nome, via) => ({
  situacao: 'preenchido',
  // `all`, `ALL` e `any` liberam tudo, tenham vindo de onde vierem: a tela destaca.
  via: ['all', 'any'].includes(dobrar(nome)) ? 'qualquer' : via,
  nomes: [nome],
});

/** Achados exatos: um preenche, vários viram opção. Nenhum = null (tenta o próximo passo). */
function exatos(candidatos, via) {
  const achados = unicos(candidatos);
  if (!achados.length) return null;
  return achados.length === 1 ? preenchido(achados[0].nome, via) : escolher(achados);
}

export function escolher(candidatos, novoObjeto) {
  const achados = unicos(candidatos);
  return {
    situacao: 'escolher',
    opcoes: achados.slice(0, MAX_OPCOES).map(({ nome, info }) => ({ nome, info })),
    total: achados.length,
    ...(novoObjeto ? { novoObjeto } : {}),
  };
}

export const semAchar = (parecidos, novoObjeto) =>
  parecidos.length
    ? escolher(parecidos, novoObjeto)
    : { situacao: 'nao_encontrado', ...(novoObjeto ? { novoObjeto } : {}) };

/* ------------------------------------------------------------------ */
/* Por nome (todos os campos)                                          */
/* ------------------------------------------------------------------ */

/** Passos 1 a 3: o nome como está, o apelido e o nome sem diferenciar maiúsculas, acentos e separadores. */
function porNome(termo, candidatos, apelidos) {
  const iguais = (comparar) => candidatos.filter((c) => c.nomes.some(comparar));
  // Uma palavra genérica (`WAN`) pode ter apelido, e ele vale mais que um objeto de mesmo nome.
  if (!ehGenerica(termo)) {
    const exato = exatos(
      iguais((n) => n === termo),
      'nome'
    );
    if (exato) return exato;
  }
  // Em IP e MAC os separadores contam: `10.0.0.1-5` não é `10.0.0.15`.
  const comparavel = lerTermo(termo).tipo === 'texto' ? normalizarTermo : dobrar;
  const alvo = comparavel(termo);
  if (!alvo) return null;
  const doApelido = apelidos.get(alvo);
  return (
    exatos(doApelido === undefined ? [] : candidatos.filter((c) => c.nome === doApelido), 'apelido') ??
    exatos(
      iguais((n) => comparavel(n) === alvo),
      'nome'
    )
  );
}

const SEM_PESO = new Set('a o as os e de do da dos das no na em the of to and'.split(' '));
const palavrasDe = (texto) =>
  dobrar(texto)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Passo 6: todas as palavras do termo estão no nome, ou o nome inteiro está no termo. Os nomes mais curtos primeiro. */
function parecidosPorNome(termo, candidatos) {
  const palavras = palavrasDe(termo).filter((p) => !SEM_PESO.has(p));
  if (!palavras.length) return [];
  // Entre espaços: `SRV-ERP` está em "servidor SRV-ERP", mas não em `SRV-ERP-02`.
  const frase = ` ${chaveDoTermo(termo)} `;
  return candidatos
    .filter((c) =>
      c.nomes.some((nome) => {
        const dobrado = dobrar(nome);
        if (palavras.every((p) => dobrado.includes(p))) return true;
        return nome.length >= 3 && !ehGenerica(nome) && frase.includes(` ${chaveDoTermo(nome)} `);
      })
    )
    .sort((a, b) => a.nome.length - b.nome.length);
}

export function procurarNome({ termo, candidatos, apelidos }) {
  if (lerTermo(termo).tipo === 'qualquer') return null; // sem usuário = qualquer um: nada a preencher
  return porNome(termo, candidatos, apelidos) ?? semAchar(parecidosPorNome(termo, candidatos));
}

function qualquer(candidatos) {
  const todos = candidatos.find((c) => dobrar(c.nome) === 'all');
  return todos ? preenchido(todos.nome, 'qualquer') : { situacao: 'nao_encontrado' };
}

const ehInternet = (termo) => /^(?:(?:a|na|the) )?internet$/.test(chaveDoTermo(termo));

/** Os lados de uma regra e a interface de cada um. */
const INTERFACE_DO_LADO = { objetoorigem: 'interfaceOrigem', objetodestino: 'interfaceDestino' };

/**
 * "internet" (origem ou destino): um apelido ou um objeto com esse nome preenche. Senão, `all` é só uma opção.
 * `conferirInterface`: o campo da interface desse lado. `all` sem ela inclui a rede interna.
 */
function procurarInternet({ termo, candidatos, apelidos, payload }) {
  const conferirInterface = INTERFACE_DO_LADO[payload];
  const nome = porNome(termo, candidatos, apelidos) ?? porNome('internet', candidatos, apelidos);
  if (nome) return nome.via === 'qualquer' ? { ...nome, conferirInterface } : nome;
  return { ...escolher(candidatos.filter((c) => dobrar(c.nome) === 'all')), conferirInterface };
}

/* ------------------------------------------------------------------ */
/* Endereço                                                            */
/* ------------------------------------------------------------------ */

export const fqdnDe = (info) => /^set fqdn "?([^"]+?)"?$/.exec(info ?? '')?.[1].toLowerCase() ?? null;
export const macsDe = (info) =>
  /^set macaddr /.test(info ?? '') ? (info.toLowerCase().match(/[0-9a-f:]{17}/g) ?? []) : [];
/** `*.exemplo.com` cobre `app.exemplo.com`. */
const cobre = (curinga, dominio) => curinga.startsWith('*.') && dominio.endsWith(curinga.slice(1));

/** O que dá para saber do termo além do nome: os achados exatos, os que o contêm e o objeto que dá para pedir. */
function porEndereco(lido, candidatos, aceitaMac) {
  if (lido.tipo === 'ip') {
    const comRede = candidatos
      .map((c) => ({ ...c, rede: intervaloDoInfo(c.objeto.info) }))
      .filter((c) => c.rede && c.rede.inicio <= lido.inicio && c.rede.fim >= lido.fim)
      .sort((a, b) => a.rede.fim - a.rede.inicio - (b.rede.fim - b.rede.inicio));
    const igual = (c) => c.rede.inicio === lido.inicio && c.rede.fim === lido.fim;
    // Quem escreve o IP de um VIP quer publicar por ele: é opção, nunca preenche.
    const vips = candidatos.filter((c) => {
      const vip = c.objeto.categoria === 'vip' && lido.prefixo === 32 && lerJsonDeNat(c.objeto.info);
      return vip && [vip.extip, vip.mappedip].includes(numeroParaIp(lido.inicio));
    });
    return {
      via: 'ip',
      iguais: comRede.filter(igual),
      contem: [...vips, ...comRede],
      novo: lido.prefixo && { tipo: 'ip', ip: numeroParaIp(lido.inicio), masc: `/${lido.prefixo}` },
    };
  }
  if (lido.tipo === 'dominio') {
    const { dominio } = lido;
    const comFqdn = candidatos.map((c) => ({ ...c, fqdn: fqdnDe(c.objeto.info) })).filter((c) => c.fqdn);
    return {
      via: 'dominio',
      iguais: comFqdn.filter((c) => c.fqdn === dominio),
      contem: comFqdn.filter((c) => cobre(c.fqdn, dominio)),
      novo: { tipo: 'fqdn', fqdn: dominio },
    };
  }
  if (lido.tipo === 'mac') {
    const comMac = candidatos
      .map((c) => ({ ...c, macs: macsDe(c.objeto.info) }))
      .filter((c) => c.macs.includes(lido.mac));
    return {
      via: 'mac',
      iguais: comMac.filter((c) => c.macs.length === 1),
      contem: comMac,
      // MAC não vale no destino de uma regra.
      novo: aceitaMac && { tipo: 'mac', macs: lido.mac },
    };
  }
  return null;
}

/** `payload`: o lado da regra; sem ele (membro de grupo, rede de VPN), "internet" é um nome como outro qualquer. */
export function procurarEndereco({ termo, candidatos, apelidos, payload }) {
  if (ehInternet(termo) && INTERFACE_DO_LADO[payload])
    return procurarInternet({ termo, candidatos, apelidos, payload });
  const lido = lerTermo(termo);
  if (lido.tipo === 'qualquer') return qualquer(candidatos);
  const nome = porNome(termo, candidatos, apelidos);
  if (nome) return nome;
  const endereco = porEndereco(lido, candidatos, payload !== 'objetodestino');
  if (!endereco) return semAchar(parecidosPorNome(termo, candidatos));
  return exatos(endereco.iguais, endereco.via) ?? semAchar(endereco.contem, endereco.novo || undefined);
}

/* ------------------------------------------------------------------ */
/* Serviço                                                             */
/* ------------------------------------------------------------------ */

/** `TCP 443 8443:1024-65535 · UDP 53` → `[{ protocolo, inicio, fim, comOrigem }]`. */
function portasDoInfo(info) {
  return String(info ?? '')
    .split(' · ')
    .flatMap((parte) => {
      const [protocolo, ...entradas] = parte.split(' ');
      if (!PROTOCOLOS_COM_PORTAS.includes(protocolo)) return [];
      return entradas.flatMap((entrada) => {
        const [destino, origem] = entrada.split(':');
        const faixa = lerFaixaDePorta(destino, { min: 0 });
        return faixa ? [{ protocolo, ...faixa, comOrigem: Boolean(origem) }] : [];
      });
    });
}

export function procurarServico({ termo, servico, candidatos, apelidos }) {
  const { nome, protocolo, porta } = servico;
  if (nome && lerTermo(nome).tipo === 'qualquer' && !porta) return qualquer(candidatos);
  const doNome = nome ? porNome(nome, candidatos, apelidos) : null;
  if (!porta) {
    if (doNome) return doNome;
    // Só o protocolo, em qualquer um dos campos ("ICMP"): os serviços dele são opções.
    const pedido = nome ? nome.toUpperCase() : protocolo;
    const doProtocolo = candidatos.filter((c) => (c.info ?? '').split(' ')[0] === pedido);
    return semAchar([...parecidosPorNome(nome || termo, candidatos), ...doProtocolo]);
  }

  const pedida = lerFaixaDePorta(porta);
  const aceitos = protocolo ? [protocolo] : ['TCP', 'UDP'];
  const comPortas = candidatos.map((c) => ({ ...c, portas: portasDoInfo(c.objeto.info) }));
  const igual = (p) =>
    aceitos.includes(p.protocolo) && p.inicio === pedida.inicio && p.fim === pedida.fim && !p.comOrigem;
  const so = comPortas.filter((c) => c.portas.length > 0 && c.portas.every(igual));
  // Nome e porta juntos: o serviço achado pelo nome só vale se a porta dele for a pedida ("HTTPS na 8443" não é HTTPS).
  if (doNome?.nomes && so.some((c) => c.nome === doNome.nomes[0])) return doNome;
  const daPorta = exatos(so, 'porta');
  if (daPorta) return daPorta;

  const inclui = (p) => aceitos.includes(p.protocolo) && p.inicio <= pedida.inicio && p.fim >= pedida.fim;
  const tamanho = (c) => c.portas.reduce((soma, p) => soma + p.fim - p.inicio + 1, 0);
  const incluem = comPortas.filter((c) => c.portas.some(inclui)).sort((a, b) => tamanho(a) - tamanho(b));
  const nomes = [...(doNome?.nomes ?? []), ...(doNome?.opcoes ?? []).map((o) => o.nome)];
  return semAchar(
    [
      ...candidatos.filter((c) => nomes.includes(c.nome)),
      ...(nome ? parecidosPorNome(nome, candidatos) : []),
      ...incluem,
    ],
    { tipo: 'servico', linhas: [{ protocolo, portas: porta, portaOrigem: '' }] }
  );
}

/* ------------------------------------------------------------------ */
/* Interface                                                           */
/* ------------------------------------------------------------------ */

/** `comAny` false: o campo não aceita `any` (quem chama já recusou "qualquer"). */
export function procurarInterface({ termo, candidatos, apelidos, comAny = true }) {
  if (comAny && lerTermo(termo).tipo === 'qualquer') return preenchido(INTERFACE_SEMPRE, 'qualquer');
  const any = comAny ? [{ nome: INTERFACE_SEMPRE, nomes: [], membros: [] }] : [];
  const nome = porNome(termo, [...candidatos, ...any], apelidos);
  if (nome) return nome;
  const alvo = normalizarTermo(termo);
  const zonas = candidatos.filter((c) => c.membros.some((m) => normalizarTermo(m) === alvo));
  return semAchar([...zonas, ...parecidosPorNome(termo, candidatos)]);
}

/** Interface ainda não dita: as da localidade, se couberem nas opções (`opcoes` vazia = são muitas). */
export const interfaceEmFalta = (campo, candidatos) => ({
  campo,
  termo: '',
  situacao: 'escolher',
  opcoes: candidatos.length > MAX_OPCOES ? [] : candidatos.map(({ nome, info }) => ({ nome, info })),
  total: candidatos.length,
});

/** Os apelidos de um tipo, prontos para as buscas: termo normalizado → nome do objeto. */
export const apelidosDoTipo = (apelidos, tipo) =>
  new Map(apelidos.filter((a) => a.tipo === tipo).map((a) => [normalizarTermo(a.termo), a.alvo]));
