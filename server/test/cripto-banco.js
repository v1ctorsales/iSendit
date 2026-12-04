import { CAMPOS, decifrarLinha } from '../campos-cifrados.js';
import { criptoPadrao, ehCifrado, impressao } from '../cripto.js';

/** Linhas de `cripto_chaves` com as impressões das chaves de teste (vitest.config.mjs): o banco "certo". */
export function linhasCriptoChaves(cripto = criptoPadrao) {
  const { chaves, indice } = cripto.config;
  return [
    ...[...chaves].map(([kid, chave]) => ({ kid, impressao: impressao(chave), criada_em: '2026-12-01' })),
    { kid: 'indice', impressao: impressao(indice), criada_em: '2026-12-01' },
  ];
}

/** Linha do banco falso em texto puro (para as asserções que leem o banco). */
export const claro = (tabela, linha) => decifrarLinha(tabela, linha);

/**
 * Colunas de CAMPOS que estão em texto puro (não vazias e sem o prefixo `enc:v`): `[{ tabela, id, coluna }]`.
 * `ids` (opcional, por tabela): só essas linhas (as semeadas como legado ficam de fora).
 */
export function textoPuroNoBanco(banco, { ignorar = {} } = {}) {
  const achados = [];
  for (const [tabela, colunas] of Object.entries(CAMPOS)) {
    for (const linha of banco.linhas(tabela)) {
      if (ignorar[tabela]?.includes(linha.id)) continue;
      for (const coluna of colunas) {
        const v = linha[coluna];
        if (v !== null && v !== undefined && v !== '' && !ehCifrado(v)) achados.push({ tabela, id: linha.id, coluna });
      }
    }
  }
  return achados;
}
