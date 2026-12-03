/** Junta `parte` em `alvo` (objetos aninhados), mutando e devolvendo `alvo`. Listas e textos são trocados inteiros. */
export function mesclar(alvo, parte) {
  for (const [chave, valor] of Object.entries(parte)) {
    const atual = alvo[chave];
    const ambosObjetos =
      valor &&
      typeof valor === 'object' &&
      !Array.isArray(valor) &&
      atual &&
      typeof atual === 'object' &&
      !Array.isArray(atual);
    alvo[chave] = ambosObjetos
      ? mesclar(atual, valor)
      : valor && typeof valor === 'object' && !Array.isArray(valor)
        ? mesclar({}, valor)
        : valor;
  }
  return alvo;
}
