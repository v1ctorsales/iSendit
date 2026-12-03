/** Chama um handler da Vercel com req/res falsos e devolve { status, body, headers }. */
export async function chamar(
  handler,
  { body = {}, token, method = 'POST', contentType = 'application/json', headers: extras = {} } = {}
) {
  const headers = { ...extras };
  if (contentType) headers['content-type'] = contentType;
  if (token) headers.authorization = `Bearer ${token}`;

  const respostaHeaders = {};
  let texto = '';
  const res = {
    statusCode: 200,
    writableEnded: false,
    setHeader: (k, v) => {
      respostaHeaders[k.toLowerCase()] = v;
    },
    end(conteudo) {
      texto = conteudo ?? '';
      this.writableEnded = true;
    },
  };

  await handler({ method, headers, body }, res);
  return { status: res.statusCode, body: texto ? JSON.parse(texto) : null, headers: respostaHeaders };
}
