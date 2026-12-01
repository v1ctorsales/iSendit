// Textos de FortiGate compartilhados entre o app (importação) e o site público.

/** Comandos para gerar o arquivo no console do FortiGate (mesmo texto da tela antiga). */
export const SCRIPT_EXPORTACAO = `config system console
set output standard
end

show system zone
show system interface
show firewall address
show firewall addrgrp
show firewall service custom
show firewall service group

config system console
set output more
end`;
