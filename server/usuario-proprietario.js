import { criptoPadrao } from './cripto.js';

/**
 * Migração da 012 (npm run cripto -- migrar-usuarios): a linha de `usuarios` do PROPRIETÁRIO de uma empresa existente,
 * a partir da linha de `empresas` como está no banco. Mesmo id (`usuarios.id = empresas.uuid`: os links de reset e de
 * convite já enviados continuam valendo e o script é idempotente), mesmo e-mail (decifrado do AAD de empresas e cifrado
 * de novo com o de usuarios), mesmo `email_hash` (o HMAC do e-mail não depende da tabela), mesma senha (hash),
 * `convite_pendente`/`convite_enviado_em`, `idioma` e `email_mensagens`. `nome` null: a pessoa informa no 1º acesso.
 *
 * Devolve `{ linha }` ou `{ motivo }` ('sem_email' | 'sem_hash' | 'sem_senha') quando a empresa não pode ser migrada.
 * Pura (não lê nem grava o banco): o script e os testes usam a mesma.
 */
export function usuarioProprietarioDe(empresa, cripto = criptoPadrao) {
  const cifrado = empresa.email;
  if (cifrado === null || cifrado === undefined || cifrado === '') return { motivo: 'sem_email' };
  if (!empresa.email_hash) return { motivo: 'sem_hash' };
  if (!empresa.senha) return { motivo: 'sem_senha' };
  const email = cripto.decifrar(cifrado, { tabela: 'empresas', coluna: 'email', id: empresa.id });
  return {
    linha: {
      id: empresa.uuid,
      empresa_uuid: empresa.uuid,
      nome: null,
      email: cripto.cifrar(email, { tabela: 'usuarios', coluna: 'email' }),
      email_hash: empresa.email_hash,
      senha: empresa.senha,
      perfil: 'admin',
      dono: true,
      convite_pendente: empresa.convite_pendente === true,
      convite_enviado_em: empresa.convite_enviado_em ?? null,
      idioma: ['pt-BR', 'en'].includes(empresa.idioma) ? empresa.idioma : null,
      email_mensagens: empresa.email_mensagens !== false,
    },
  };
}
