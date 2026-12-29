import { Boxes } from 'lucide-react';
import { avisarObjetoEnviado } from '@/features/objetos/aviso-de-envio';
import { ObjetoForm } from '@/features/objetos/objeto-form';
import {
  aplicarIa,
  formularioPreenchido,
  INITIAL,
  MAX_NOME_OBJETO,
  mudancaVale,
  nomeSugerido,
  tipoDe,
} from '@/features/objetos/objeto-estado';
import { useObjetoForm } from '@/features/objetos/use-objeto-form';
import { useI18n } from '@/i18n';
import { idDoCampoNat } from '@/lib/nat';
import { resumoDasLinhas } from '@/lib/servico';

/** Tipo de pedido `objeto`: o formulário de /objetos (os 8 tipos). O que cada chave é: ./index.js. */
const IDS = {
  tipo: 'obj-nome',
  nomeObj: 'obj-nome',
  ip: 'obj-ip',
  fqdn: 'obj-fqdn',
  macs: 'obj-macs',
  membros: 'obj-membros',
  desc: 'obj-desc',
  icmpTipo: 'obj-icmp-tipo',
  protocoloNumero: 'obj-protocolo-numero',
  'vip.portForward': 'obj-nat-portforward',
};
const SEM_VALOR = new Set(['tipoServico', 'vip.portForward']);
const FAIXA = /^(\d+(?:\.\d+){3})\s*-\s*(\d+(?:\.\d+){3})$/;
const digitado = (campo, termo, valor) => ({ campo, termo, situacao: 'valor', valor });

/** O estado do formulário sem o que é da página: o que o painel Novo objeto recebe em `valores`. */
function valoresDoPainel(form) {
  const { tipo, localidade, nomeObj, nomeEditado, tipoDecidido, ia, ...valores } = form;
  return valores;
}

export const objeto = {
  id: 'objeto',
  icone: Boxes,
  useFormulario: ({ onCriado, onObjetoDoTermo: _semPainel, ...opcoes }) => {
    const { t } = useI18n();
    return useObjetoForm({
      ...opcoes,
      onEnviado: (enviado) => {
        avisarObjetoEnviado(t, enviado);
        onCriado(enviado.resposta);
      },
    });
  },
  Formulario: ({ formulario, ...props }) => <ObjetoForm objeto={formulario} {...props} />,
  preenchido: formularioPreenchido,
  mudancaVale,
  faltas: ({ problems, ehGrupo }) => {
    const faltas = problems.map(([id, texto]) => ({ id, texto }));
    // O nome é sugerido a partir dos dados, menos nos grupos: ele fica por último.
    const depois = (falta) => !ehGrupo && falta.id === objeto.nome.id;
    return [...faltas.filter((falta) => !depois(falta)), ...faltas.filter(depois)];
  },
  bloqueado: (f) => f.natBloqueado,
  interfaces: [],
  comAlias: [],
  chips: [],
  idDoCampo: (campo) => {
    if (campo === 'linhasServico') return 'obj-linha-1-portas';
    return IDS[campo] ?? (campo.includes('.') ? idDoCampoNat(campo.split('.')[1]) : IDS.nomeObj);
  },
  apelido: (campo, form) => {
    if (campo === 'membros') return tipoDe(form.tipo).membros === 'servico' ? 'servico' : 'endereco';
    return { 'vip.mappedip': 'endereco', 'vip.extintf': 'interface' }[campo];
  },
  valor: (t, campo, valor) => {
    if (SEM_VALOR.has(campo)) return null;
    if (campo === 'tipo') return t(`formularios.objeto.titulos.${valor}`);
    if (campo === 'ip') return typeof valor === 'string' ? valor : `${valor.ip}${valor.masc}`;
    if (campo === 'linhasServico') return typeof valor === 'string' ? valor : resumoDasLinhas(valor);
    return [valor].flat().join(', ');
  },
  nome: {
    id: 'obj-nome',
    max: MAX_NOME_OBJETO,
    sugerir: ({ form }) => nomeSugerido(form),
    atual: (form) => form.nomeObj,
    situacao: (f) => f.nome,
  },
  decide: 'tipo',
  motivo: ({ campo, motivo }) => (motivo === 'ip' && campo !== 'ip' ? 'ipUnico' : motivo),
  comNoCampo: [],
  blocoDaMudanca: (t, m) => {
    if (m.campo === 'tipo' && m.situacao === 'escolher') return { texto: t('ia.tipos.objeto.qualTipo') };
    if (m.campo === 'ip' && m.situacao === 'nao_suportado') return { texto: t('ia.tipos.objeto.faixa') };
    if (['linhasServico', 'vip.protocolo'].includes(m.campo) && m.situacao === 'escolher') {
      return { texto: t('ia.tipos.objeto.semProtocolo', { termo: m.termo }), semNenhuma: true };
    }
    // Aqui não há painel Novo objeto: o membro que falta é outro pedido.
    if (m.situacao === 'nao_encontrado' && m.campo === 'membros') {
      return { texto: t('ia.tipos.objeto.naoEncontrado', { termo: m.termo }), novoObjeto: null };
    }
    return null;
  },
  // "IP Pool" oferecido no lugar de uma faixa: é uma troca de tipo, com a faixa já preenchida.
  rotuloDaOpcao: (t, { campo, situacao }, opcao) =>
    campo === 'tipo' || (campo === 'ip' && situacao === 'nao_suportado')
      ? t(`formularios.objeto.titulos.${opcao.valor}`)
      : opcao.nome,
  mudancasDaOpcao: ({ campo, termo }, opcao) => {
    if (campo !== 'ip' || typeof opcao.valor !== 'string') return null;
    const [, inicio, fim] = FAIXA.exec(termo.trim()) ?? [];
    return [
      digitado('tipo', termo, opcao.valor),
      ...(inicio ? [digitado('ippool.inicio', termo, inicio), digitado('ippool.fim', termo, fim)] : []),
    ];
  },
  aviso: (t, { motivo }) =>
    t(motivo === 'central_nat' ? 'formularios.regra.nat.central' : 'formularios.regra.nat.reimportar'),
  aoFicarPronta: (t, { form }) => (form.tipo === 'vip' ? t('ia.tipos.objeto.vipPronto') : null),
  paraPainel: (mudancas) => {
    const form = aplicarIa(INITIAL, { mudancas });
    return { tipo: form.tipo, nome: form.nomeObj || nomeSugerido(form), valores: valoresDoPainel(form) };
  },
};
