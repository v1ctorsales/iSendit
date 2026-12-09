/*
 * Comentário do script (auditoria, 020): o front (src/lib/comentario.js) espelha o servidor (server/fortios/script.js e
 * o schema de createRegra/createObjeto) com as mesmas constantes e a mesma decisão.
 */
import { describe, expect, it } from 'vitest';
import * as front from './comentario.js';
import * as servidor from '../../server/fortios/script.js';
import appPtBR from '../i18n/dicionarios/pt-BR/app';
import appEn from '../i18n/dicionarios/en/app';

describe('comentário do script (front = servidor)', () => {
  it('mesmas constantes', () => {
    expect(front.MARCADOR).toBe(servidor.MARCADOR);
    expect(String(front.MARCADOR_REGEX)).toBe(String(servidor.MARCADOR_REGEX));
    expect(front.MAX_COMENTARIO_REGRA).toBe(servidor.MAX_COMENTARIO_REGRA);
    expect(front.MAX_COMENTARIO_OBJETO).toBe(servidor.MAX_COMENTARIO_OBJETO);
    expect(front.MAX_COMENTARIO_OBJETO).toBe(235);
    expect(front.MAX_COMENTARIO_REGRA).toBe(1000);
  });

  it.each(['ISendIt#', 'isendit#', 'ISENDIT#9', 'antes iSeNdIt#12 depois'])('%s: marcador', (texto) => {
    expect(front.problemaDoComentario(texto, front.MAX_COMENTARIO_OBJETO)).toBe('marcador');
  });

  it('sem marcador e dentro do limite: null (ISendIt sem # e # sozinho valem)', () => {
    expect(front.problemaDoComentario('', front.MAX_COMENTARIO_OBJETO)).toBeNull();
    expect(front.problemaDoComentario('ISendIt e #3', front.MAX_COMENTARIO_OBJETO)).toBeNull();
    expect(front.problemaDoComentario('a'.repeat(235), front.MAX_COMENTARIO_OBJETO)).toBeNull();
    expect(front.problemaDoComentario('a'.repeat(1000), front.MAX_COMENTARIO_REGRA)).toBeNull();
  });

  it('limites: 236 no objeto e 1001 na regra; aspas e barras contam em dobro (como o escape do servidor)', () => {
    expect(front.problemaDoComentario('a'.repeat(236), front.MAX_COMENTARIO_OBJETO)).toBe('tamanho');
    expect(front.problemaDoComentario('a'.repeat(1001), front.MAX_COMENTARIO_REGRA)).toBe('tamanho');
    expect(front.problemaDoComentario('"'.repeat(118), front.MAX_COMENTARIO_OBJETO)).toBe('tamanho');
    expect(front.problemaDoComentario('"'.repeat(117), front.MAX_COMENTARIO_OBJETO)).toBeNull();
    for (const texto of ['a "b" \\c', '"'.repeat(40), '\\\\x']) {
      expect(front.tamanhoEscapado(texto)).toBe(servidor.escapeFortiValue(texto).length);
    }
  });

  it('texto de ajuda e erro nos dois idiomas', () => {
    expect(appPtBR.formularios.comentarioMarcadorAjuda).toBe(
      'O identificador ISendIt#<nº do chamado> é adicionado automaticamente ao final do comentário no script.'
    );
    expect(appEn.formularios.comentarioMarcadorAjuda).toBe(
      'The ISendIt#<ticket no.> identifier is added automatically to the end of the comment in the script.'
    );
    expect(appPtBR.formularios.comentarioMarcadorErro).toBe('O comentário não pode conter ISendIt#.');
    expect(appEn.formularios.comentarioMarcadorErro).toBe('The comment cannot contain ISendIt#.');
  });
});
