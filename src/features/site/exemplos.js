/*
 * Exemplos fictícios, no formato exato que o iSendIt gera hoje (docs/api.md → sendFormFW / sendFormData).
 * Só ilustração: nada aqui chama a API.
 */
export const EXEMPLO_REGRA = {
  localidade: 'Matriz SP',
  nome: 'FILIAL-RJ-PARA-ERP',
  origem: { interface: 'LAN', objetos: ['REDE_FILIAL_RJ'] },
  destino: { interface: 'WAN', objetos: ['SRV_ERP'] },
  portas: ['HTTPS'],
  acao: 'accept',
  nat: 'enable',
  descricao: 'Acesso da filial RJ ao ERP',
};

const q = (lista) => lista.map((v) => `"${v}"`).join(' ');

export const SCRIPT_REGRA = `config firewall policy
    edit 0
    set name "${EXEMPLO_REGRA.nome}"
    set srcintf "${EXEMPLO_REGRA.origem.interface}"
    set dstintf "${EXEMPLO_REGRA.destino.interface}"
    set action "${EXEMPLO_REGRA.acao}"
    set srcaddr ${q(EXEMPLO_REGRA.origem.objetos)}
    set dstaddr ${q(EXEMPLO_REGRA.destino.objetos)}
    set schedule "always"
    set service ${q(EXEMPLO_REGRA.portas)}
    set nat "${EXEMPLO_REGRA.nat}"
    set comment "${EXEMPLO_REGRA.descricao}"
next
end`;

export const EXEMPLO_OBJETO = { nome: 'SRV_ERP', ip: '10.20.0.15', prefixo: '/32', descricao: 'Servidor do ERP' };

export const SCRIPT_OBJETO = `config firewall address
    edit "${EXEMPLO_OBJETO.nome}"
    set subnet "${EXEMPLO_OBJETO.ip}${EXEMPLO_OBJETO.prefixo}"
    set comment "${EXEMPLO_OBJETO.descricao}"
next
end`;
