// Textos de FortiGate compartilhados entre o app (importação) e o site público.

/**
 * Comandos para gerar o arquivo no console do FortiGate (T0). O parser (server/fortios/parser.js) lê zonas, interfaces,
 * SD-WAN, address/addrgrp, serviços, usuários e grupos (sem senhas) e os nomes das regras (linhas do grep).
 */
export const SCRIPT_EXPORTACAO = `config system console
set output standard
end
show system zone
show system interface
show system sdwan
show firewall address
show firewall addrgrp
show firewall service custom
show firewall service group
show user local
show user group
show firewall policy | grep "set name"
config system console
set output more
end`;
