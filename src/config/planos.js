// Planos exibidos em /signup. Valores comerciais ficam aqui, fora dos componentes.

export const WHATSAPP_NUMERO = '553191173876';
export const WHATSAPP_MENSAGEM = 'Olá, gostaria de saber mais sobre os planos disponíveis';

export const whatsappUrl = (mensagem = WHATSAPP_MENSAGEM) =>
  `https://web.whatsapp.com/send?phone=${WHATSAPP_NUMERO}&text=${encodeURIComponent(mensagem)}`;

export const PLANOS = [
  {
    id: 'bronze',
    nome: 'Bronze',
    preco: 299,
    destaque: false,
    recursos: [
      '3 empresas remetentes',
      '30 dias de armazenamento',
      'Cumprimento de SLA em 24h',
      'Suporte em horário comercial',
    ],
  },
  {
    id: 'prata',
    nome: 'Prata',
    preco: 499,
    destaque: true,
    recursos: [
      '10 empresas remetentes',
      '30 dias de armazenamento',
      'Cumprimento de SLA em 12h',
      'Suporte em horário comercial',
    ],
  },
  {
    id: 'ouro',
    nome: 'Ouro',
    preco: 699,
    destaque: false,
    recursos: [
      '20 empresas remetentes',
      '60 dias de armazenamento',
      'Cumprimento de SLA em 12h',
      'Suporte em horário comercial',
    ],
  },
];
