// Página /como-funciona (vai no chunk da página: site.comoFunciona.*).
export default {
  seo: {
    titulo: 'Como funciona',
    descricao:
      'Veja como o iSendIt transforma um pedido de regra ou objeto em script FortiOS: importação do config, pedido com autocomplete, script gerado e status.',
  },
  eyebrow: 'Como funciona',
  titulo: 'Do config importado ao script aplicado',
  texto: 'O cliente pede. O iSendIt gera o script. A administradora revisa, aplica e atualiza o status.',
  passosTitulo: 'Os 4 passos',
  passo: 'Passo {n}',
  detalhes: [
    {
      quem: 'Administradora',
      paragrafos: [
        'No console do FortiGate, rode os comandos de exportação (abaixo), salve a saída num arquivo .txt e importe na localidade correspondente.',
        'Importar de novo substitui as interfaces e os objetos daquela localidade pelos do arquivo novo.',
      ],
    },
    {
      quem: 'Cliente',
      paragrafos: [
        'Para uma regra: localidade, interfaces de origem e destino, objetos, usuários e grupos, portas e serviços, ação (permitir ou negar), NAT, nome, descrição e uma observação para quem vai aplicar.',
        'Para um objeto: endereço IP ou subnet, FQDN, ou grupo com membros que já existem na localidade.',
        'Interfaces, objetos, serviços, usuários e grupos aparecem num autocomplete com o que foi importado; só entra o que existe no firewall. A interface any está sempre disponível.',
        'Numa regra que permite o tráfego, perfis de segurança opcionais: perfis individuais (inspeção SSL/SSH, antivírus, Web Filter, DNS Filter, Application Control e IPS) ou um Profile Group, também só os importados.',
      ],
    },
    {
      quem: 'iSendIt',
      paragrafos: [
        'O pedido vira uma tarefa aberta e um bloco de CLI do FortiOS, sempre no mesmo formato: serviços com o nome exato do firewall, NAT só quando a ação é permitir, a descrição como comentário da regra.',
        'A administradora recebe um e-mail com o script e os detalhes do pedido.',
      ],
    },
    {
      quem: 'Administradora',
      paragrafos: [
        'Revise o script, copie e aplique no firewall. O iSendIt não se conecta ao FortiGate: quem aplica é sempre o seu time.',
        'Depois, atualize o status da tarefa: aberto, em andamento, aguardando cliente, concluído ou cancelado. O cliente vê o status na lista de tarefas dele.',
      ],
    },
  ],
  papeisTitulo: 'Cada lado faz a sua parte',
  papeis: [
    {
      titulo: 'Para quem pede (cliente)',
      itens: [
        'Pede regras e objetos num formulário guiado.',
        'Escolhe interfaces e objetos reais, sem precisar saber os nomes de cor.',
        'Acompanha o status de cada pedido.',
        'Não paga nada e não precisa saber CLI.',
      ],
    },
    {
      titulo: 'Para quem administra (administradora)',
      itens: [
        'Importa o config de cada firewall (localidade).',
        'Recebe cada pedido por e-mail, com o script pronto.',
        'Copia, revisa e aplica no FortiGate.',
        'Atualiza o status e mantém o histórico das mudanças.',
      ],
    },
  ],
  importacao: {
    titulo: 'O que é importado do FortiGate',
    descricao:
      'A importação lê um arquivo de texto com a saída do console. Nada é instalado no firewall, e o arquivo não é guardado.',
    importado: 'Importado',
    naoImportado: 'Ainda não importado',
    itensImportados: [
      'Zonas e zonas SD-WAN (as interfaces que fazem parte de uma zona não viram interfaces separadas)',
      'Interfaces, com o alias',
      'Túneis e nomes das VPNs IPsec (phase1 e phase2)',
      'Objetos firewall address: subnet, intervalo de IP, FQDN e MAC',
      'Grupos de objetos (firewall addrgrp) e seus membros',
      'VIPs (firewall vip), grupos de VIP e IP pools',
      'Serviços (firewall service custom), inclusive os padrão, e grupos de serviço',
      'Usuários locais e grupos de usuário: só o nome, o tipo e os membros',
      'Os nomes das regras de firewall',
      'O modo NGFW (profile-based ou policy-based) e se o Central NAT está ligado',
      'Os nomes dos perfis de segurança: Profile Groups, SSL/SSH, antivírus, Web Filter, DNS Filter, Application Control e IPS',
    ],
    itensNaoImportados: [
      'Senhas e outras credenciais dos usuários (nunca são lidas nem guardadas)',
      'A chave pré-compartilhada das VPNs (se estiver no arquivo, é removida antes do envio)',
      'As regras completas (só os nomes)',
      'O conteúdo dos perfis de segurança (só os nomes)',
      'Objetos IPv6 (address6 e addrgrp6)',
      'VDOMs: importe um arquivo por localidade',
    ],
    comandosTitulo: 'Comandos de exportação',
    comandosTexto: 'Rode no CLI Console do FortiGate (ou por SSH) e salve toda a saída num arquivo .txt.',
    console: 'Console do FortiGate',
  },
  exemplo: {
    titulo: 'Exemplo: o pedido e o script',
    descricao: 'Dados fictícios. O formato do script é o mesmo que o iSendIt gera hoje.',
    pedidoRegra: 'Pedido de regra',
    pedidoObjeto: 'Pedido de objeto IP',
    scriptGerado: 'Script gerado',
    campos: {
      localidade: 'Localidade',
      interfaces: 'Interfaces',
      origem: 'Origem',
      destino: 'Destino',
      servico: 'Serviço',
      acao: 'Ação',
      descricao: 'Descrição',
      nome: 'Nome',
      ip: 'IP',
    },
    permitirComNat: 'Permitir, com NAT',
  },
  cta: {
    titulo: 'Quer ver com o seu config?',
    texto: 'Teste o Pro por {dias} dias, sem cartão.',
    verPrecos: 'Ver preços',
  },
};
