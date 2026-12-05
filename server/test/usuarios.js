import { assinarSessao } from '../auth.js';
import { cifrarLinha } from '../campos-cifrados.js';
import { criptoPadrao, ehCifrado, indiceEmail } from '../cripto.js';
import { usuarioProprietarioDe } from '../usuario-proprietario.js';

/*
 * Usuários nos testes (migration 012). As empresas semeadas ganham o usuário proprietário EXATAMENTE como o script
 * migrar-usuarios o criaria (server/usuario-proprietario.js: id = uuid da empresa, mesmo e-mail e senha). Empresas
 * semeadas como legado (e-mail em texto puro, sem hash) recebem o hash antes, como o backfill faria.
 */

/** Linhas de `usuarios` dos proprietários das empresas (as sem e-mail ou sem senha ficam sem usuário). */
export function proprietariosDe(empresas) {
  return empresas
    .map((e) => {
      if (e.email_hash || !e.email) return e;
      const claro = criptoPadrao.decifrar(e.email, { tabela: 'empresas', coluna: 'email', id: e.id });
      return { ...e, email_hash: indiceEmail(claro) };
    })
    .map((e) => usuarioProprietarioDe(e).linha)
    .filter(Boolean)
    .map((u) => ({ ...u, created_at: '2026-01-01T00:00:00Z', email_tarefas: true, sessao_versao: 1 }));
}

/** Um usuário qualquer (e-mail cifrado com o hash). `email` em texto puro; os outros campos como no banco. */
export function usuario({ id, empresa, email, senha, perfil = 'analista', nome = null, ...resto }) {
  return cifrarLinha('usuarios', {
    id,
    created_at: '2026-01-02T00:00:00Z',
    empresa_uuid: empresa,
    nome,
    email,
    senha,
    perfil,
    dono: false,
    convite_pendente: false,
    convite_enviado_em: null,
    convidado_por: null,
    idioma: null,
    email_mensagens: true,
    email_tarefas: true,
    sessao_versao: 1,
    ultimo_acesso_em: null,
    ...resto,
  });
}

/**
 * Token de sessão de um usuário da empresa. Sem `usuario`, o proprietário (id = uuid da empresa, admin, versão 1).
 */
export function tokenDe(empresa, usuario = {}) {
  return assinarSessao({ empresa, usuario: { id: empresa.uuid, perfil: 'admin', sessao_versao: 1, ...usuario } });
}

/** E-mail de um usuário do banco falso, decifrado. */
export const emailDe = (linha) =>
  ehCifrado(linha?.email) ? criptoPadrao.decifrar(linha.email, { tabela: 'usuarios', coluna: 'email' }) : linha?.email;
