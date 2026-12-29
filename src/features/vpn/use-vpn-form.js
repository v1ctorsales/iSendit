import { useMemo, useReducer, useState } from 'react';
import { toast } from 'sonner';
import { fieldIds, focusField } from '@/components/forms/field-utils';
import { useSemLocalidadesTexto } from '@/features/conta/queries';
import {
  useInterfacesCadastradas,
  useInventarioStatus,
  useLocalidades,
  useObjetos,
  usePrefetchLocalidade,
} from '@/features/rede/hooks';
import { useCamposDoInventario } from '@/features/regras/campos-do-inventario';
import { motivoNaoCabeNaVpn, resultadoDoPainel } from '@/features/regras/novo-objeto';
import { useCriarVpn } from '@/features/tarefas/mutations';
import { useVerificarNome } from '@/features/tarefas/queries';
import { useI18n } from '@/i18n';
import { MAX_COMENTARIO_OBJETO } from '@/lib/comentario';
import { sugestoesDoCampo } from '@/lib/inventario';
import { splitAlias } from '@/lib/interfaces';
import {
  camposDoErro,
  CAMPOS_DE_CRIPTO,
  descricaoDaWan,
  NOME_VPN,
  payloadDaVpn,
  problemasDaVpn,
  resumoDaCripto,
  servicosDoForm,
  wansDaLocalidade,
} from '@/lib/vpn';
import { CAMPOS, idDe, INITIAL, reducer } from './vpn-estado';

/**
 * Pedido de VPN IPsec site-to-site (T2, só o cliente): o estado (`vpn-estado.js`), as conferências (src/lib/vpn.js; o servidor
 * confere tudo de novo) e o envio. A tela é o `VpnForm`, que recebe o que este hook devolve.
 *
 * - conversaIa: id da conversa que preencheu o pedido (selo "Criada com IA"), também nos objetos pedidos pelo painel.
 * - onEnviada(resposta): depois do envio com sucesso (o toast já apareceu e o formulário já foi limpo).
 * - onObjetoDoTermo(origem, enviado, cabe): o painel aberto com `abrirNovoObjeto(cfg, …, { origem })` criou o objeto.
 * - onLocalidadePerdida(): no lugar de limpar a localidade quando ela deixa de ser desta empresa (404).
 */
