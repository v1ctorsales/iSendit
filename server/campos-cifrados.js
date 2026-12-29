import { conferirImpressoes, criptoPadrao, ehCifrado } from './cripto.js';
import { espacoDe } from './fortios/inventario.js';
import { normalizarTermo } from './ia/termos.js';
import { falhaNoBanco } from './supabase.js';

/**
 * Mapa ÚNICO das colunas cifradas (docs/cripto.md). Toda escrita e leitura delas passa por `cifrarLinha` /
 * `decifrarLinha`: as ações não chamam `cifrar` coluna a coluna. O script de backfill (scripts/cripto.mjs) e os
 * testes (varredura do banco falso) usam o mesmo mapa.
 *
 * Ficam LEGÍVEIS no banco, de propósito: nomes de localidade e as colunas `localidade`, `interfaces.nome`, `tasks.nome`
 * (a busca usa), `empresa_origem`/`empresa_destino`, `empresas.nome`, `usuarios.nome`, `tasks.autor_nome` e
 * `tarefa_mensagens.autor_nome` (o nome da pessoa aparece na conversa, como o da empresa), status, type, nat, acao,
 * script_formato, `usuarios.perfil`, `localidades.ngfw_modo`, `localidades.central_nat`, `tasks.criada_com_ia`, `ia_apelidos.tipo`,
 * `ia_conversas.provedor`/`modelo` e os números de uso, datas e uuids.
 *
 * `tasks.mascara` é smallint (não cabe texto cifrado): o valor vai para `mascara_cifrada` (texto) e `mascara` fica null.
 */
export const CAMPOS = Object.freeze({
  tasks: Object.freeze([
    'ip',
    'mascara_cifrada',
    'membros',
    'fqdn',
    'porta',
    'interface_origem',
    'interface_destino',
    'objeto_origem',
    'objeto_destino',
    'descricao',
    'observacao',
    'user',
    'grupo',
    'script',
    'autor',
    // T0 (016): protocolo do pedido de serviço (fase 3). Nasce cifrada (CHECK no banco).
    'protocolo',
    // T1 (017): perfis de segurança da regra (JSON). Nasce cifrada (CHECK no banco).
    'perfis',
    // NAT (023): IP pool da regra e dados do VIP / IP pool pedido (JSON). Nasce cifrada (CHECK no banco).
    'nat_info',
    // VPN (024): parâmetros do pedido de VPN (JSON; nunca a chave pré-compartilhada). Nasce cifrada (CHECK no banco).
    'vpn_info',
    // Pedir com IA (025): o que o cliente escreveu, como escreveu. Nasce cifrada (CHECK no banco).
    'ia_pedido',
  ]),
  objetos: Object.freeze(['nome', 'info']),
  empresas: Object.freeze(['email']),
  // Conversa do chamado (migration 011): nasce cifrada, sem legado (CHECK no banco).
  tarefa_mensagens: Object.freeze(['texto']),
  // Usuários (migration 012): nasce cifrado, sem legado (CHECK no banco). Índice cego `email_hash` igual ao de empresas.
  // `mfa_segredo` (022): o segredo do app autenticador, também sem legado. Só entra num `select` de quem confere o código.
  usuarios: Object.freeze(['email', 'mfa_segredo']),
  // T0 (016): membros de zona / zona SD-WAN (JSON de array de nomes) e os nomes das regras do firewall da localidade
  // (JSON de array). Nascem cifradas, sem legado (CHECK no banco). Os nomes de interface continuam legíveis.
  // VPN (024): `detalhes` das zonas SD-WAN (JSON: alias, IP e se é túnel, por membro) e `vpn_nomes` (JSON de array com os
  // nomes de phase1 e phase2; null = ainda não importada desde a T2).
  interfaces: Object.freeze(['membros', 'detalhes']),
  localidades: Object.freeze(['regras_nomes', 'vpn_nomes']),
  // Pedir com IA (025): a conversa em andamento (JSON) e os apelidos por localidade. Nascem cifradas (CHECK no banco).
  ia_conversas: Object.freeze(['conteudo']),
  ia_apelidos: Object.freeze(['termo', 'alvo']),
});

/** Índices cegos: coluna do hash e a coluna de origem. */
export const INDICES = Object.freeze({
  empresas: { hash: 'email_hash', origem: 'email' },
  usuarios: { hash: 'email_hash', origem: 'email' },
  objetos: { hash: 'nome_hash', origem: 'nome' },
});

const vazio = (v) => v === null || v === undefined || v === '';

/**
 * `objetos.nome_hash` por espaço de nomes (016, `server/fortios/inventario.js`). No espaço `endereco` (address e addrgrp,
 * o padrão e o de todas as linhas anteriores à 016) é o `indiceObjeto(empresa, nome)` de sempre: os hashes atuais
 * continuam válidos. Nos outros, o nome ganha o prefixo do espaço (`servico:DNS`, `usuario:joao`, `grupo_usuario:VPN`):
 * um service `DNS` e um address `DNS` têm hashes diferentes. A unicidade no banco também inclui a coluna `espaco`.
 */
export function indiceObjetoNoEspaco(cripto, empresa, categoria, nome) {
  const espaco = espacoDe(categoria);
  return cripto.indiceObjeto(empresa, espaco === 'endereco' ? nome : `${espaco}:${nome}`);
}

/**
 * `ia_apelidos.termo_hash` (025): Administradora + tipo + termo normalizado. A tabela não tem a coluna da empresa, então
 * quem grava (server/ia/apelidos.js) e a reindexação (scripts/cripto.mjs) a informam. Fora de INDICES: nunca há legado.
 */
