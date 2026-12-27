// Textos de FortiGate compartilhados entre o app (importação) e o site público.

/**
 * Comandos para gerar o arquivo no console do FortiGate (T1: o bloco do item 1.1 da especificação, mais vip, vipgrp e
 * ippool do NAT e os nomes das VPNs da T2: com o `grep edit`, a chave da VPN nem entra no arquivo). O parser
 * (server/fortios/parser.js) lê o ngfw-mode (system settings), zonas, interfaces, SD-WAN, address/addrgrp, serviços,
 * usuários e grupos (sem senhas), os nomes das regras (linhas do grep) e os nomes dos perfis de segurança.
 */
export const SCRIPT_EXPORTACAO = `config system console
    set output standard
end

show system settings
show system zone
show system interface
show system sdwan
show firewall address
show firewall addrgrp
show firewall vip
show firewall vipgrp
show firewall ippool
show firewall service custom
show firewall service group
show user local
show user group
show firewall policy | grep "set name"
show firewall profile-group
show firewall ssl-ssh-profile
show antivirus profile
show webfilter profile
show dnsfilter profile
show application list
show ips sensor
show vpn ipsec phase1-interface | grep edit
show vpn ipsec phase2-interface | grep edit

config system console
    set output more
end`;
