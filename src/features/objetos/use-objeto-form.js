import { useEffect, useMemo, useReducer, useState } from 'react';
import { toast } from 'sonner';
import { mergeTokens, resolvedorDeNomes } from '@/components/forms/chips';
import { fieldIds, focusField } from '@/components/forms/field-utils';
import { useSemLocalidadesTexto } from '@/features/conta/queries';
import {
  useInterfacesCadastradas,
  useInventarioStatus,
  useLocalidades,
  useObjetos,
  usePrefetchLocalidade,
} from '@/features/rede/hooks';
import { useCriarObjeto } from '@/features/tarefas/mutations';
import { useVerificarNome } from '@/features/tarefas/queries';
import { useI18n } from '@/i18n';
import { MAX_COMENTARIO_OBJETO, problemaDoComentario } from '@/lib/comentario';
import { sugestoesDoCampo } from '@/lib/inventario';
import {
  descricaoDoPool,
  descricaoDoVip,
  idDoCampoNat,
  interfacesParaVip,
  poolDoPayload,
  problemasDoPool,
  problemasDoVip,
  situacaoDoNat,
  vipDoPayload,
} from '@/lib/nat';
import { isByte, isFaixaDePorta, isFqdn, normalizarMac, separarPortas } from '@/lib/net';
import { algoPreenchido } from '@/lib/preencher-ia';
import { idsDaLinha, MAX_FAIXAS_POR_PROTOCOLO, problemasDasLinhas, resumoDasLinhas } from '@/lib/servico';
import { estadoInicial, ipEMascara, macDoChip, MAX_MACS, reducer, tipoDe } from './objeto-estado';

/**
 * Formulário de objeto (os 8 tipos): o estado (`objeto-estado.js`), as conferências, a checagem do nome em tempo real e o
 * envio (`createObjeto`). A tela é o `ObjetoForm`, que recebe o que este hook devolve.
 *
 * - inicial: `{ tipo, localidade, nome, valores? }` (lido só na montagem; para recomeçar, troque a `key`).
 * - noPainel: painel Novo objeto: a localidade é a da tela que o abriu e o formulário não se limpa depois do envio.
 * - conversaIa: vai no pedido (selo "Criada com IA").
 * - onEnviado({ resposta, formType, nome, ip, masc, membros, macs, vip, ippool }): depois do envio com sucesso (o toast é de
 *   quem usa). Fora do painel, o formulário é limpo em seguida (mantém tipo e localidade).
 * - onSujoChange(sujo): avisa quando algo difere do estado inicial (o painel pede confirmação para descartar).
 * - onLocalidadePerdida(): no lugar de limpar a localidade quando ela deixa de ser desta empresa (404).
 */