export function useVpnForm({ conversaIa = null, onEnviada, onObjetoDoTermo, onLocalidadePerdida } = {}) {
  const { t } = useI18n();
  const v = (chave, vars) => t(`formularios.vpn.${chave}`, vars);
  const [estado, dispatchForm] = useReducer(reducer, INITIAL);
  const { mutateAsync: criarVpn, isPending: submitting } = useCriarVpn();
  const prefetchLocalidade = usePrefetchLocalidade();
  const [showErrors, setShowErrors] = useState(false);
  const [peerVisto, setPeerVisto] = useState(false);
  const [criptoAberta, setCriptoAberta] = useState(false);
  // Mensagem do servidor por campo; some na primeira mudança do formulário e não bloqueia um novo envio.
  const [errosDoServidor, setErrosDoServidor] = useState({});
  const dispatch = (event) => {
    setErrosDoServidor({});
    dispatchForm(event);
  };
  const set = (field) => (value) => dispatch({ type: 'set', field, value });
  // O selo só vale se a conversa preencheu algo.
  const selo = estado.ia.recentes.seq > 0 ? conversaIa : null;

  const localidades = useLocalidades();
  const semLocalidadesTexto = useSemLocalidadesTexto();
  const interfaces = useInterfacesCadastradas(estado.localidade);
  const objetos = useObjetos(estado.localidade, { refetchOnWindowFocus: 'always' });
  const inventario = useInventarioStatus(estado.localidade, { refetchOnWindowFocus: 'always' });
  const semLocalidade = !estado.localidade;
  const desatualizado = !semLocalidade && inventario.data?.temServicos === false;
  const semVpnImportada = !semLocalidade && !desatualizado && inventario.data?.vpnImportada === false;

  const nomesDeServico = useMemo(() => sugestoesDoCampo(objetos.data, 'servico').map((o) => o.nome), [objetos.data]);
  const form = useMemo(
    () => ({ ...estado, servicos: servicosDoForm(estado, nomesDeServico) }),
    [estado, nomesDeServico]
  );

  const wans = useMemo(() => wansDaLocalidade(interfaces.data), [interfaces.data]);
  const semWan = !semLocalidade && !interfaces.loading && !interfaces.error && !wans.length;
  const wansOpcoes = useMemo(
    () => wans.map((w) => ({ value: w.nome, label: w.nome, description: descricaoDaWan(w) })),
    [wans]
  );
  // Sem `any`: a regra de entrada abriria o túnel para todas as interfaces.
  const interfacesLocais = useMemo(
    () => interfaces.data.filter((i) => splitAlias(i.nome).nome.toLowerCase() !== 'any'),
    [interfaces.data]
  );
  const tunelPendente = interfacesLocais.find((i) => i.nome === form.interfaceLocal)?.pendente;

  const nomeVpn = form.nome.trim();
  const nome = useVerificarNome({
    localidade: form.localidade,
    espaco: 'vpn',
    // Só confere um nome que o servidor aceitaria.
    nome: NOME_VPN.test(nomeVpn) ? nomeVpn : '',
    gerarRegras: form.gerarRegras,
  });

  const onObjetoCriado = (contexto, enviado) => {
    // Pedido no meio da conversa, sem campo de destino: só entra no inventário.
    const cabe = !contexto.campo || resultadoDoPainel(contexto, enviado, objetos.data).cabe;
    if (contexto.origem) onObjetoDoTermo?.(contexto.origem, enviado, cabe && Boolean(contexto.campo));
    else if (cabe) dispatch({ type: 'adicionarObjeto', chave: contexto.chave, nome: enviado.nome });
    const numero = enviado.resposta?.numero;
    const titulo = numero ? t('formularios.novoObjeto.enviadoNumero', { numero }) : t('formularios.novoObjeto.enviado');
    toast.success(titulo, {
      description: cabe
        ? `${t(`formularios.objeto.titulos.${enviado.formType}`)} ${enviado.nome}`
        : v(`naoCabe.${motivoNaoCabeNaVpn(contexto, enviado.formType)}`),
      duration: cabe ? undefined : 8000,
    });
  };
  const { lists, rejeitados, restrito, comNovoObjeto, pedirAbaixo, painel, abrirPainel } = useCamposDoInventario({
    campos: CAMPOS,
    form,
    set,
    objetos,
    tela: 'vpn',
    onCriado: onObjetoCriado,
    dicaPendente: v('pendente'),
    conversaIa,
  });

  const problemas = problemasDaVpn(form, {
    lists,
    rejeitados: Object.fromEntries(CAMPOS.map(({ chave, id }) => [chave, rejeitados[id]])),
    objetos: objetos.data,
    carregando: !semLocalidade && objetos.data.length === 0,
    wans,
    nome,
  });
  const comentario = (motivo) =>
    motivo === 'marcador'
      ? t('formularios.comentarioMarcadorErro')
      : t('formularios.comentarioMax', { max: MAX_COMENTARIO_OBJETO });
  const mensagem = ({ campo, motivo, vars }) => {
    if (campo === 'desc') return comentario(motivo);
    return motivo === 'obrigatorio' ? v(`informe.${campo}`) : v(`erros.${motivo}`, { nome: nomeVpn, ...vars });
  };
  const erroDe = (campo) => {
    const p = problemas.find((x) => x.campo === campo);
    // O próprio campo de chips já diz o que não encontrou (e fica marcado como inválido).
    if (p?.motivo === 'naoEncontrado') return undefined;
    const visto = campo === 'peer' && peerVisto && p?.motivo === 'peerInvalido';
    if (p && (p.imediato || showErrors || visto)) return mensagem(p);
    return errosDoServidor[campo];
  };
  /** `aria-*` e estado de erro do controle de um campo. */
  const controle = (campo, help) => ({
    'aria-describedby': fieldIds(idDe(campo), { help, error: erroDe(campo) }),
    invalid: Boolean(erroDe(campo)),
  });
  /** O mesmo para um `<input>`. */
  const entrada = (campo, help) => {
    const { invalid, ...aria } = controle(campo, help);
    return { ...aria, 'aria-invalid': invalid || undefined };
  };

  const irPara = (campo) => {
    if (CAMPOS_DE_CRIPTO.includes(campo)) setCriptoAberta(true);
    // Depois do render: o campo pode estar na seção que acabou de abrir.
    setTimeout(() => focusField(idDe(campo)), 0);
  };

  const reset = () => {
    dispatch({ type: 'reset' });
    setShowErrors(false);
    setPeerVisto(false);
    setCriptoAberta(false);
  };
  const aoPerderLocalidade = onLocalidadePerdida ?? (() => dispatch({ type: 'localidade', value: '' }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || desatualizado || semWan) return;
    if (problemas.length) {
      setShowErrors(true);
      if (problemas.some((p) => CAMPOS_DE_CRIPTO.includes(p.campo))) setCriptoAberta(true);
      irPara(problemas[0].campo);
      return;
    }
    try {
      const r = await criarVpn({ ...payloadDaVpn(form, lists), ...(selo ? { conversaIa: selo } : {}) });
      const deps = (r?.dependencias ?? []).filter((d) => d.numero);
      const titulo = deps.length
        ? v(deps.length === 1 ? 'enviadaBloqueada' : 'enviadaBloqueadaVarias', {
            numero: r.numero ?? '?',
            chamados: deps.map((d) => `#${d.numero}`).join(', '),
          })
        : r?.numero
          ? v('enviadaNumero', { numero: r.numero })
          : v('enviada');
      toast.success(titulo, { description: nomeVpn, duration: deps.length ? 8000 : undefined });
      reset();
      onEnviada?.(r);
    } catch (err) {
      toast.error(err.message || t('app.erros.enviarVpn'));
      const campos = camposDoErro(err);
      if (campos.length) {
        setErrosDoServidor(Object.fromEntries(campos.map((c) => [c, err.message])));
        irPara(campos[0]);
      }
      // 404: a localidade deixou de ser desta Filha. Limpa só o que é dela.
      if (err.status === 404) aoPerderLocalidade();
    }
  };

  const redes = (n) => v('resumoRedes', { n });
  const summary = desatualizado
    ? t('formularios.regra.inventarioDesatualizadoCurto')
    : semWan
      ? v('semWanCurto')
      : [
          nomeVpn,
          `${form.wan} → ${form.peer.trim()}`,
          `${redes(lists.redesLocais.length)} ↔ ${redes(lists.redesRemotas.length)}`,
          resumoDaCripto(form, t),
        ].join(' · ');

  return {
    form,
    dispatch,
    set,
    reset,
    lists,
    problemas,
    erroDe,
    controle,
    entrada,
    irPara,
    summary,
    submitting,
    handleSubmit,
    localidades,
    semLocalidadesTexto,
    prefetchLocalidade,
    semLocalidade,
    desatualizado,
    semVpnImportada,
    interfaces,
    objetos,
    nome,
    nomeVpn,
    wans,
    wansOpcoes,
    semWan,
    interfacesLocais,
    tunelPendente,
    criptoAberta,
    setCriptoAberta,
    setPeerVisto,
    restrito,
    comNovoObjeto,
    pedirAbaixo,
    painel,
    abrirNovoObjeto: abrirPainel,
  };
}
