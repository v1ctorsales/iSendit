// /como-funciona page: site.comoFunciona.*
export default {
  seo: {
    titulo: 'How it works',
    descricao:
      'See how iSendIt turns a rule or object request into a FortiOS script: config import, a request with autocomplete, the generated script and status tracking.',
  },
  eyebrow: 'How it works',
  titulo: 'From imported config to applied script',
  texto:
    'The requester asks. iSendIt generates the script. The firewall team reviews it, applies it and updates the status.',
  passosTitulo: 'The 4 steps',
  passo: 'Step {n}',
  detalhes: [
    {
      quem: 'Provider (firewall team)',
      paragrafos: [
        'In the FortiGate console, run the export commands (below), save the output to a .txt file and import it into the matching location.',
        "Importing again replaces that location's interfaces and objects with the ones in the new file.",
      ],
    },
    {
      quem: 'Client (requester)',
      paragrafos: [
        'For a rule: location, source and destination interfaces, objects, users and groups, ports and services, action (allow or deny), NAT, name, description and a note for whoever applies it.',
        'For an object: an IP address or subnet, an FQDN, or a group whose members already exist at that location.',
        'Interfaces, objects, services, users and groups show up in an autocomplete built from the imported config; only what exists on the firewall can be chosen. The any interface is always available.',
        'On a rule that allows traffic, optional security profiles: individual profiles (SSL/SSH inspection, antivirus, Web Filter, DNS Filter, Application Control and IPS) or a profile group, also only the imported ones.',
      ],
    },
    {
      quem: 'iSendIt',
      paragrafos: [
        'The request becomes an open task and a FortiOS CLI block, always in the same format: services with the exact firewall name, NAT only when the action is allow, and the description as the policy comment.',
        'The provider gets an email with the script and the request details.',
      ],
    },
    {
      quem: 'Provider (firewall team)',
      paragrafos: [
        'Review the script, copy it and apply it on the firewall. iSendIt never connects to the FortiGate: your team always applies the change.',
        'Then update the task status: open, in progress, waiting on client, done or canceled. The client sees the status in its own task list.',
      ],
    },
  ],
  papeisTitulo: 'Each side does its part',
  papeis: [
    {
      titulo: 'For the requester (client)',
      itens: [
        'Requests rules and objects through a guided form.',
        'Picks real interfaces and objects, no need to memorize names.',
        'Tracks the status of every request.',
        'Pays nothing and needs no CLI knowledge.',
      ],
    },
    {
      titulo: 'For the firewall team (provider)',
      itens: [
        'Imports the config of each firewall (location).',
        'Gets every request by email, with the script ready.',
        'Copies, reviews and applies it on the FortiGate.',
        'Updates the status and keeps a history of changes.',
      ],
    },
  ],
  importacao: {
    titulo: 'What gets imported from the FortiGate',
    descricao:
      'The import reads a text file with the console output. Nothing is installed on the firewall, and the file is not stored.',
    importado: 'Imported',
    naoImportado: 'Not imported yet',
    itensImportados: [
      "Zones and SD-WAN zones (interfaces that belong to a zone don't become separate interfaces)",
      'Interfaces, with their alias',
      'IPsec VPN tunnels and names (phase1 and phase2)',
      'Firewall address objects: subnet, IP range, FQDN and MAC',
      'Address groups (firewall addrgrp) and their members',
      'VIPs (firewall vip), VIP groups and IP pools',
      'Services (firewall service custom), the default ones included, and service groups',
      'Local users and user groups: only the name, the type and the members',
      'The firewall policy names',
      'The NGFW mode (profile-based or policy-based) and whether Central NAT is on',
      'The security profile names: profile groups, SSL/SSH, antivirus, Web Filter, DNS Filter, Application Control and IPS',
    ],
    itensNaoImportados: [
      "Users' passwords and other credentials (never read or stored)",
      'The pre-shared key of the VPNs (if it is in the file, it is removed before upload)',
      'Full policies (only the names)',
      'The contents of the security profiles (only the names)',
      'IPv6 objects (address6 and addrgrp6)',
      'VDOMs: import one file per location',
    ],
    comandosTitulo: 'Export commands',
    comandosTexto: 'Run them in the FortiGate CLI Console (or over SSH) and save the full output to a .txt file.',
    console: 'FortiGate console',
  },
  exemplo: {
    titulo: 'Example: the request and the script',
    descricao: 'Sample data. The script format is the same one iSendIt generates today.',
    pedidoRegra: 'Rule request',
    pedidoObjeto: 'IP object request',
    scriptGerado: 'Generated script',
    campos: {
      localidade: 'Location',
      interfaces: 'Interfaces',
      origem: 'Source',
      destino: 'Destination',
      servico: 'Service',
      acao: 'Action',
      descricao: 'Description',
      nome: 'Name',
      ip: 'IP',
    },
    permitirComNat: 'Allow, with NAT',
  },
  cta: {
    titulo: 'Want to see it with your own config?',
    texto: 'Try Pro free for {dias} days, no credit card.',
    verPrecos: 'See pricing',
  },
};
