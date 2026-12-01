/**
 * Converte o `script` gravado em tasks.script em texto puro, pronto para colar no FortiGate.
 *
 * As tarefas antigas guardam o script como HTML (`<span style=…>`, `&nbsp;` para indentar,
 * `&quot;`, às vezes `<br>`), com quebras de linha reais. Aqui:
 * - `<br>` vira `\n`;
 * - o HTML é lido com DOMParser (documento inerte: nada é executado nem renderizado) e só o
 *   textContent é usado;
 * - `&nbsp;` (U+00A0) vira espaço comum;
 * - espaços NÃO são colapsados: indentação e quebras ficam iguais às exibidas (corrige B6);
 * - só saem as linhas em branco do começo/fim e os espaços no fim de cada linha.
 * Sem tags nem entidades (scripts futuros em texto puro), o texto é usado como está.
 */
const HTML_HINT = /<\/?[a-z][^>]*>|&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i;

export function scriptToText(script) {
  if (script === null || script === undefined) return '';
  let text = String(script).replace(/\r\n?/g, '\n');

  if (HTML_HINT.test(text)) {
    const withBreaks = text.replace(/<br\s*\/?>/gi, '\n');
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(`<!doctype html><body><pre>${withBreaks}</pre>`, 'text/html');
      const pre = doc.body.querySelector('pre');
      text = (pre ?? doc.body).textContent ?? '';
    } else {
      // Ambiente sem DOM: tira as tags e decodifica as entidades usadas pelo gerador.
      text = withBreaks
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
    }
  }

  return text
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '');
}

/*
 * Exemplos (verificados no navegador; não há runner de testes até a fase 5):
 *
 * 1) Script legado de regra:
 *    scriptToText(`config firewall policy
 *    &nbsp;&nbsp;&nbsp;&nbsp;edit 0
 *    &nbsp;&nbsp;&nbsp;&nbsp;set name <span style='color: #FFB86C;'>"LAN-WAN"</span>
 *    &nbsp;&nbsp;&nbsp;&nbsp;set srcaddr <span style='color: #FFB86C;'>"a"</span> <span style='color: #FFB86C;'>"b"</span>
 *    next
 *    end`)
 *    →
 *    config firewall policy
 *        edit 0
 *        set name "LAN-WAN"
 *        set srcaddr "a" "b"
 *    next
 *    end
 *
 * 2) Com <br>, &quot; e quebra inicial (addrgrp):
 *    scriptToText('\nconfig firewall addrgrp<br>&nbsp;&nbsp;edit &quot;g&quot;<br>next<br>end')
 *    → 'config firewall addrgrp\n  edit "g"\nnext\nend'
 *
 * 3) Texto puro: volta igual.
 *    scriptToText('config firewall address\n    edit "x"\nnext\nend')
 *    → 'config firewall address\n    edit "x"\nnext\nend'
 */
