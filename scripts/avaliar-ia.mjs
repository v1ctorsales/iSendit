/*
 * npm run ia:avaliar [-- deteccao | regra | objeto | vpn]: as frases inventadas de avaliar-ia-casos.mjs contra o provedor DE
 * VERDADE (chave e variáveis do .env.local). Sem banco e sem nenhum dado de cliente. Mostra o acerto por campo, os erros
 * graves, as segundas chamadas, os tokens e o tempo. É o mesmo motor da API: marcador copiado errado também é corrigido aqui.
 *
 * ⚠ Gasta a cota do dia, que é a mesma do iSendIt no ar: até 60 chamadas com todas as partes. Leva alguns minutos: espera
 * entre as chamadas para caber na cota por minuto.
 */
import { prepararNomes, semSegredos } from '../server/ia/mascarar.js';
import { CONTEUDO_NOVO, processar } from '../server/ia/motor.js';
import { provedorAtivo } from '../server/ia/provedor.js';
import {
  CASOS,
  conferirCaso,
  CONTEXTO,
  EMPRESAS,
  frasesDe,
  INVENTARIO,
  MAX_CHAMADAS,
  montarObtido,
  PARTES,
  preencher,
} from './avaliar-ia-casos.mjs';

const nomes = prepararNomes({ inventario: INVENTARIO, empresas: EMPRESAS });

/** Cota gratuita do Groq para os gpt-oss: 10 chamadas e 8 mil tokens por minuto. */
const TOKENS_POR_MINUTO = 8000;
const CHAMADAS_POR_MINUTO = 10;
/** Entre a primeira e a segunda chamada da mesma mensagem. */
const ESPERA_DA_SEGUNDA = 15_000;

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Uma conversa inteira pelo mesmo motor da ação `conversarIa`. A segunda chamada só acontece se couber no total. */
async function conversar(frases, uso) {
  let conteudo = CONTEUDO_NOVO;
  let form = {};
  const naoUsados = [];
  let ultimo = null;
  let segundas = 0;
  for (const frase of frases) {
    await esperar(Math.max(0, uso.livreEm - Date.now()));
    uso.restantes -= 1;
    const inicio = Date.now();
    ultimo = await processar({
      entrada: { mensagem: semSegredos(frase, nomes), formularioIntocado: false },
      conteudo,
      nomes,
      contexto: CONTEXTO,
      idioma: 'pt-BR',
      segundaChamada: async () => {
        const cabe = uso.chamadas + 1 + uso.restantes < MAX_CHAMADAS;
        // A primeira ainda não entrou na conta da cota por minuto: espera por uma mensagem média.
        if (cabe) await esperar(ESPERA_DA_SEGUNDA);
        return cabe;
      },
    });
    const { chamadas, tokensEntrada, tokensSaida } = ultimo;
    uso.chamadas += chamadas;
    segundas += chamadas - 1;
    uso.tempos.push(Date.now() - inicio - (chamadas - 1) * ESPERA_DA_SEGUNDA);
    uso.entrada.push(tokensEntrada);
    uso.saida.push(tokensSaida);
    const fracao = Math.max((tokensEntrada + tokensSaida) / TOKENS_POR_MINUTO, chamadas / CHAMADAS_POR_MINUTO);
    uso.livreEm = inicio + fracao * 66_000; // 10% de folga
    conteudo = ultimo.conteudo;
    form = preencher(form, ultimo.resposta);
    naoUsados.push(...ultimo.resposta.naoUsados);
  }
  return { obtido: montarObtido(ultimo, form, naoUsados), segundas };
}

const media = (lista) => Math.round(lista.reduce((a, b) => a + b, 0) / (lista.length || 1));

const pedida = process.argv[2];
if (pedida && !PARTES.includes(pedida)) {
  console.error(`Parte desconhecida. Use: ${PARTES.join(', ')} (ou nada, para todas).`);
  process.exit(1);
}
const provedor = provedorAtivo();
if (!provedor) {
  console.error('Sem provedor de IA: confira IA_PROVEDOR e a chave dele no .env.local.');
  process.exit(1);
}
const partes = pedida ? [pedida] : PARTES;
const casos = partes.flatMap((parte) =>
  CASOS[parte].map((caso) => ({
    parte,
    frases: frasesDe(caso),
    esperado: { ...(parte === 'deteccao' ? {} : { tipo: parte }), ...caso[1] },
  }))
);
const minimo = casos.reduce((soma, { frases }) => soma + frases.length, 0);
const maximo = Math.min(MAX_CHAMADAS, minimo * 2);
console.log(
  `${provedor.nome}, ${provedor.modelo}: ${partes.join(', ')}. ${casos.length} casos, ${minimo} a ${maximo} chamadas.`
);
console.log('⚠ Saem da cota do DIA, a mesma do iSendIt no ar. Começa em 5 s; Ctrl+C cancela.\n');
await esperar(5000);

const uso = { livreEm: 0, chamadas: 0, restantes: minimo, entrada: [], saida: [], tempos: [] };
const porCampo = {};
const porParte = Object.fromEntries(partes.map((p) => [p, { certos: 0, casos: 0, graves: 0, segundas: 0 }]));
for (const { parte, frases, esperado } of casos) {
  const erros = [];
  let r = { obtido: null, segundas: 0 };
  try {
    r = await conversar(frases, uso);
  } catch (err) {
    erros.push(`erro: ${err.motivo ?? err.name}`);
    if (err.motivo === 'cota' || err.motivo === 'configuracao') {
      console.error(`Parou: ${err.motivo}.`);
      break;
    }
  }
  const resultado = conferirCaso(r.obtido, esperado);
  for (const { campo, certo } of resultado.campos) {
    const placar = (porCampo[`${parte} ${campo}`] ??= { certo: 0, total: 0 });
    placar.total++;
    if (certo) placar.certo++;
  }
  erros.push(...resultado.erros);
  const placar = porParte[parte];
  placar.casos++;
  placar.graves += resultado.graves.length;
  if (!erros.length) placar.certos++;
  if (r.segundas) placar.segundas++;
  console.log(`${erros.length ? '✗' : '✓'} [${parte}] ${frases.join(' → ')}${r.segundas ? ' (2ª chamada)' : ''}`);
  for (const g of resultado.graves) console.log(`    GRAVE: ${g}`);
  for (const e of erros) console.log(`    ${e}`);
  if (r.obtido?.naoUsados.length) console.log(`    avisou que não usou: ${r.obtido.naoUsados.join(', ')}`);
}

const somar = (chave) => Object.values(porParte).reduce((soma, p) => soma + p[chave], 0);
console.log(`\nCasos certos: ${somar('certos')} de ${somar('casos')}. GRAVES: ${somar('graves')}.`);
console.table(porParte);
console.table(porCampo);
console.log(`Chamadas: ${uso.chamadas}. Casos com segunda chamada: ${somar('segundas')} de ${somar('casos')}.`);
if (somar('segundas') * 5 > somar('casos')) console.log('⚠ Passou de 1 em 5: melhore as pistas em server/ia/tipos.');
console.log(`Tokens por mensagem (média): ${media(uso.entrada)} de entrada + ${media(uso.saida)} de saída`);
console.log(`Tempo por mensagem: média ${media(uso.tempos)} ms, máximo ${Math.max(0, ...uso.tempos)} ms`);
