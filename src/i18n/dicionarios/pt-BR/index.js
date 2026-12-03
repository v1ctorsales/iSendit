// Dicionário pt-BR completo, área por área. A primeira parte da chave é a área (`site.landing.hero.titulo`).
// No app, só o que a landing e o layout usam vai no pacote inicial (inicial.js); os textos de cada página
// entram com o chunk dela (paginas.js). Este arquivo junta tudo para os testes de paridade com o inglês.
// A fase 2 acrescenta app, tarefas, formularios, configuracoes e erros.
import inicial from './inicial';
import { TEXTOS_AUTH, TEXTOS_COMO_FUNCIONA, TEXTOS_CONTATO, TEXTOS_NAO_ENCONTRADA, TEXTOS_PRECOS } from './paginas';
import { mesclar } from '../../mesclar';

export default [TEXTOS_COMO_FUNCIONA, TEXTOS_CONTATO, TEXTOS_PRECOS, TEXTOS_NAO_ENCONTRADA, TEXTOS_AUTH].reduce(
  (dic, parte) => mesclar(dic, parte),
  mesclar({}, inicial)
);
