import { describe, expect, it } from 'vitest';
import { desmascarar, mascarar, prepararNomes, semSegredos, soOMarcador, tiposDosMarcadores } from './mascarar.js';

const objeto = (nome, categoria, info = null) => ({ nome, categoria, info });
const inventario = {
  objetos: [
    objeto('SRV-ERP', 'endereco', 'set subnet 10.0.0.5 255.255.255.255'),
    objeto('SRV-ERP-02', 'endereco'),
    objeto('Produção', 'grupo_endereco'),
    objeto('VIP_SITE', 'vip', '{}'),
    objeto('maria.souza', 'usuario'),
    objeto('VENDAS', 'grupo_usuario'),
    objeto('VENDAS', 'endereco'),
    objeto('TCP-8443', 'servico', 'TCP 8443'),
    objeto('HTTPS', 'servico', 'TCP 443'),
    objeto('443', 'servico', 'TCP 443'),
    objeto('PC', 'endereco'),
    objeto('POOL-SAIDA', 'ippool', '{}'),
  ],
  interfaces: [
    { nome: 'port3', alias: 'Rede Interna', tipo: 'interface', membros: [], detalhes: null },
    { nome: 'LAN', alias: null, tipo: 'zona', membros: ['port7'], detalhes: null },
    { nome: 'SDWAN', alias: null, tipo: 'sdwan', membros: ['wan1'], detalhes: { wan1: { alias: 'VIVO', ip: null } } },
  ],
};
const nomes = prepararNomes({ inventario, empresas: ['Padaria Sol', 'MSP Alfa'] });
const esconder = (texto, mapa) => mascarar(texto, { nomes, mapa });
const texto = (t) => esconder(t).texto;

