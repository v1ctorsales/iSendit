// English dictionary: loaded with import() only when the active language is English
// (visitors in Brazil never download it). Same keys and {variables} as pt-BR (checked by i18n.test.js).
// Same file split as pt-BR, but loaded as a whole.
import comum from './comum';
import site from './site';
import comoFunciona from './como-funciona';
import contato from './contato';
import precos from './precos';
import precosPagina from './precos-pagina';
import naoEncontrada from './nao-encontrada';
import auth from './auth';

export default {
  comum,
  site: { ...site, comoFunciona, contato, naoEncontrada },
  precos: { ...precos, ...precosPagina },
  auth,
};
