/**
 * Regras puras do ChipsInput, usadas pelo componente e pelo submit dos formulários
 * (o texto pendente no campo também vira chips na hora de enviar: corrige B15).
 */

const identity = (x) => x;

/** "a, b,,c " → ["a", "b", "c"] (vírgula, ponto e vírgula ou quebra de linha separam). */
export function splitTokens(text) {
  return String(text ?? '')
    .split(/[,;\n\r]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Junta os chips atuais com os tokens de `text`, sem duplicar.
 * - transform: aplicado a cada token novo (ex.: maiúsculas nas portas).
 * - allowed: quando definido (Set de nomes), só aceita tokens que existam nele.
 * Retorna { value, rejected } (rejected = tokens ignorados por não existirem em `allowed`).
 */
export function mergeTokens(value, text, { transform = identity, allowed } = {}) {
  const next = [...value];
  const seen = new Set(next);
  const rejected = [];
  for (const raw of splitTokens(text)) {
    const token = transform(raw);
    if (allowed && !allowed.has(token)) {
      rejected.push(token);
      continue;
    }
    if (!seen.has(token)) {
      seen.add(token);
      next.push(token);
    }
  }
  return { value: next, rejected };
}

/** Lista final para envio: chips + texto pendente (dividido por vírgula). */
export function finalTokens(value, pending, options) {
  return mergeTokens(value, pending, options).value;
}