export const indiceApelido = (cripto, empresa, tipo, termo) =>
  cripto.indiceObjeto(empresa, `apelido:${tipo}:${normalizarTermo(termo)}`);

function calcularIndice(tabela, valor, linha, cripto) {
  if (vazio(valor)) return null;
  // O índice do e-mail não depende da tabela: o mesmo e-mail tem o mesmo hash em empresas e em usuarios.
  if (tabela === 'empresas' || tabela === 'usuarios') return cripto.indiceEmail(valor);
  return indiceObjetoNoEspaco(cripto, linha.empresa, linha.categoria, valor);
}

/**
 * Linha em texto puro → linha para gravar: colunas de CAMPOS cifradas, índice cego calculado (objetos precisam de
 * `empresa` na linha e, fora do espaço `endereco`, da `categoria`), `mascara` → `mascara_cifrada`. Só mexe nas colunas presentes na linha.
 */
export function cifrarLinha(tabela, linha, cripto = criptoPadrao) {
  const campos = CAMPOS[tabela];
  if (!campos) throw new Error(`tabela sem campos cifrados: ${tabela}`);
  const saida = { ...linha };
  if (tabela === 'tasks' && 'mascara' in saida) {
    const m = saida.mascara;
    saida.mascara = null;
    saida.mascara_cifrada = vazio(m) ? null : String(m);
  }
  const indice = INDICES[tabela];
  if (indice && indice.origem in saida)
    saida[indice.hash] = calcularIndice(tabela, saida[indice.origem], saida, cripto);
  for (const coluna of campos) {
    if (coluna in saida) saida[coluna] = cripto.cifrar(saida[coluna], { tabela, coluna });
  }
  return saida;
}

/**
 * Linha lida do banco → texto puro. Valores legados (sem o prefixo) passam como estão. Em `tasks`, `mascara` volta
 * como número (de `mascara_cifrada` quando existir, senão a legada) e `mascara_cifrada` sai da linha.
 * Valor que não decifra lança CriptoError (nunca devolve lixo nem o texto cifrado).
 */
export function decifrarLinha(tabela, linha, cripto = criptoPadrao) {
  if (!linha) return linha;
  const saida = { ...linha };
  for (const coluna of CAMPOS[tabela]) {
    if (coluna in saida) saida[coluna] = cripto.decifrar(saida[coluna], { tabela, coluna, id: linha.id });
  }
  if (tabela === 'tasks' && 'mascara_cifrada' in saida) {
    if (!vazio(saida.mascara_cifrada)) saida.mascara = Number(saida.mascara_cifrada);
    delete saida.mascara_cifrada;
  }
  return saida;
}

export const decifrarLinhas = (tabela, linhas, cripto = criptoPadrao) =>
  (linhas ?? []).map((l) => decifrarLinha(tabela, l, cripto));

/**
 * O que falta cifrar numa linha lida do banco (legado): `{}` se nada. Colunas em texto puro não vazias são cifradas,
 * o índice cego faltando é calculado (a partir do valor decifrado) e `mascara` vai para `mascara_cifrada`.
 * Usado pelo backfill e pelo import (idempotente: rodar de novo devolve `{}`).
 */
export function pendenciasDaLinha(tabela, linha, cripto = criptoPadrao) {
  const patch = {};
  for (const coluna of CAMPOS[tabela]) {
    const v = linha[coluna];
    if (coluna in linha && !vazio(v) && !ehCifrado(v)) patch[coluna] = cripto.cifrar(v, { tabela, coluna });
  }
  if (tabela === 'tasks' && !vazio(linha.mascara) && vazio(linha.mascara_cifrada)) {
    patch.mascara_cifrada = cripto.cifrar(String(linha.mascara), { tabela, coluna: 'mascara_cifrada' });
    patch.mascara = null;
  }
  const indice = INDICES[tabela];
  if (indice && vazio(linha[indice.hash])) {
    const claro = cripto.decifrar(linha[indice.origem], { tabela, coluna: indice.origem, id: linha.id });
    const hash = calcularIndice(tabela, claro, linha, cripto);
    if (hash) patch[indice.hash] = hash;
  }
  return patch;
}

/**
 * Antes do import de uma localidade: cifra e indexa os objetos legados (texto puro, sem `nome_hash`) dela, para a regra
 * "objeto de tarefa mantido" achá-los pelo hash. Mesma rotina do backfill, idempotente. Guarda otimista: só grava se a
 * linha ainda está sem hash.
 */
export async function garantirObjetosCifrados(supabase, empresa, localidade, cripto = criptoPadrao) {
  const { data, error } = await supabase
    .from('objetos')
    .select('id, nome, info, empresa, categoria, nome_hash')
    .eq('empresa', empresa)
    .eq('localidade', localidade)
    .is('nome_hash', null);
  if (error) throw falhaNoBanco('Erro ao ler os objetos legados', error);
  for (const linha of data ?? []) {
    const patch = pendenciasDaLinha('objetos', linha, cripto);
    if (!Object.keys(patch).length) continue;
    const { error: e } = await supabase.from('objetos').update(patch).eq('id', linha.id).is('nome_hash', null);
    if (e) throw falhaNoBanco('Erro ao cifrar os objetos legados', e);
  }
}

/** Confere as impressões (cache por instância) e cifra a linha: a forma de toda escrita cifrada nas ações. */
export async function paraGravar(supabase, tabela, linha) {
  await conferirImpressoes(supabase);
  return cifrarLinha(tabela, linha);
}
