/**
 * Registro dos tipos de pedido do Pedir com IA no front, com os mesmos ids do servidor (server/ia/tipos; `tipos.test.js`
 * confere). A página e a conversa não citam tipo nenhum. Passo a passo para um tipo novo: docs/ia-novo-tipo.md.
 *
 * Cada arquivo exporta um objeto:
 * - `id`, `icone`, `Formulario` (`{ formulario, localidadeFixaTexto, compacto, realcar, rotuloEnviar }`);
 * - `useFormulario({ conversaIa, onCriado(resposta), onObjetoDoTermo, onLocalidadePerdida })` → `{ form, dispatch, reset, ... }`.
 *   O `dispatch` entende `localidade`, `aplicarIa`, `fimDoRealce`, `sugerirNome` e `reset`. Os hooks de todos os tipos ficam
 *   vivos na página: é o que guarda o rascunho de cada um;
 * - `preenchido(form)` e `mudancaVale(form, mudanca)`;
 * - `faltas(f, t)`: `[{ id, texto, campo?, opcoes? }]` na ordem da tela, com `opcoes` (`{ valor, nome, info, interface? }`) nas
 *   interfaces; `bloqueado(f)`: a localidade não permite este pedido;
 * - `interfaces`: os campos que `faltas` oferece em botões; `comAlias`: os que guardam o nome com o "(alias: X)";
 * - `chips`: os campos que abrem o painel Novo objeto (`{ chave, id, campo, pedir }`); vazio = o formulário não tem o painel;
 * - `idDoCampo(campo)`; `irPara(f, id)` opcional; `apelido(campo, form)`: o tipo do apelido, ou undefined;
 * - `valor(t, campo, valor)`: como aparece na conversa; null = não aparece;
 * - `nome` (null = pergunta): `{ id, max, sugerir(f), atual(form), situacao(f) }`.
 * - `comNoCampo`: os campos com frase própria em `ia.tipos.<id>.noCampo` ("na origem"); os outros usam "em {campo}".
 * Opcionais: `decide` (o campo que muda o pedido inteiro), `blocoDaMudanca(t, m, { termo, noCampo })` (troca partes do bloco),
 * `rotuloDaOpcao(t, m, opcao)`, `motivo(m)`, `aviso(t, resposta)`,
 * `aoAbrir(t)`, `aoFicarPronta(t, f)`, `avisoDoCampo(t, form, campo)`, `mudancasDaOpcao(bloco, opcao)` e `paraPainel(mudancas)`.
 *
 * Textos: `ia.tipos.<id>` nos dois dicionários.
 */
import { objeto } from './objeto';
import { regra } from './regra';
import { vpn } from './vpn';

const REGISTRO = [regra, objeto, vpn];

export const TIPOS = Object.freeze(Object.fromEntries(REGISTRO.map((tipo) => [tipo.id, tipo])));
export const IDS = Object.freeze(Object.keys(TIPOS));
export const ehTipo = (id) => typeof id === 'string' && Object.hasOwn(TIPOS, id);

/** O tipo que abre preenchido no painel Novo objeto, sem sair do pedido em andamento. */
export const cabeNoPainel = (id, aberto) => Boolean(TIPOS[id].paraPainel && TIPOS[aberto]?.chips.length);

/** O estado de todos os formulários, por id. */
export function useFormularios(opcoesDe) {
  const formularios = {};
  // O registro é fixo: a ordem dos hooks nunca muda.
  for (const tipo of REGISTRO) formularios[tipo.id] = tipo.useFormulario(opcoesDe(tipo.id));
  return formularios;
}