describe('mascarar', () => {
  it.each([
    ['e-mail', 'avisa joao.silva@exemplo.com.br, por favor', 'avisa EMAIL_1, por favor'],
    ['IPv4', 'libera 10.0.0.9.', 'libera IP_1.'],
    ['IPv4 com porta', '10.0.0.9:8443', 'IP_1:8443'],
    ['rede', 'da 10.0.0.0/24 para', 'da IP_1 para'],
    ['rede com máscara', 'da 10.0.0.0 255.255.255.0 para', 'da IP_1 para'],
    ['faixa', 'de 10.0.0.1-10.0.0.9 e 10.0.0.1-50', 'de IP_1 e IP_2'],
    ['rede incompleta', 'a rede 192.168.10 e a 10.1.1.x', 'a rede IP_1 e a IP_2'],
    ['IPv6', 'do 2001:db8::1/64 ao fe80::1', 'do IP_1 ao IP_2'],
    ['MAC', 'do AA-BB-CC-DD-EE-FF e 00:11:22:33:44:55 e 0011.2233.4455', 'do MAC_1 e MAC_2 e MAC_3'],
    ['domínio', 'o app.exemplo.com.br e *.exemplo.com', 'o DOMINIO_1 e *.DOMINIO_2'],
    ['URL', 'abre https://app.exemplo.com/x?y=1.', 'abre DOMINIO_1.'],
    ['URL com IP', 'http://10.0.0.9:8080/admin', 'IP_1'],
    ['empresa', 'aqui na padaria sol, com a MSP Alfa', 'aqui na EMPRESA_1, com a EMPRESA_2'],
  ])('%s', (_nome, entrada, esperado) => {
    expect(texto(entrada)).toBe(esperado);
  });

  it.each([
    ['maiúsculas, acentos e separadores', 'o srv erp e a PRODUCAO', 'o NOME_1 e a NOME_2'],
    ['VIP, usuário, serviço e pool', 'vip_site maria.souza tcp-8443 pool-saida', 'NOME_1 DOMINIO_1 NOME_2 NOME_3'],
    ['interface, alias e membros', 'port3 rede interna port7 wan1 vivo', 'NOME_1 NOME_2 NOME_3 NOME_4 NOME_5'],
    ['nome dentro de outro: o mais longo', 'SRV-ERP-02 e SRV-ERP', 'NOME_1 e NOME_2'],
    ['só palavra inteira', 'SRV-ERPX e XSRV-ERP', 'SRV-ERPX e XSRV-ERP'],
    ['menos de 3 caracteres', 'o PC', 'o PC'],
    ['genéricos e números ficam', 'da LAN, HTTPS na 443 pela internet', 'da LAN, HTTPS na 443 pela internet'],
  ])('nomes: %s', (_nome, entrada, esperado) => {
    expect(texto(entrada)).toBe(esperado);
  });

  it.each([
    ['senha: abc123, libera', 'senha: [SEGREDO] libera'],
    ['senha=abc123', 'senha=[SEGREDO]'],
    ['a senha é abc123', 'a senha é [SEGREDO]'],
    ['a senha do wifi é abc123', 'a senha do wifi é [SEGREDO]'],
    ['password abcdef', 'password [SEGREDO]'],
    ['a chave pré-compartilhada: "minha chave longa" ok', 'a chave pré-compartilhada: [SEGREDO] ok'],
    ['PSK Xk9$aa', 'PSK [SEGREDO]'],
    ['chave secret abc', 'chave secret [SEGREDO]'],
    ['token -> 10.0.0.1', 'token -> [SEGREDO]'],
    ['a senha do servidor Abc@123!', 'a senha do servidor [SEGREDO]'],
    ['client_secret=xyz', 'client_secret=[SEGREDO]'],
  ])('segredo: %s', (entrada, esperado) => {
    const r = esconder(entrada);
    expect(r.texto).toBe(esperado);
    expect(r.mapa).toEqual({});
    // Mascarar de novo o que já foi guardado não muda nada.
    expect(semSegredos(semSegredos(entrada, nomes), nomes)).toBe(esperado);
  });

  it('a palavra senha sem segredo não estraga o pedido', () => {
    expect(texto('acesso com senha ao SRV-ERP na porta 8080/tcp')).toBe('acesso com senha ao NOME_1 na porta 8080/tcp');
    expect(texto('sem senha, da LAN')).toBe('sem senha, da LAN');
  });

  it('o mesmo valor tem o mesmo marcador, na mensagem e na conversa; o mapa recebido não muda', () => {
    const um = esconder('do 10.0.0.9 ao SRV-ERP, e do 10.0.0.9');
    expect(um.texto).toBe('do IP_1 ao NOME_1, e do IP_1');
    const antes = structuredClone(um.mapa);
    const dois = esconder('o srv_erp e o 10.0.0.8', um.mapa);
    expect(dois.texto).toBe('o NOME_1 e o IP_2');
    expect(um.mapa).toEqual(antes);
  });

  it('tipos: todos os que servem, e só os dos marcadores usados', () => {
    const { mapa } = esconder('VENDAS maria.souza 10.0.0.9 SRV-ERP');
    expect(tiposDosMarcadores('NOME_1, DOMINIO_1 e NOME_9', mapa)).toEqual({
      NOME_1: 'grupo de usuários, endereço',
      DOMINIO_1: 'domínio, usuário',
    });
  });

  it('IP_1 digitado não se confunde com o do mapa', () => {
    const r = esconder('do 10.0.0.9 ao IP_1 e ip_2');
    expect(r.texto).toBe('do IP_1 ao NOME_1 e NOME_2');
    expect(desmascarar(r.texto, r.mapa)).toBe('do 10.0.0.9 ao IP_1 e ip_2');
  });

  it('ida e volta; marcador inventado e segredo somem', () => {
    const original = 'Da Rede Interna (10.0.0.0/24) ao SRV-ERP-02 e SRV-ERP-3, app.exemplo.com, a@b.com, MSP Alfa';
    const r = esconder(original);
    expect(r.texto).toBe('Da NOME_1 (IP_1) ao NOME_2 e NOME_3-3, DOMINIO_1, EMAIL_1, EMPRESA_1');
    expect(desmascarar(r.texto, r.mapa)).toBe(original);
    expect(desmascarar('NOME_77 e [SEGREDO] do ip_1', r.mapa)).toBe('e do 10.0.0.0/24');
    expect(desmascarar('constructor_1 NOME_1', {})).toBe('constructor_1');
  });

  it.each([
    ['notebook MAC_1', 'MAC_1'],
    ['o servidor (IP_1), do financeiro', 'IP_1'],
    ['site dominio_1.', 'DOMINIO_1'],
    ['IP_1', 'IP_1'],
    // Ficam como estão: dois marcadores, só nome, nenhum, colado, exclusão e marcador inventado.
    ['IP_1 e MAC_1', 'IP_1 e MAC_1'],
    ['NOME_1 IP_1', 'NOME_1 IP_1'],
    ['servidor NOME_1', 'servidor NOME_1'],
    ['notebook da Ana', 'notebook da Ana'],
    ['*.DOMINIO_1', '*.DOMINIO_1'],
    ['IP_1:8443', 'IP_1:8443'],
    ['todos menos IP_1', 'todos menos IP_1'],
    ['tudo que não é IP_1', 'tudo que não é IP_1'],
    ['notebook IP_9', 'notebook IP_9'],
  ])('soOMarcador: %s', (termo, esperado) => {
    const { mapa } = esconder('10.0.0.9 00:11:22:33:44:55 app.exemplo.com SRV-ERP');
    expect(soOMarcador(termo, mapa)).toBe(esperado);
  });

  it('texto hostil não trava', () => {
    const inicio = Date.now();
    for (const t of ['a-'.repeat(500), '1.'.repeat(500), 'senha '.repeat(160), ':'.repeat(1000), 'a.'.repeat(500)])
      esconder(t);
    expect(Date.now() - inicio).toBeLessThan(1500);
  });
});
