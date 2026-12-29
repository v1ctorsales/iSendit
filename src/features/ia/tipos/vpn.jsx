import { LockKeyhole } from 'lucide-react';
import { useState } from 'react';
import { useVpnForm } from '@/features/vpn/use-vpn-form';
import { CAMPOS, criptoFoiDita, formularioPreenchido, idDe, mudancaVale } from '@/features/vpn/vpn-estado';
import { VpnForm } from '@/features/vpn/vpn-form';
import { splitAlias } from '@/lib/interfaces';
import { CAMPOS_DE_CRIPTO, resumoDaCripto, rotuloDaProposta } from '@/lib/vpn';
import { opcoesDeInterface } from './comum';

/** Tipo de pedido `vpn`: o formulário de /vpn. O que cada chave é: ./index.js. ⚠ Não existe campo para a chave. */
const APELIDOS = {
  redesLocais: 'endereco',
  redesRemotas: 'endereco',
  servicos: 'servico',
  wan: 'interface',
  interfaceLocal: 'interface',
};
const REDES = ['redesLocais', 'redesRemotas'];

/** `useVpnForm`, com a seção de criptografia aberta quando a conversa mexe nela. */
function useFormulario({ onCriado, ...opcoes }) {
  const vpn = useVpnForm({ ...opcoes, onEnviada: onCriado });
  const { seq, campos } = vpn.form.ia.recentes;
  const [visto, setVisto] = useState(0);
  if (seq !== visto) {
    setVisto(seq);
    if (campos.some((c) => CAMPOS_DE_CRIPTO.includes(c))) vpn.setCriptoAberta(true);
  }
  return vpn;
}

function valor(t, campo, v) {
  if (campo === 'interfaceLocal') return splitAlias(v).nome;
  if (campo.endsWith('Proposta')) return rotuloDaProposta(v);
  if (campo.endsWith('Keylife')) return `${v} s`;
  if (campo === 'ike') return `IKEv${v}`;
  if (campo === 'seletores') return t(`formularios.vpn.cripto.seletoresOpcoes.${v}`);
  if (typeof v === 'boolean') return t(v ? 'ia.sim' : 'ia.nao');
  return String(v);
}

export const vpn = {
  id: 'vpn',
  icone: LockKeyhole,
  useFormulario,
  Formulario: ({ formulario, ...props }) => <VpnForm vpn={formulario} {...props} />,
  preenchido: formularioPreenchido,
  mudancaVale,
  faltas: (f, t) =>
    f.problemas.map(({ campo }) => ({
      id: idDe(campo),
      texto: t(`formularios.vpn.faltam.${campo}`),
      ...(campo === 'wan' && {
        campo,
        opcoes: f.wansOpcoes.map((w) => ({ valor: w.value, nome: w.label, info: w.description })),
      }),
      ...(campo === 'interfaceLocal' && { campo, opcoes: opcoesDeInterface(f.interfacesLocais) }),
    })),
  bloqueado: (f) => f.desatualizado || f.semWan,
  interfaces: ['wan', 'interfaceLocal'],
  comAlias: ['interfaceLocal'],
  chips: CAMPOS,
  idDoCampo: idDe,
  irPara: (f, id) => f.irPara(id.replace(idDe(''), '')),
  apelido: (campo) => APELIDOS[campo],
  valor,
  // Só cabem 15 caracteres, e o nome vai para o firewall: quem escolhe é a pessoa.
  nome: null,
  comNoCampo: ['fase1Proposta', 'fase1Dh', 'fase2Proposta', 'fase2Dh', ...REDES],
  blocoDaMudanca: (t, { campo, situacao }, vars) => {
    if (situacao !== 'nao_suportado') return null;
    const caso = REDES.includes(campo) ? 'rede' : ['peer', 'interfaceLocal'].includes(campo) ? campo : 'cripto';
    return { texto: t(`ia.tipos.vpn.naoSuportado.${caso}`, vars) };
  },
  aviso: (t) => t('formularios.vpn.semWan'),
  aoAbrir: (t) => t('ia.tipos.vpn.chave'),
  aoFicarPronta: (t, { form }) =>
    criptoFoiDita(form) ? null : t('ia.tipos.vpn.padrao', { resumo: resumoDaCripto(form, t) }),
};
