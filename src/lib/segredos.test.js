/* Os mesmos casos no navegador e no servidor: a chave da VPN não pode passar por nenhum dos dois. */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as servidor from '../../server/segredos.js';
import * as navegador from './segredos.js';

const NOMES = ['SRV-ERP', 'Rede_Matriz-2024', 'Filial@2024-Norte'];
/** `*` marca o que tem que sair. */
const COM_SEGREDO = [
  ['dois-pontos', 'psk: *Abc123!x*'],
  ['igual', 'PSK=*Abc123!x*'],
  ['é', 'a psk é *Abc123!x*'],
  ['is', 'the pre-shared key is *Abc123!x*'],
  ['espaço', 'psk *Abc123!x*'],
  ['quebra de linha', 'Pre-Shared Key\n*Abc123!x*\nIKE v2'],
  ['dois-pontos e quebra de linha', 'preshared key:\n  *Abc123!x*'],
  ['tabela', 'Pre-shared key | *Abc123!x* |'],
  ['preshared', 'preshared: *segredinho*'],
  ['com acento', 'chave pré-compartilhada: *Abc123!x*'],
  ['sem acento', 'chave pre compartilhada *Abc123!x*'],
  ['acento decomposto', 'chave pre\u0301-compartilhada e\u0301 *Abc123!x*'],
  ['chave da vpn', 'a chave da vpn é *trovao*'],
  ['chave da vpn sem sinal', 'chave da vpn *Abc123!x*'],
  ['shared secret', 'shared secret = *trovao*'],
  ['segredo', 'segredo: *trovao*'],
  ['CLI', 'set psksecret *Abc123!x*'],
  ['CLI cifrado', 'set psksecret ENC *kQ8xyzAA==* e libera'],
  ['aspas com espaços', 'psk *"minha chave longa"*'],
  ['aspas simples', "senha: *'duas palavras'*"],
  ['antes do rótulo', '*Abc123!x* é a psk da vpn'],
  ['antes, só letras', '*trovao* é a senha'],
  ['antes, em inglês', '*Abc123!x* is the pre-shared key, thanks'],
  ['antes, entre aspas', '*"minha chave longa"* é a nova senha'],
  ['sem rótulo', 'fecha com 203.0.113.9 usando *Tr0vao#Azul!9,* ok'],
  ['sem rótulo, gerada aqui', 'usa *k3JdP0aQzR7mXv2LbN8sTf5WcY1hGe6U* nos dois lados'],
  ['sem rótulo, com hífen', 'usa *Abc1-Def2-Ghi3* no túnel'],
  ['sinal dentro da chave', 'psk *Abc12=xyz* na vpn'],
  ['rótulo com número e sinal', 'psk da vpn matriz: *Abc123!x*'],
  ['senha comum', 'senha do servidor *Abc@123!* e pronto'],
].map(([nome, t]) => [nome, t.replaceAll('*', ''), t.normalize('NFC').replace(/\*[^*]+\*/g, '[SEGREDO]')]);

const SEM_SEGREDO = [
  'libera do 10.0.0.0/255.255.255.0 para 192.168.100.200-192.168.100.250',
  'o notebook 00:11:22:33:44:55 e o 0011.2233.4455',
  'abre https://app1.exemplo.com/login?x=1 e portal-2024.exemplo.com.br',
  'avisa ana.souza2024@exemplo.com',
  'fase 1 AES256-GCM/SHA384, AES-256/SHA-256, aes256-sha256-modp2048, DH-Group-14, 28800s/3600s',
  'portas 443/tcp,53/udp e tcp/8080-8090',
  'o Rede_Matriz-2024, o Filial@2024-Norte e o SRV-ERP/HTTPS:8443',
  'cria o objeto SRV-BI-PROD-02 e a vpn_filial_norte_01',
  'acesso com senha ao SRV-ERP na porta 8080/tcp',
  'qual é a senha?',
];

describe.each([
  ['navegador', navegador],
  ['servidor', servidor],
])('segredos: %s', (_lado, { tirarSegredos }) => {
  it.each(COM_SEGREDO)('%s', (_nome, entrada, esperado) => {
    expect(tirarSegredos(entrada, NOMES)).toEqual({ texto: esperado, tirou: true });
    // Limpar de novo não muda nada: é o que acontece no servidor.
    expect(tirarSegredos(esperado, NOMES)).toEqual({ texto: esperado, tirou: false });
  });

  it.each(SEM_SEGREDO)('fica como está: %s', (texto) => {
    expect(tirarSegredos(texto, NOMES)).toEqual({ texto, tirou: false });
  });

  it('dois segredos na mesma mensagem; vazio', () => {
    expect(tirarSegredos('senha: um, psk: dois').texto).toBe('senha: [SEGREDO] psk: [SEGREDO]');
    expect(tirarSegredos(undefined)).toEqual({ texto: '', tirou: false });
  });

  it('texto hostil não trava', () => {
    const inicio = Date.now();
    const pedacos = ['a-', '1.', 'senha ', ':', 'a.', 'é a psk ', '"', 'a1-', 'psk é ', 'aes', "' "];
    for (const p of pedacos) tirarSegredos(p.repeat(Math.ceil(1000 / p.length)));
    expect(Date.now() - inicio).toBeLessThan(1500);
  });
});

it('os dois arquivos são iguais, fora o cabeçalho', () => {
  const codigo = (arquivo) =>
    fs
      .readFileSync(new URL(arquivo, import.meta.url), 'utf8')
      .split('*/\n')
      .slice(1)
      .join('*/\n');
  expect(codigo('./segredos.js')).toBe(codigo('../../server/segredos.js'));
});
