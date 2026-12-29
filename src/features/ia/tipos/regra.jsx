import { Flame } from 'lucide-react';
import { RegraForm } from '@/features/regras/regra-form';
import {
  avisoDaInterface,
  CAMPOS,
  formularioPreenchido,
  MAX_NOME_POLICY,
  mudancaVale,
} from '@/features/regras/regra-estado';
import { useRegraForm } from '@/features/regras/use-regra-form';
import { splitAlias } from '@/lib/interfaces';
import { nomeSugerido } from '../nome-da-regra';
import { opcoesDeInterface } from './comum';

/** Tipo de pedido `regra`: o formulário de /firewall. O que cada chave é: ./index.js. */
const ID_DA_INTERFACE = { interfaceOrigem: 'regra-if-origem', interfaceDestino: 'regra-if-destino' };
const INTERFACES = Object.keys(ID_DA_INTERFACE);
const APELIDOS = {
  origem: 'endereco',
  destino: 'endereco',
  portas: 'servico',
  users: 'usuario',
  grupos: 'grupo_usuario',
  interfaceOrigem: 'interface',
  interfaceDestino: 'interface',
};

export const regra = {
  id: 'regra',
  icone: Flame,
  useFormulario: ({ onCriado, ...opcoes }) => useRegraForm({ ...opcoes, onEnviada: onCriado }),
  Formulario: ({ formulario, ...props }) => <RegraForm regra={formulario} {...props} />,
  preenchido: formularioPreenchido,
  mudancaVale,
  faltas: (f, t) =>
    f.missing.map(([id, chave]) => {
      const campo = INTERFACES.find((c) => ID_DA_INTERFACE[c] === id);
      return { id, texto: t(chave), ...(campo && { campo, opcoes: opcoesDeInterface(f.interfaces.data) }) };
    }),
  bloqueado: (f) => f.desatualizado,
  interfaces: INTERFACES,
  comAlias: INTERFACES,
  comNoCampo: Object.keys(APELIDOS),
  chips: CAMPOS,
  idDoCampo: (campo) => ID_DA_INTERFACE[campo] ?? CAMPOS.find((c) => c.chave === campo)?.id ?? 'regra-nome',
  apelido: (campo) => APELIDOS[campo],
  valor: (t, campo, valor) => {
    if (campo === 'action') return t(`formularios.regra.${valor === 'deny' ? 'negar' : 'permitir'}`);
    if (campo === 'logTodo') return t(valor ? 'ia.log.tudo' : 'ia.log.eventos');
    return INTERFACES.includes(campo) ? splitAlias(valor).nome : valor;
  },
  nome: {
    id: 'regra-nome',
    max: MAX_NOME_POLICY,
    sugerir: ({ form, lists }) =>
      nomeSugerido({ action: form.action, destino: lists.destino[0], servico: lists.portas[0] }),
    atual: (form) => form.nomeRegra,
    situacao: (f) => f.nome,
  },
  avisoDoCampo: (t, form, campo) =>
    INTERFACES.includes(campo) && avisoDaInterface(form, campo)
      ? t(`formularios.regra.conferirInterface.${campo}`)
      : null,
};
