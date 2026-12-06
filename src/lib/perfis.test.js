import { describe, expect, it } from 'vitest';
import {
  faltasDosPerfis,
  PERFIS_INICIAL,
  perfisDisponiveis,
  perfisDoPayload,
  situacaoDosPerfis,
  sslSugerido,
  trocarInspecao,
} from './perfis.js';

/** Inventário da localidade como `objetos.list` devolve (o do config-t1.txt, resumido). */
const OBJETOS = [
  { nome: 'all', info: 'set subnet 0.0.0.0 0.0.0.0', categoria: 'endereco' },
  { nome: 'deep-inspection', info: null, categoria: 'perfil_ssl' },
  { nome: 'certificate-inspection', info: null, categoria: 'perfil_ssl' },
  { nome: 'default', info: 'flow', categoria: 'perfil_av' },
  { nome: 'AV_PROXY', info: 'proxy', categoria: 'perfil_av' },
  { nome: 'default', info: 'flow', categoria: 'perfil_web' },
  { nome: 'WF_PROXY', info: 'proxy', categoria: 'perfil_web' },
  { nome: 'default', info: null, categoria: 'perfil_ips' },
  { nome: 'PG_PADRAO', info: null, categoria: 'grupo_perfis' },
];
const nomes = (lista) => lista.map((o) => o.nome);

describe('perfisDisponiveis', () => {
  it('só os perfis da categoria (o inventário já é o da localidade)', () => {
    expect(nomes(perfisDisponiveis(OBJETOS, 'perfil_ssl'))).toEqual(['deep-inspection', 'certificate-inspection']);
    expect(nomes(perfisDisponiveis(OBJETOS, 'grupo_perfis'))).toEqual(['PG_PADRAO']);
    expect(perfisDisponiveis(OBJETOS, 'perfil_dns')).toEqual([]);
    expect(perfisDisponiveis(undefined, 'perfil_av')).toEqual([]);
  });

  it('flow: AV e Web Filter proxy ficam de fora; proxy: todos', () => {
    expect(nomes(perfisDisponiveis(OBJETOS, 'perfil_av', 'flow'))).toEqual(['default']);
    expect(nomes(perfisDisponiveis(OBJETOS, 'perfil_web', 'flow'))).toEqual(['default']);
    expect(nomes(perfisDisponiveis(OBJETOS, 'perfil_av', 'proxy'))).toEqual(['default', 'AV_PROXY']);
    expect(nomes(perfisDisponiveis(OBJETOS, 'perfil_web', 'proxy'))).toEqual(['default', 'WF_PROXY']);
    // O modo não muda as outras categorias.
    expect(nomes(perfisDisponiveis(OBJETOS, 'perfil_ips', 'flow'))).toEqual(['default']);
  });
});

describe('sslSugerido', () => {
  it('certificate-inspection se existir na localidade; senão nada', () => {
    expect(sslSugerido(OBJETOS)).toBe('certificate-inspection');
    expect(sslSugerido(OBJETOS.filter((o) => o.nome !== 'certificate-inspection'))).toBe('');
    // Um address com o mesmo nome não conta.
    expect(sslSugerido([{ nome: 'certificate-inspection', categoria: 'endereco' }])).toBe('');
  });
});

describe('trocarInspecao', () => {
  const escolhidos = {
    ...PERFIS_INICIAL,
    ativo: true,
    inspecao: 'proxy',
    ssl: 'deep-inspection',
    av: 'AV_PROXY',
    web: 'default',
  };

  it('para flow limpa o AV/Web proxy escolhido e diz quais', () => {
    const r = trocarInspecao(escolhidos, 'flow', OBJETOS);
    expect(r.limpos).toEqual(['av']);
    expect(r.perfis).toMatchObject({ inspecao: 'flow', av: '', web: 'default', ssl: 'deep-inspection' });
  });

  it('para proxy não limpa nada', () => {
    const r = trocarInspecao({ ...escolhidos, inspecao: 'flow' }, 'proxy', OBJETOS);
    expect(r.limpos).toEqual([]);
    expect(r.perfis.av).toBe('AV_PROXY');
  });
});

describe('situacaoDosPerfis', () => {
  it('ok, policy_based ou reimportar', () => {
    expect(situacaoDosPerfis(undefined)).toBeNull();
    expect(situacaoDosPerfis({ ngfwModo: 'profile-based', temPerfis: true })).toBe('ok');
    expect(situacaoDosPerfis({ ngfwModo: 'policy-based', temPerfis: true })).toBe('policy_based');
    expect(situacaoDosPerfis({ ngfwModo: null, temPerfis: false })).toBe('reimportar');
    // Reimportada com um TXT sem os shows de perfis: nada para escolher.
    expect(situacaoDosPerfis({ ngfwModo: 'profile-based', temPerfis: false })).toBe('reimportar');
  });
});

describe('faltasDosPerfis e perfisDoPayload', () => {
  it('seção desligada: nada falta e o payload é null', () => {
    expect(faltasDosPerfis(PERFIS_INICIAL)).toEqual([]);
    expect(perfisDoPayload(PERFIS_INICIAL, 'accept')).toBeNull();
  });

  it('individual: SSL obrigatório e ao menos um perfil além dele', () => {
    const p = { ...PERFIS_INICIAL, ativo: true };
    expect(faltasDosPerfis(p)).toEqual(['ssl', 'alemDoSsl']);
    expect(faltasDosPerfis({ ...p, ssl: 'certificate-inspection' })).toEqual(['alemDoSsl']);
    expect(faltasDosPerfis({ ...p, ssl: 'certificate-inspection', ips: 'default' })).toEqual([]);
  });

  it('grupo: só o grupo', () => {
    const p = { ...PERFIS_INICIAL, ativo: true, tipo: 'grupo', ssl: 'x' };
    expect(faltasDosPerfis(p)).toEqual(['grupo']);
    expect(perfisDoPayload({ ...p, grupo: 'PG_PADRAO' }, 'accept')).toEqual({ tipo: 'grupo', grupo: 'PG_PADRAO' });
  });

  it('payload individual só com os escolhidos; Negar = null', () => {
    const p = { ...PERFIS_INICIAL, ativo: true, ssl: 'certificate-inspection', ips: 'default', grupo: 'PG_PADRAO' };
    expect(perfisDoPayload(p, 'accept')).toEqual({
      tipo: 'individual',
      inspecao: 'flow',
      ssl: 'certificate-inspection',
      ips: 'default',
    });
    expect(perfisDoPayload(p, 'deny')).toBeNull();
  });
});
