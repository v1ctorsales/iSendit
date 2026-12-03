// Textos pt-BR de cada página, no formato do dicionário. Cada página importa o seu e chama
// `adicionarTextos('pt-BR', ...)` no carregamento do módulo (antes do primeiro render): assim o texto
// vai no chunk da página e não pesa no pacote inicial.
import comoFunciona from './como-funciona';
import contato from './contato';
import precosPagina from './precos-pagina';
import naoEncontrada from './nao-encontrada';
import auth from './auth';

export const TEXTOS_COMO_FUNCIONA = { site: { comoFunciona } };
export const TEXTOS_CONTATO = { site: { contato } };
export const TEXTOS_PRECOS = { precos: precosPagina };
export const TEXTOS_NAO_ENCONTRADA = { site: { naoEncontrada } };
export const TEXTOS_AUTH = { auth };
