import { describe, expect, it } from 'vitest';
import { htmlParaTexto, mascararEmail } from './mailer.js';

describe('mascararEmail', () => {
  it('mostra só o começo do usuário e o domínio', () => {
    expect(mascararEmail('victor@gmail.com')).toBe('vi***@gmail.com');
    expect(mascararEmail('a@pai')).toBe('a***@pai');
  });

  it('valores sem @ ou vazios não vazam nada', () => {
    expect(mascararEmail('semarroba')).toBe('***');
    expect(mascararEmail(undefined)).toBe('***');
  });
});

describe('htmlParaTexto', () => {
  it('tira as tags, volta as entidades e quebra as linhas nos blocos', () => {
    const html = '<h1>Título</h1><p>a &amp; b &lt;c&gt; &quot;d&quot;</p><a href="x">link</a><br>fim';
    expect(htmlParaTexto(html)).toBe('Título\na & b <c> "d"\nlink\nfim');
  });
});
