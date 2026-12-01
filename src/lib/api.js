/**
 * POST JSON. Devolve o corpo da resposta; se não for 2xx, lança Error com a `message` da API
 * (ou `fallback`) e o `status` HTTP.
 */
export async function postJson(url, body, fallback = 'Houve um erro.') {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.message || fallback);
    error.status = response.status;
    throw error;
  }
  return data;
}