export function useObjetoForm({
  inicial,
  noPainel = false,
  conversaIa = null,
  onEnviado,
  onSujoChange,
  onLocalidadePerdida,
} = {}) {
  const { t } = useI18n();
  const titulo = (tipo) => t(`formularios.objeto.titulos.${tipo}`);
  const [estadoDeInicio] = useState(() => estadoInicial(inicial));
  const [form, dispatch] = useReducer(reducer, estadoDeInicio);
  const sujo = useMemo(
    () => algoPreenchido(form, estadoDeInicio, ['nomeEditado', 'tipoDecidido']),
    [form, estadoDeInicio]
  );
  useEffect(() => {
    onSujoChange?.(sujo);
  }, [sujo, onSujoChange]);
  const { mutateAsync: criarObjeto, isPending: submitting } = useCriarObjeto();
  // Só os grupos usam a lista de objetos (membros); os outros tipos não buscam nada da localidade.
  const prefetchLocalidade = usePrefetchLocalidade({ interfaces: false });
  const [showErrors, setShowErrors] = useState(false);
  const [touched, setTouched] = useState({});
  // Página de Pedir com IA: o selo só vale se a conversa preencheu algo. No painel, quem decide é a tela que o abriu.
  const selo = noPainel || form.ia.recentes.seq > 0 ? conversaIa : null;
  const set = (field) => (value) => dispatch({ type: 'set', field, value });
  const touch = (field) => () => setTouched((t) => (t[field] ? t : { ...t, [field]: true }));

  const tipo = tipoDe(form.tipo);
  const ehGrupo = Boolean(tipo.membros);
  const localidades = useLocalidades();
  const semLocalidadesTexto = useSemLocalidadesTexto();
  // Volta ao focar a janela: um serviço pedido em outra aba aparece aqui para o grupo.
  const objetos = useObjetos(ehGrupo ? form.localidade : '', { refetchOnWindowFocus: 'always' });
  // Nome único no espaço do tipo (7b): trocar entre endereço e serviço refaz a checagem (outra chave).
  const nome = useVerificarNome({ localidade: form.localidade, espaco: tipo.espaco, nome: form.nomeObj });
  const nomeRepetido = nome.livre === false;

  // NAT (023): VIP e IP pool só com o Central NAT desligado (e lido). O VIP escolhe a interface da localidade.
  const ehNat = tipo.value === 'vip' || tipo.value === 'ippool';
  const inventario = useInventarioStatus(ehNat ? form.localidade : '', { refetchOnWindowFocus: 'always' });
  const situacaoNat = ehNat && form.localidade ? situacaoDoNat(inventario.data) : null;
  const natBloqueado = Boolean(situacaoNat) && situacaoNat !== 'ok';
  const interfaces = useInterfacesCadastradas(tipo.value === 'vip' ? form.localidade : '');
  const interfacesDoVip = useMemo(() => interfacesParaVip(interfaces.data), [interfaces.data]);

  // T0: membros de um grupo de endereços = endereços e grupos de endereço; de um grupo de serviços = serviços e grupos
  // de serviço. Digitar em outra caixa resolve para o nome exato do inventário (o mesmo do formulário de regra).
  const sugestoesMembros = useMemo(
    () => (tipo.membros ? sugestoesDoCampo(objetos.data, tipo.membros) : []),
    [objetos.data, tipo.membros]
  );
  const resolverMembro = useMemo(() => resolvedorDeNomes(sugestoesMembros.map((o) => o.nome)), [sugestoesMembros]);
  const membrosMerge = useMemo(
    () => mergeTokens(form.membros, form.membrosText, { resolve: resolverMembro }),
    [form.membros, form.membrosText, resolverMembro]
  );
  const membrosFinal = membrosMerge.value;
  const membrosRejeitados = ehGrupo && !objetos.loading ? membrosMerge.rejected : [];
  const macsFinal = useMemo(
    () => mergeTokens(form.macs, form.macsText, { transform: macDoChip }).value,
    [form.macs, form.macsText]
  );
  const macsInvalidos = macsFinal.filter((m) => !normalizarMac(m));
  const comPortas = form.tipoServico === 'portas';
  const linhasServico = form.linhasServico;

  const endereco = ipEMascara(form);

  // Erros por campo: { id: [texto do "Falta:", mensagem no campo, mostrar já?] }.
  const falta = (chave) => t(`formularios.objeto.faltam.${chave}`);
  const erro = (chave, vars) => t(`formularios.objeto.erros.${chave}`, vars);
  const problems = [];
  if (!form.localidade) problems.push(['obj-localidade', falta('localidade'), t('formularios.escolhaLocalidade')]);
  if (!form.nomeObj.trim()) problems.push(['obj-nome', falta('nome'), erro('nome')]);
  else if (nomeRepetido) problems.push(['obj-nome', falta('nomeRepetido'), t('formularios.objeto.nomeRepetido'), true]);
  if (form.tipo === 'ip') {
    if (!form.ip.trim()) problems.push(['obj-ip', falta('ip'), erro('ip')]);
    else if (!endereco) problems.push(['obj-ip', falta('ipValido'), erro('ipInvalido'), true]);
  }
  if (form.tipo === 'fqdn') {
    if (!form.fqdn.trim()) problems.push(['obj-fqdn', falta('fqdn'), erro('fqdn')]);
    else if (!isFqdn(form.fqdn)) problems.push(['obj-fqdn', falta('fqdnValido'), erro('fqdnInvalido'), true]);
  }
  if (form.tipo === 'mac') {
    if (!macsFinal.length) problems.push(['obj-macs', falta('macs'), erro('macs')]);
    else if (macsInvalidos.length) {
      problems.push([
        'obj-macs',
        falta('macsValidos'),
        erro('macsInvalidos', { itens: macsInvalidos.join(', ') }),
        true,
      ]);
    } else if (macsFinal.length > MAX_MACS) {
      problems.push(['obj-macs', falta('macsValidos'), erro('macsMax', { max: MAX_MACS }), true]);
    }
  }
  if (form.tipo === 'servico' && comPortas) {
    // Ajuste da T0: as regras das linhas (as do servidor): obrigatória, inválida, origem, repetida no protocolo e 16 por
    // protocolo. O erro fica no campo da linha.
    for (const p of problemasDasLinhas(linhasServico)) {
      const linha = linhasServico[p.linha];
      const id = idsDaLinha(linha.id)[p.campo];
      const invalidas = () => separarPortas(linha.portas).filter((x) => !isFaixaDePorta(x, { min: 1 }));
      if (p.motivo === 'obrigatorio') problems.push([id, falta('portas'), erro('portas')]);
      else if (p.motivo === 'invalida')
        problems.push([id, falta('portasValidas'), erro('portasInvalidas', { itens: invalidas().join(', ') }), true]);
      else if (p.motivo === 'origem') problems.push([id, falta('portaOrigem'), erro('portaOrigem'), true]);
      else if (p.motivo === 'repetida')
        problems.push([
          id,
          falta('portaRepetida'),
          erro('portaRepetida', { valor: p.valor, protocolo: p.protocolo }),
          true,
        ]);
      else
        problems.push([
          id,
          falta('portasValidas'),
          erro('portasMax', { max: MAX_FAIXAS_POR_PROTOCOLO, protocolo: p.protocolo }),
          true,
        ]);
    }
  }
  if (form.tipo === 'servico' && form.tipoServico === 'ICMP' && form.icmpTipo.trim() && !isByte(form.icmpTipo)) {
    problems.push(['obj-icmp-tipo', falta('icmpTipo'), erro('icmpTipo'), true]);
  }
  if (form.tipo === 'servico' && form.tipoServico === 'IP' && !isByte(form.protocoloNumero)) {
    const vazio = !form.protocoloNumero.trim();
    problems.push(['obj-protocolo-numero', falta('protocoloNumero'), erro('protocoloNumero'), !vazio]);
  }
  if (ehGrupo) {
    const erroVazio = erro(form.tipo === 'grupoServico' ? 'membrosServico' : 'membros');
    if (membrosRejeitados.length) {
      problems.push([
        'obj-membros',
        falta('corrigirMembros'),
        t('formularios.regra.naoEncontrados', { itens: membrosRejeitados.join(', ') }),
      ]);
    } else if (!membrosFinal.length) problems.push(['obj-membros', falta('membros'), erroVazio]);
    else if (membrosFinal.some((m) => m.toLowerCase() === form.nomeObj.trim().toLowerCase())) {
      problems.push(['obj-membros', falta('membros'), erro('membroProprio'), true]);
    }
  }

  if (ehNat) {
    const problemas = form.tipo === 'vip' ? problemasDoVip(form.vip) : problemasDoPool(form.ippool);
    if (form.tipo === 'vip' && !interfaces.loading && !interfacesDoVip.includes(form.vip.extintf)) {
      problemas.push({ campo: 'extintf', motivo: 'invalido' });
    }
    for (const { campo, motivo } of problemas) {
      const chave = ['quantidade', 'invertida'].includes(motivo) ? motivo : campo;
      problems.push([
        idDoCampoNat(campo),
        falta(`nat.${campo}`),
        t(`formularios.objeto.nat.erros.${chave}`),
        motivo !== 'obrigatorio',
      ]);
    }
  }

  // Auditoria (020): o comentário não pode ter ISendIt# nem passar do limite (contado escapado, como no servidor).
  const comentarioProblema = problemaDoComentario(form.desc, MAX_COMENTARIO_OBJETO);
  if (comentarioProblema) {
    problems.push([
      'obj-desc',
      falta('comentario'),
      comentarioProblema === 'marcador'
        ? t('formularios.comentarioMarcadorErro')
        : t('formularios.comentarioMax', { max: MAX_COMENTARIO_OBJETO }),
      true,
    ]);
  }

  const errorFor = (id) => {
    const p = problems.find(([pid]) => pid === id);
    if (!p) return undefined;
    const [, , message, formato] = p;
    // Nome e comentário avisam enquanto digita (antes do envio).
    return showErrors || (formato && (touched[id] || id === 'obj-nome' || id === 'obj-desc')) ? message : undefined;
  };
  const described = (id, help) => fieldIds(id, { help, error: errorFor(id) });

  const summary = (() => {
    if (natBloqueado) return t('formularios.objeto.nat.indisponivel');
    const nomeObj = form.nomeObj.trim() || t('formularios.objeto.semNome');
    const partes = [titulo(form.tipo), nomeObj];
    if (form.tipo === 'ip') partes.push(endereco ? `${endereco.ip}${endereco.masc}` : '?');
    else if (form.tipo === 'fqdn') partes.push(form.fqdn.trim() || '?');
    else if (form.tipo === 'mac') partes.push(t('formularios.objeto.resumoMacs', { n: macsFinal.length }));
    else if (form.tipo === 'servico') {
      if (comPortas) partes.push(resumoDasLinhas(linhasServico) || '?');
      else {
        const detalhe = form.tipoServico === 'ICMP' ? form.icmpTipo.trim() : form.protocoloNumero.trim();
        partes.push([form.tipoServico, detalhe].filter(Boolean).join(' '));
      }
    } else if (form.tipo === 'vip') partes.push(descricaoDoVip(form.vip));
    else if (form.tipo === 'ippool') partes.push(descricaoDoPool(form.ippool));
    else partes.push(t('formularios.objeto.resumoMembros', { n: membrosFinal.length }));
    return partes.join(' · ');
  })();

  const reset = () => {
    dispatch({ type: 'reset' });
    setShowErrors(false);
    setTouched({});
  };
  const aoPerderLocalidade = onLocalidadePerdida ?? (() => dispatch({ type: 'localidade', value: '' }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || natBloqueado) return;
    if (problems.length) {
      setShowErrors(true);
      focusField(problems[0][0]);
      return;
    }

    // Mesmas chaves e formatos do Form antigo (membros "a, b"). Cada tipo manda só os campos dele; a empresa e a Pai
    // vêm do token no servidor (que valida e normaliza de novo).
    const formType = form.tipo;
    const servico = formType === 'servico';
    const payload = {
      formType,
      nomeObj: form.nomeObj,
      ip: formType === 'ip' ? endereco.ip : '',
      masc: formType === 'ip' ? endereco.masc : '',
      desc: form.desc,
      obs: form.obs,
      fqdn: formType === 'fqdn' ? form.fqdn.trim() : '',
      membros: ehGrupo ? membrosFinal.join(', ') : '',
      macs: formType === 'mac' ? macsFinal.join(', ') : '',
      // Ajuste da T0: TCP/UDP/SCTP vão em `linhas` (o servidor junta por protocolo); ICMP e IP como antes.
      protocolo: servico && !comPortas ? form.tipoServico : null,
      linhas:
        servico && comPortas
          ? linhasServico.map((l) => ({
              protocolo: l.protocolo,
              portas: separarPortas(l.portas).join(' '),
              portaOrigem: l.portaOrigem.trim(),
            }))
          : null,
      portas: '',
      portaOrigem: '',
      icmpTipo: servico && form.tipoServico === 'ICMP' ? form.icmpTipo.trim() : '',
      protocoloNumero: servico && form.tipoServico === 'IP' ? form.protocoloNumero.trim() : '',
      vip: formType === 'vip' ? vipDoPayload(form.vip) : null,
      ippool: formType === 'ippool' ? poolDoPayload(form.ippool) : null,
      localidade: form.localidade,
      // No painel, o objeto é parte de outro pedido: a conversa continua para ele.
      ...(selo ? { conversaIa: selo, conversaContinua: noPainel } : {}),
    };

    try {
      const resposta = await criarObjeto(payload);
      onEnviado?.({
        resposta,
        formType,
        nome: form.nomeObj.trim(),
        ip: payload.ip,
        masc: payload.masc,
        membros: payload.membros,
        macs: payload.macs,
        vip: payload.vip,
        ippool: payload.ippool,
      });
      if (!noPainel) reset();
    } catch (err) {
      toast.error(err.message || t('app.erros.enviarObjeto'));
      // T0 fase 3: nome repetido ou membro que saiu do inventário: os campos mostram o motivo.
      if (err.code === 'nome_duplicado' || err.code === 'objeto_inexistente') setShowErrors(true);
      // 404: a localidade deixou de ser desta Filha. Limpa só a localidade (e o que depende dela);
      // o resto do que foi digitado fica.
      // No painel a localidade é a da regra (fixa): fica o toast, e a regra trata o 404 no envio dela.
      if (err.status === 404 && !noPainel) aoPerderLocalidade();
    }
  };

  return {
    form,
    dispatch,
    set,
    touch,
    reset,
    problems,
    errorFor,
    described,
    summary,
    submitting,
    handleSubmit,
    tipo,
    ehGrupo,
    endereco,
    localidades,
    semLocalidadesTexto,
    prefetchLocalidade,
    objetos,
    sugestoesMembros,
    nome,
    situacaoNat,
    natBloqueado,
    interfaces,
    interfacesDoVip,
  };
}
