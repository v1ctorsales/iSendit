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
 * Resolvedor de nomes de um inventário (campos restritos, T0): o nome exato ou, se não houver, o ÚNICO nome igual sem
 * diferenciar maiúsculas (digitar "https" vira o "HTTPS" do inventário; "dns" com "DNS" e "Dns" no inventário não vira
 * nenhum). Devolve o nome do inventário ou undefined.
 */
export function resolvedorDeNomes(nomes) {
  const exatos = new Set(nomes);
  const porMinusculas = new Map();
  for (const nome of exatos) {
    const k = nome.toLowerCase();
    porMinusculas.set(k, porMinusculas.has(k) ? null : nome);
  }
  return (token) => (exatos.has(token) ? token : (porMinusculas.get(token.toLowerCase()) ?? undefined));
}

/**
 * Junta os chips atuais com os tokens de `text`, sem duplicar.
 * - transform: aplicado a cada token novo (ex.: maiúsculas nas portas).
 * - allowed: quando definido (Set de nomes), só aceita tokens que existam nele.
 * - resolve(token): quando definido, troca o token pelo nome que ele devolve (undefined = não existe). Vale sobre `allowed`.
 * Retorna { value, rejected } (rejected = tokens ignorados por não existirem).
 */
export function mergeTokens(value, text, { transform = identity, allowed, resolve } = {}) {
  const next = [...value];
  const seen = new Set(next);
  const rejected = [];
  for (const raw of splitTokens(text)) {
    let token = transform(raw);
    if (resolve) {
      const nome = resolve(token);
      if (!nome) {
        rejected.push(token);
        continue;
      }
      token = nome;
    } else if (allowed && !allowed.has(token)) {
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
