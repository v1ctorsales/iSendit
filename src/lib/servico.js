/**
 * Serviço com vários protocolos (ajuste da T0), no front: as linhas do formulário (TCP/UDP/SCTP, portas de destino e
 * porta de origem opcional), as mesmas regras do servidor (`server/fortios/servico.js`; `servico.test.js` confere os
 * dois com os mesmos casos) e a leitura de `tasks.protocolo` + `tasks.porta` para o detalhe do chamado.
 */
import { isFaixaDePorta, separarPortas } from './net';

export const PROTOCOLOS_COM_PORTAS = ['TCP', 'UDP', 'SCTP'];
export const MAX_FAIXAS_POR_PROTOCOLO = 16;
export const MAX_LINHAS_SERVICO = MAX_FAIXAS_POR_PROTOCOLO * PROTOCOLOS_COM_PORTAS.length;

/** Linha nova do formulário (`id` só para a chave do React e os ids dos campos). */
export const novaLinha = (id, protocolo = 'TCP') => ({ id, protocolo, portas: '', portaOrigem: '' });

/** Ids dos campos de uma linha (o "Falta:" e os erros do formulário usam os mesmos). */
export const idsDaLinha = (id) => ({
  protocolo: `obj-linha-${id}-protocolo`,
  portas: `obj-linha-${id}-portas`,
  portaOrigem: `obj-linha-${id}-origem`,
});

/** "+ Adicionar protocolo": linha nova no fim (até o limite). O id é o maior + 1. */
export function adicionarLinha(linhas) {
  if (linhas.length >= MAX_LINHAS_SERVICO) return linhas;
  const id = Math.max(0, ...linhas.map((l) => l.id)) + 1;
  return [...linhas, novaLinha(id)];
}

/** Remove a linha; a última que sobra não sai (mínimo de 1 linha). */
export function removerLinha(linhas, id) {
  if (linhas.length <= 1) return linhas;
  return linhas.filter((l) => l.id !== id);
}

/** Troca um campo de uma linha. */
export const mudarLinha = (linhas, id, campo, valor) => linhas.map((l) => (l.id === id ? { ...l, [campo]: valor } : l));

/** Entradas de uma linha, como no `*-portrange`: `destino` ou `destino:origem`. */
export function entradasDaLinha({ portas, portaOrigem }) {
  const origem = String(portaOrigem ?? '').trim();
  return separarPortas(portas).map((p) => (origem ? `${p}:${origem}` : p));
}

/**
 * Problemas das linhas (o mesmo do servidor): `[{ linha (índice), campo: 'portas' | 'portaOrigem', motivo, valor?,
 * protocolo? }]`, motivo `obrigatorio` | `invalida` | `origem` | `repetida` | `max`.
 */
export function problemasDasLinhas(linhas) {
  const out = [];
  const porProtocolo = new Map();
  linhas.forEach((linha, i) => {
    const portas = separarPortas(linha.portas);
    const invalida = portas.find((p) => !isFaixaDePorta(p, { min: 1 }));
    const origem = String(linha.portaOrigem ?? '').trim();
    if (!portas.length) out.push({ linha: i, campo: 'portas', motivo: 'obrigatorio' });
    else if (invalida) out.push({ linha: i, campo: 'portas', motivo: 'invalida', valor: invalida });
    if (origem && !isFaixaDePorta(origem, { min: 0 })) out.push({ linha: i, campo: 'portaOrigem', motivo: 'origem' });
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

/** Entradas agrupadas por protocolo, na ordem TCP, UDP, SCTP. */
export function entradasPorProtocolo(linhas) {
  const mapa = new Map(PROTOCOLOS_COM_PORTAS.map((p) => [p, []]));
  for (const linha of linhas) mapa.get(linha.protocolo)?.push(...entradasDaLinha(linha));
  return [...mapa].filter(([, entradas]) => entradas.length);
}

/** Resumo como o do inventário: `TCP 2222 8443:1024-65535 · UDP 2222`. */
export const resumoDasLinhas = (linhas) =>
  entradasPorProtocolo(linhas)
    .map(([p, entradas]) => `${p} ${entradas.join(' ')}`)
    .join(' · ');

/**
 * Portas de um chamado de serviço para o detalhe: `[{ protocolo, destino, origem }]`. Lê os dois formatos de
 * `tasks.porta`: um protocolo só (`protocolo` = `TCP`, `porta` = `2222 8443:1024-65535`, inclusive os chamados antigos) e
 * vários (`protocolo` = `TCP/UDP`, `porta` = `TCP 2222 · UDP 53`).
 */
export function portasDoChamado(protocolo, porta) {
  const texto = String(porta ?? '').trim();
  if (!texto) return [];
  const padrao = String(protocolo ?? '').toUpperCase();
  const out = [];
  for (const grupo of texto.split('·')) {
    const tokens = grupo.trim().split(/\s+/).filter(Boolean);
    const proprio = PROTOCOLOS_COM_PORTAS.includes(tokens[0]?.toUpperCase()) ? tokens.shift().toUpperCase() : padrao;
    for (const token of tokens) {
      const [destino, origem] = token.split(':');
      out.push({ protocolo: proprio, destino, origem: origem ?? '' });
    }
  }
  return out;
}
