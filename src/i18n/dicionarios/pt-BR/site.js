// Site público: cabeçalho, rodapé, landing, como funciona, contato e 404.
export default {
  nav: {
    inicio: 'Início',
    comoFunciona: 'Como funciona',
    precos: 'Preços',
    contato: 'Contato',
  },
  cabecalho: {
    navPrincipal: 'Principal',
    navCelular: 'Principal (celular)',
    entrar: 'Entrar',
    irParaApp: 'Ir para o app',
    testarPro: 'Testar o Pro',
    abrirMenu: 'Abrir menu',
    menu: 'Menu',
    menuDescricao: 'Navegação do site do {nome}',
    pularConteudo: 'Pular para o conteúdo',
  },
  rodape: {
    navegacao: 'Rodapé',
    produto: 'Produto',
    contato: 'Contato',
    whatsapp: 'WhatsApp {telefone}',
  },

  passos: [
    {
      titulo: 'Importe o config',
      texto: 'A administradora importa o config exportado do FortiGate de cada localidade.',
    },
    {
      titulo: 'O cliente faz o pedido',
      texto: 'Regra ou objeto, escolhendo interfaces e objetos que existem no firewall.',
    },
    {
      titulo: 'O script é gerado',
      texto: 'O iSendIt monta o CLI do FortiOS e avisa a administradora por e-mail.',
    },
    {
      titulo: 'Aplique e atualize',
      texto: 'A administradora revisa, aplica no firewall e muda o status. O cliente acompanha.',
    },
  ],

  faqGeral: [
    {
      pergunta: 'O que conta como firewall?',
      resposta:
        'Cada localidade em que a administradora importa o config de um FortiGate conta como um firewall gerenciado. É por esse número que o plano é cobrado.',
    },
    {
      pergunta: 'Preciso instalar algo no FortiGate?',
      resposta:
        'Não. O iSendIt não se conecta ao firewall. Você exporta o config pelo console, importa o arquivo no iSendIt, e a administradora aplica os scripts gerados como já faz hoje.',
    },
    {
      pergunta: 'O cliente paga?',
      resposta: 'Não. Só a administradora assina. Clientes são ilimitados e não custam nada em nenhum plano.',
    },
    {
      pergunta: 'Funciona com outros fabricantes?',
      resposta: 'Hoje, só com FortiGate (FortiOS). Os scripts gerados são comandos de CLI do FortiOS.',
    },
    {
      pergunta: 'Como começo o teste de {dias} dias do Pro?',
      resposta:
        'Clique em "Testar o Pro", informe o nome da empresa, o seu nome e o e-mail de trabalho e confirme o e-mail: o teste do Pro por {dias} dias começa na hora, sem cartão.',
    },
  ],

  // Dados fictícios do exemplo (mockup do hero e /como-funciona). O script é montado em exemplos.js, no formato
  // gerado hoje; só os nomes, a localidade e os comentários mudam de um idioma para outro.
  exemplo: {
    regra: {
      localidade: 'Matriz SP',
      nome: 'FILIAL-RJ-PARA-ERP',
      objetoOrigem: 'REDE_FILIAL_RJ',
      objetoDestino: 'SRV_ERP',
      descricao: 'Acesso da filial RJ ao ERP',
    },
    objeto: { nome: 'SRV_ERP', descricao: 'Servidor do ERP' },
  },

  mockup: {
    rotulo: 'Exemplo: pedido de regra e o script gerado',
    pedidoDeRegra: 'Pedido de regra',
    aberto: 'Aberto',
    localidade: 'Localidade',
    interfaces: 'Interfaces',
    para: 'para',
    origem: 'Origem',
    destino: 'Destino',
    servico: 'Serviço',
    acao: 'Ação',
    permitirComNat: 'Permitir, com NAT',
    scriptFortios: 'Script FortiOS',
    scriptGerado: 'Script FortiOS gerado',
  },

  landing: {
    hero: {
      selo: 'Para quem administra FortiGate',
      titulo: 'Pedidos de regra de firewall que já chegam com o script pronto',
      texto:
        'Quem pede escolhe interfaces e objetos que existem no FortiGate. Quem administra recebe o script FortiOS padronizado, aplica e atualiza o status.',
      verComoFunciona: 'Ver como funciona',
      semCartao: 'Sem cartão. Clientes não pagam.',
    },
    problema: {
      eyebrow: 'O problema',
      titulo: 'Mudança de firewall não devia começar numa conversa de WhatsApp',
      descricao: 'Pedido solto vira retrabalho: falta informação, sobra digitação e nada fica registrado.',
      hoje: 'Hoje',
      comIsendit: 'Com o iSendIt',
      antes: [
        'O pedido chega pelo WhatsApp ou por e-mail, cada um de um jeito.',
        'Ida e volta para descobrir o nome da interface e do objeto.',
        'CLI digitada à mão, uma regra de cada vez.',
        'Ninguém sabe o que foi pedido, aplicado ou cancelado.',
      ],
      depois: [
        'O pedido chega pelo formulário, sempre com os mesmos campos.',
        'Interfaces e objetos escolhidos do config importado do firewall.',
        'Script FortiOS gerado no mesmo formato, pronto para revisar e colar.',
        'Cada pedido vira uma tarefa com status e histórico.',
      ],
    },
    comoFunciona: {
      eyebrow: 'Como funciona',
      titulo: 'Do config importado ao script aplicado, em 4 passos',
      verDetalhes: 'Ver cada passo em detalhe',
    },
    paraQuem: {
      eyebrow: 'Para quem',
      titulo: 'Feito para quem pede e para quem aplica',
      publicos: [
        {
          titulo: 'MSPs e integradores Fortinet',
          texto: 'Para quem administra o firewall de vários clientes.',
          ganhos: [
            'Pedidos dos clientes numa fila só, com quem pediu, quando e para qual localidade.',
            'Menos ida e volta: o cliente escolhe objetos que já existem no firewall.',
            'O mesmo formato de script, não importa quem do time vai aplicar.',
          ],
        },
        {
          titulo: 'TI interna com filiais',
          texto: 'Para o time de segurança que recebe pedidos de filiais e áreas.',
          ganhos: [
            'Filiais e áreas pedem pelo mesmo formulário, sem precisar saber CLI.',
            'Registro do que foi pedido e do status de cada mudança.',
            'Menos comando digitado à mão no dia a dia.',
          ],
        },
      ],
    },
    recursos: {
      eyebrow: 'Recursos',
      titulo: 'O que já funciona hoje',
      emDesenvolvimento: 'Em desenvolvimento',
    },
    filhas: {
      titulo: 'Clientes ilimitados, em todos os planos',
      texto:
        'Só a administradora paga. Convide quantos clientes, filiais ou áreas precisar: cada cliente tem o próprio acesso para pedir e acompanhar, sem custo.',
    },
    precos: {
      eyebrow: 'Preços',
      titulo: 'Cobrança por firewall gerenciado',
      descricao: 'Escolha pelo número de firewalls que você administra. Valores mensais; no anual, você paga 10 meses.',
      comparar: 'Comparar os planos e calcular o seu',
    },
    perguntas: {
      eyebrow: 'Perguntas frequentes',
      titulo: 'Antes de começar',
    },
    ctaFinal: {
      titulo: 'Organize os pedidos de firewall dos seus clientes',
      texto:
        'Teste o Pro por {dias} dias, sem cartão. {nome} gera o script; você continua no controle do que é aplicado.',
    },
  },
};
