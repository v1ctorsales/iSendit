// Textos reaproveitados entre as páginas do site (passos e FAQs).
import { FileUp, MailCheck, MousePointerClick, TerminalSquare } from 'lucide-react';
import { DIAS_TESTE_PRO } from '@/config/planos';

export const PASSOS = [
  {
    icon: FileUp,
    titulo: 'Importe o config',
    texto: 'A empresa Pai importa o config exportado do FortiGate de cada localidade.',
  },
  {
    icon: MousePointerClick,
    titulo: 'A filha faz o pedido',
    texto: 'Regra ou objeto, escolhendo interfaces e objetos que existem no firewall.',
  },
  {
    icon: TerminalSquare,
    titulo: 'O script é gerado',
    texto: 'O iSendIt monta o CLI do FortiOS e avisa a Pai por e-mail.',
  },
  {
    icon: MailCheck,
    titulo: 'Aplique e atualize',
    texto: 'A Pai revisa, aplica no firewall e muda o status. A filha acompanha.',
  },
];

export const FAQ_GERAL = [
  {
    pergunta: 'O que conta como firewall?',
    resposta:
      'Cada localidade em que a empresa Pai importa o config de um FortiGate conta como um firewall gerenciado. É por esse número que o plano é cobrado.',
  },
  {
    pergunta: 'Preciso instalar algo no FortiGate?',
    resposta:
      'Não. O iSendIt não se conecta ao firewall. Você exporta o config pelo console, importa o arquivo no iSendIt, e a empresa Pai aplica os scripts gerados como já faz hoje.',
  },
  {
    pergunta: 'A empresa filha paga?',
    resposta: 'Não. Só a empresa Pai assina. Empresas filhas são ilimitadas e não custam nada em nenhum plano.',
  },
  {
    pergunta: 'Funciona com outros fabricantes?',
    resposta: 'Hoje, só com FortiGate (FortiOS). Os scripts gerados são comandos de CLI do FortiOS.',
  },
  {
    pergunta: `Como começo o teste de ${DIAS_TESTE_PRO} dias do Pro?`,
    resposta: `Ainda não há cadastro automático. Fale com a gente pela página de contato (WhatsApp ou e-mail) e liberamos o teste do Pro por ${DIAS_TESTE_PRO} dias, sem cartão.`,
  },
];
