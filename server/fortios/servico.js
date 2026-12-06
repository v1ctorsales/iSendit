/**
 * Serviço com vários protocolos (ajuste da T0): um `firewall service custom` com linhas TCP/UDP/SCTP, cada uma com as
 * portas de destino e uma porta de origem opcional só dela. Regras puras, usadas pelo schema de `createObjeto`, pelo
 * script e pelo que é gravado na tarefa e no inventário. O front tem o espelho em `src/lib/servico.js` (os dois são
 * testados com os mesmos casos em `src/lib/servico.test.js`).
 */
import { lerFaixaDePorta, separarPortas } from '../net.js';

/** Protocolos com faixa de portas, na ordem em que vão para o script. */
export const PROTOCOLOS_COM_PORTAS = ['TCP', 'UDP', 'SCTP'];
/** Limite do FortiOS por `*-portrange` (antes era por serviço; agora por protocolo). */
export const MAX_FAIXAS_POR_PROTOCOLO = 16;
/** Linhas por serviço (16 por protocolo, 3 protocolos). */
export const MAX_LINHAS_SERVICO = MAX_FAIXAS_POR_PROTOCOLO * PROTOCOLOS_COM_PORTAS.length;

/** Entradas de uma linha, como vão para o `*-portrange`: `destino` ou `destino:origem`. */
export function entradasDaLinha({ portas, portaOrigem }) {
  const origem = String(portaOrigem ?? '').trim();
  return separarPortas(portas).map((p) => (origem ? `${p}:${origem}` : p));
}

/**
 * Problemas das linhas, na ordem: `[{ linha (índice), campo: 'portas' | 'portaOrigem', motivo, valor?, protocolo? }]`.
 * motivo: `obrigatorio` (linha sem porta de destino), `invalida` (porta de destino), `origem` (porta de origem),
 * `repetida` (a mesma entrada `destino[:origem]` duas vezes no mesmo protocolo) e `max` (mais de 16 no protocolo).
 */
export function problemasDasLinhas(linhas) {
  const out = [];
  const porProtocolo = new Map();
  linhas.forEach((linha, i) => {
    const portas = separarPortas(linha.portas);
    const invalida = portas.find((p) => !lerFaixaDePorta(p, { min: 1 }));
    const origem = String(linha.portaOrigem ?? '').trim();
    if (!portas.length) out.push({ linha: i, campo: 'portas', motivo: 'obrigatorio' });
    else if (invalida) out.push({ linha: i, campo: 'portas', motivo: 'invalida', valor: invalida });
    if (origem && !lerFaixaDePorta(origem, { min: 0 })) out.push({ linha: i, campo: 'portaOrigem', motivo: 'origem' });
    if (!portas.length || invalida) return;
    const vistas = porProtocolo.get(linha.protocolo) ?? new Set();
    porProtocolo.set(linha.protocolo, vistas);
    for (const entrada of entradasDaLinha(linha)) {
      if (vistas.has(entrada)) {
        out.push({ linha: i, campo: 'portas', motivo: 'repetida', valor: entrada, protocolo: linha.protocolo });
        return;
      }
      vistas.add(entrada);
    }
    if (vistas.size > MAX_FAIXAS_POR_PROTOCOLO) {
      out.push({ linha: i, campo: 'portas', motivo: 'max', protocolo: linha.protocolo });
    }
  });
  return out;
}

/** As entradas agrupadas por protocolo, na ordem TCP, UDP, SCTP: `[['TCP', ['2222', '8443:1024-65535']], ...]`. */
export function entradasPorProtocolo(linhas) {
  const mapa = new Map(PROTOCOLOS_COM_PORTAS.map((p) => [p, []]));
  for (const linha of linhas) mapa.get(linha.protocolo)?.push(...entradasDaLinha(linha));
  return [...mapa].filter(([, entradas]) => entradas.length);
}

/** `tasks.protocolo`: os protocolos usados (`TCP`, `TCP/UDP`...). */
export const protocolosDasLinhas = (linhas) =>
  entradasPorProtocolo(linhas)
    .map(([p]) => p)
    .join('/');

/**
 * `tasks.porta`: com um protocolo só, as entradas como sempre foram gravadas (`2222 8443:1024-65535`); com vários, no
 * formato do resumo do import (`TCP 2222 8443:1024-65535 · UDP 2222`).
 */
export function portaDasLinhas(linhas) {
  const grupos = entradasPorProtocolo(linhas);
  if (grupos.length === 1) return grupos[0][1].join(' ');
  return resumoDasLinhas(linhas);
}

/** `info` do inventário, no formato do import: `TCP 2222 8443:1024-65535 · UDP 2222`. */
export const resumoDasLinhas = (linhas) =>
  entradasPorProtocolo(linhas)
    .map(([p, entradas]) => `${p} ${entradas.join(' ')}`)
    .join(' · ');
