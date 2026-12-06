/**
 * Perfis de segurança da regra no front (T1). Espelha `server/regra-inventario.js` e o schema de `createRegra` (o
 * servidor confere de novo; aqui é para a lista de cada campo, as faltas e o payload).
 */

/** Campos dos perfis individuais, na ordem da tela e do script: chave no payload → categoria do inventário. */
export const CAMPOS_PERFIL = Object.freeze([
  { chave: 'ssl', categoria: 'perfil_ssl' },
  { chave: 'av', categoria: 'perfil_av', featureSet: true },
  { chave: 'web', categoria: 'perfil_web', featureSet: true },
  { chave: 'dns', categoria: 'perfil_dns' },
  { chave: 'app', categoria: 'perfil_app' },
  { chave: 'ips', categoria: 'perfil_ips' },
]);

export const CATEGORIA_GRUPO_PERFIS = 'grupo_perfis';

/** Id do campo de cada perfil no formulário de regra (o "Falta:" do envio foca nele). */
export const idDoPerfil = (chave) => `regra-perfil-${chave}`;

/** Perfis além do SSL: a especificação pede ao menos um (só SSL = 400 no servidor). */
export const PERFIS_ALEM_DO_SSL = Object.freeze(['av', 'web', 'dns', 'app', 'ips']);

/** Perfil SSL/SSH sugerido (o padrão do FortiGate), se existir no inventário. */
export const SSL_SUGERIDO = 'certificate-inspection';

export const INSPECOES = Object.freeze(['flow', 'proxy']);

/** Estado inicial da seção (desligada). */
export const PERFIS_INICIAL = Object.freeze({
  ativo: false,
  tipo: 'individual',
  inspecao: 'flow',
  ssl: '',
  av: '',
  web: '',
  dns: '',
  app: '',
  ips: '',
  grupo: '',
});

const ehProxy = (o) => o.info === 'proxy';

/**
 * Perfis de uma categoria disponíveis no modo de inspeção (T1, 4.4): AV e Web Filter `proxy` (`set feature-set proxy`)
 * só aparecem com a inspeção proxy; os `flow` (ou sem a linha) valem nos dois modos. As outras categorias não dependem
 * do modo. Devolve os objetos do inventário, na ordem dele.
 */
export function perfisDisponiveis(objetos, categoria, inspecao = 'flow') {
  const campo = CAMPOS_PERFIL.find((c) => c.categoria === categoria);
  return (objetos ?? []).filter(
    (o) => o.categoria === categoria && !(campo?.featureSet && inspecao !== 'proxy' && ehProxy(o))
  );
}

/** `certificate-inspection` se existir entre os perfis SSL/SSH da localidade; senão ''. */
export function sslSugerido(objetos) {
  return perfisDisponiveis(objetos, 'perfil_ssl').some((o) => o.nome === SSL_SUGERIDO) ? SSL_SUGERIDO : '';
}

/**
 * Troca o modo de inspeção. Indo para `flow`, um AV/Web Filter `proxy` escolhido sai (`limpos` = as chaves que saíram,
 * para o aviso na tela).
 */
export function trocarInspecao(perfis, inspecao, objetos) {
  const limpos =
    inspecao === 'proxy'
      ? []
      : CAMPOS_PERFIL.filter(
          ({ chave, categoria, featureSet }) =>
            featureSet &&
            perfis[chave] &&
            (objetos ?? []).some((o) => o.categoria === categoria && o.nome === perfis[chave] && ehProxy(o))
        ).map(({ chave }) => chave);
  return { perfis: { ...perfis, inspecao, ...Object.fromEntries(limpos.map((c) => [c, ''])) }, limpos };
}

/**
 * Situação da seção para a localidade: `ok`, `policy_based` (fora do escopo da T1) ou `reimportar` (importada antes da
 * T1: sem `ngfwModo` ou sem nenhum perfil). `null` sem localidade ou enquanto o inventário carrega.
 */
export function situacaoDosPerfis(inventarioStatus) {
  if (!inventarioStatus) return null;
  if (inventarioStatus.ngfwModo === 'policy-based') return 'policy_based';
  if (inventarioStatus.ngfwModo !== 'profile-based' || !inventarioStatus.temPerfis) return 'reimportar';
  return 'ok';
}

/** O que falta para enviar os perfis: chaves `ssl`, `alemDoSsl`, `grupo` (vazio = completo). */
export function faltasDosPerfis(perfis) {
  if (!perfis.ativo) return [];
  if (perfis.tipo === 'grupo') return perfis.grupo ? [] : ['grupo'];
  const faltas = [];
  if (!perfis.ssl) faltas.push('ssl');
  if (!PERFIS_ALEM_DO_SSL.some((c) => perfis[c])) faltas.push('alemDoSsl');
  return faltas;
}

/** `perfis` do payload de `createRegra`: null com a seção desligada (ou com Negar); só as chaves escolhidas. */
export function perfisDoPayload(perfis, action) {
  if (!perfis.ativo || action !== 'accept') return null;
  if (perfis.tipo === 'grupo') return { tipo: 'grupo', grupo: perfis.grupo };
  return {
    tipo: 'individual',
    inspecao: perfis.inspecao,
    ...Object.fromEntries(
      CAMPOS_PERFIL.filter(({ chave }) => perfis[chave]).map(({ chave }) => [chave, perfis[chave]])
    ),
  };
}
