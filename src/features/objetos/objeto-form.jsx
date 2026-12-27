import { useEffect, useMemo, useReducer, useState } from 'react';
import {
  ArrowRightLeft,
  Boxes,
  Cable,
  Combine,
  EthernetPort,
  FileText,
  Globe,
  Layers2,
  Loader2,
  MapPin,
  Network,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { ChipsInput } from '@/components/forms/chips-input';
import { mergeTokens, resolvedorDeNomes } from '@/components/forms/chips';
import { AjudaDoComentario } from '@/components/forms/ajuda-do-comentario';
import { FormField, FormSection, InlineError } from '@/components/forms/form-layout';
import { fieldIds, focusField } from '@/components/forms/field-utils';
import { LocalidadeSelect } from '@/components/forms/localidade-select';
import { SubmitBar } from '@/components/forms/submit-bar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useSemLocalidadesTexto } from '@/features/conta/queries';
import { AvisoAmbar } from '@/features/configuracoes/aviso-ambar';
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
import { cn } from '@/lib/utils';
import { MAX_COMENTARIO_OBJETO, problemaDoComentario } from '@/lib/comentario';
import { sugestoesDoCampo } from '@/lib/inventario';
import { isByte, isFaixaDePorta, isFqdn, normalizarMac, parseCidr, prefixToMask, separarPortas } from '@/lib/net';
import { idsDaLinha, MAX_FAIXAS_POR_PROTOCOLO, novaLinha, problemasDasLinhas, resumoDasLinhas } from '@/lib/servico';
import {
  descricaoDoPool,
  descricaoDoVip,
  idDoCampoNat,
  interfacesParaVip,
  POOL_INICIAL,
  poolDoPayload,
  problemasDoPool,
  problemasDoVip,
  situacaoDoNat,
  VIP_INICIAL,
  vipDoPayload,
} from '@/lib/nat';
import { PoolCampos, VipCampos } from './nat-campos';
import { ServicoLinhas } from './servico-linhas';

const MASCARA_PADRAO = '/32';
const MAX_NOME_OBJETO = 79;
/** Os mesmos limites do servidor (server/actions/tasks.js). */
const MAX_MACS = 50;

/**
 * Valores gravados em `formType`, em grupos no seletor. `espaco`: o espaço de nomes do FortiOS (checagem do nome): VIP
 * divide o de endereços; IP pool tem o próprio (023). `membros`: categoria do inventário dos membros do grupo
 * (src/lib/inventario.js). Rótulos em formularios.objeto.tipos/titulos.
 */
const GRUPOS_DE_TIPO = [
  {
    chave: 'enderecos',
    tipos: [
      { value: 'ip', espaco: 'endereco', icon: Network },
      { value: 'fqdn', espaco: 'endereco', icon: Globe },
      { value: 'mac', espaco: 'endereco', icon: EthernetPort },
      { value: 'addressGroup', espaco: 'endereco', icon: Boxes, membros: 'enderecoOrigem' },
    ],
  },
  {
    chave: 'servicos',
    tipos: [
      { value: 'servico', espaco: 'servico', icon: Cable },
      { value: 'grupoServico', espaco: 'servico', icon: Combine, membros: 'servico' },
    ],
  },
  {
    chave: 'nat',
    tipos: [
      { value: 'vip', espaco: 'endereco', icon: ArrowRightLeft },
      { value: 'ippool', espaco: 'ippool', icon: Layers2 },
    ],
  },
];
const TIPOS = GRUPOS_DE_TIPO.flatMap((g) => g.tipos);
const tipoDe = (value) => TIPOS.find((t) => t.value === value) ?? TIPOS[0];

/** Tipo do serviço (ajuste da T0): 'portas' = linhas TCP/UDP/SCTP; ICMP e IP com os campos próprios. */
const TIPOS_SERVICO = ['portas', 'ICMP', 'IP'];

/** Chip de MAC: normalizado quando válido (aa:bb:…); inválido fica como foi digitado, com o aviso no campo. */
const macDoChip = (token) => normalizarMac(token) ?? token.trim();

// /32 → /1, como o seletor antigo (/0 pode ser digitado como 0.0.0.0/0).
const MASCARAS = Array.from({ length: 32 }, (_, i) => 32 - i).map((n) => ({
  value: `/${n}`,
  label: `/${n}`,
  mask: prefixToMask(n),
}));

const INITIAL = {
  tipo: 'ip',
  localidade: '',
  nomeObj: '',
  ip: '',
  masc: MASCARA_PADRAO,
  fqdn: '',
  membros: [],
  membrosText: '',
  macs: [],
  macsText: '',
  tipoServico: 'portas',
  linhasServico: [novaLinha(1)],
  icmpTipo: '',
  protocoloNumero: '',
  // NAT (023): src/lib/nat.js.
  vip: VIP_INICIAL,
  ippool: POOL_INICIAL,
  desc: '',
  obs: '',
};

function reducer(state, event) {
  switch (event.type) {
    case 'set':
      return { ...state, [event.field]: event.value };
    case 'tipo': {
      // Trocar de tipo mantém os campos (localidade, nome, comentário, observação...). Os membros de um grupo de
      // endereços não valem num grupo de serviços (e vice-versa): trocar entre os dois limpa a seleção.
      if (event.value === state.tipo) return state;
      const membrosValem = tipoDe(event.value).membros === tipoDe(state.tipo).membros;
      return { ...state, tipo: event.value, ...(membrosValem ? {} : { membros: [], membrosText: '' }) };
    }
    case 'localidade':
      if (event.value === state.localidade) return state;
      // Os membros do grupo e a interface do VIP são da localidade: trocar a localidade limpa a seleção.
      return {
        ...state,
        localidade: event.value,
        membros: [],
        membrosText: '',
        vip: { ...state.vip, extintf: VIP_INICIAL.extintf },
      };
    case 'reset':
      // Reset completo após o envio (inclui os membros: corrige B17). Mantém tipo e localidade.
      return { ...INITIAL, tipo: state.tipo, localidade: state.localidade };
    default:
      return state;
  }
}

/**
 * Estado inicial a partir de `{ tipo, localidade, nome }`: a URL de Enviar objeto (T0 fase 2, `?localidade=&tipo=&nome=`,
 * links antigos) ou o painel Novo objeto da regra (T1 fase 3). Tipo desconhecido = o padrão (IP).
 */
function estadoInicial({ tipo, localidade, nome } = {}) {
  return {
    ...INITIAL,
    tipo: TIPOS.some((t) => t.value === tipo) ? tipo : INITIAL.tipo,
    localidade: localidade ?? '',
    nomeObj: (nome ?? '').trim().slice(0, MAX_NOME_OBJETO),
  };
}

/** IP e máscara no formato que o backend espera: ip "10.0.0.0", masc "/24". */
function ipEMascara(form) {
  const parsed = parseCidr(form.ip);
  if (!parsed) return null;
  return { ip: parsed.ip, masc: parsed.prefix != null ? `/${parsed.prefix}` : form.masc, cidr: parsed.prefix != null };
}

/**
 * Formulário de objeto (os 8 tipos), usado pela página Enviar objeto e pelo painel Novo objeto da regra (T1 fase 3):
 * mesma validação, mesma checagem de nome em tempo real e o mesmo envio (`createObjeto`).
 *
 * - inicial: `{ tipo, localidade, nome }` (lido só na montagem; para recomeçar, troque a `key`).
 * - localidadeFixa: a localidade aparece só para leitura (o painel: o objeto é da localidade da regra).
 * - variante: 'pagina' (cabeçalho da página e a barra de envio presa ao rodapé) | 'painel' (só o conteúdo, com a barra
 *   no fim do painel).
 * - localidadeFixaTexto: a explicação dela.
 * - onEnviado({ resposta, formType, nome, ip, masc, membros, macs, vip, ippool }): depois do envio com sucesso (o toast é de quem usa). Na página, o
 *   formulário é limpo em seguida (mantém tipo e localidade).
 * - onSujoChange(sujo): avisa quando algo difere do estado inicial (o painel pede confirmação para descartar).
 */
export function ObjetoForm({
  formId = 'form-objeto',
  inicial,
  localidadeFixa = false,
  localidadeFixaTexto,
  variante = 'pagina',
  onEnviado,
  onSujoChange,
}) {
  const { t } = useI18n();
  const titulo = (tipo) => t(`formularios.objeto.titulos.${tipo}`);
  const [estadoDeInicio] = useState(() => estadoInicial(inicial));
  const [form, dispatch] = useReducer(reducer, estadoDeInicio);
  const sujo = useMemo(
    () => Object.keys(estadoDeInicio).some((k) => JSON.stringify(form[k]) !== JSON.stringify(estadoDeInicio[k])),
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
      if (variante === 'pagina') {
        dispatch({ type: 'reset' });
        setShowErrors(false);
        setTouched({});
      }
    } catch (err) {
      toast.error(err.message || t('app.erros.enviarObjeto'));
      // T0 fase 3: nome repetido ou membro que saiu do inventário: os campos mostram o motivo.
      if (err.code === 'nome_duplicado' || err.code === 'objeto_inexistente') setShowErrors(true);
      // 404: a localidade deixou de ser desta Filha. Limpa só a localidade (e o que depende dela);
      // o resto do que foi digitado fica.
      // No painel a localidade é a da regra (fixa): fica o toast, e a regra trata o 404 no envio dela.
      if (err.status === 404 && !localidadeFixa) dispatch({ type: 'localidade', value: '' });
    }
  };

  const secoes = (
    <div className="grid gap-4">
      <FormSection icon={MapPin} title={t('formularios.objeto.tipoELocalidade')}>
        <fieldset className="grid gap-3">
          <legend className="mb-2 text-sm font-medium">{t('formularios.objeto.tipo')}</legend>
          {/* Três grupos (endereços na linha de cima; serviços e NAT embaixo), uma escolha só: os grupos sem o tipo atual
              ficam sem item marcado. */}
          <div className="grid gap-3 sm:grid-cols-2">
            {GRUPOS_DE_TIPO.map((grupo) => (
              <div
                key={grupo.chave}
                className={cn('grid content-start gap-1.5', grupo.tipos.length === 4 && 'sm:col-span-2')}
              >
                <span id={`obj-tipo-${grupo.chave}`} className="text-xs font-medium text-muted-foreground">
                  {t(`formularios.objeto.grupos.${grupo.chave}`)}
                </span>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  aria-labelledby={`obj-tipo-${grupo.chave}`}
                  value={grupo.tipos.some((x) => x.value === form.tipo) ? form.tipo : ''}
                  onValueChange={(value) => value && dispatch({ type: 'tipo', value })}
                  className={cn('grid w-full', grupo.tipos.length === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2')}
                >
                  {grupo.tipos.map(({ value, icon: Icon }) => (
                    <ToggleGroupItem
                      key={value}
                      value={value}
                      className="h-10 w-full gap-2 px-2 data-[state=on]:border-primary/40 data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
                    >
                      <Icon aria-hidden="true" />
                      <span className="truncate">{t(`formularios.objeto.tipos.${value}`)}</span>
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
            ))}
          </div>
        </fieldset>

        {localidadeFixa ? (
          // Painel Novo objeto (T1 fase 3): o objeto é da localidade da regra; não dá para trocar aqui.
          <div className="grid gap-2">
            <span className="text-sm font-medium">{t('formularios.localidade')}</span>
            <p
              id="obj-localidade"
              tabIndex={-1}
              className="flex min-h-10 items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm [overflow-wrap:anywhere] outline-none"
              aria-describedby="obj-localidade-ajuda"
            >
              <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              {form.localidade}
            </p>
            <p id="obj-localidade-ajuda" className="text-xs text-muted-foreground">
              {localidadeFixaTexto}
            </p>
          </div>
        ) : localidades.error ? (
          <InlineError message={localidades.error} onRetry={localidades.reload} />
        ) : (
          <FormField
            id="obj-localidade"
            label={t('formularios.localidade')}
            required
            error={errorFor('obj-localidade')}
            help={!localidades.loading && !localidades.data.length ? semLocalidadesTexto : undefined}
          >
            <LocalidadeSelect
              id="obj-localidade"
              localidades={localidades.data}
              loading={localidades.loading}
              value={form.localidade}
              onChange={(value) => dispatch({ type: 'localidade', value })}
              onHighlight={ehGrupo ? prefetchLocalidade : undefined}
              invalid={Boolean(errorFor('obj-localidade'))}
              aria-describedby={described('obj-localidade')}
            />
          </FormField>
        )}
      </FormSection>

      <FormSection icon={tipo.icon} title={titulo(form.tipo)}>
        {natBloqueado && (
          <AvisoAmbar>
            {t(situacaoNat === 'central_nat' ? 'formularios.regra.nat.central' : 'formularios.regra.nat.reimportar')}
          </AvisoAmbar>
        )}
        <FormField
          id="obj-nome"
          label={t('formularios.objeto.nome')}
          required
          // Nome único no espaço do tipo (T0 fase 3, 7b): verificado enquanto digita (300 ms depois da última tecla).
          help={
            <span className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1">
                {nome.verificando && (
                  <>
                    <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    {t('formularios.objeto.verificandoNome')}
                  </>
                )}
              </span>
              <span aria-hidden="true" className="tabular-nums">
                {form.nomeObj.length}/{MAX_NOME_OBJETO}
              </span>
            </span>
          }
          error={errorFor('obj-nome')}
        >
          <Input
            id="obj-nome"
            value={form.nomeObj}
            maxLength={MAX_NOME_OBJETO}
            onChange={(e) => set('nomeObj')(e.target.value)}
            placeholder={t(ehGrupo ? 'formularios.objeto.nomePlaceholderGrupo' : 'formularios.objeto.nomePlaceholder')}
            autoComplete="off"
            className="h-10"
            aria-invalid={Boolean(errorFor('obj-nome')) || undefined}
            aria-describedby={described('obj-nome', true)}
          />
        </FormField>

        {form.tipo === 'ip' && (
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <FormField
              id="obj-ip"
              label={t('formularios.objeto.ip')}
              required
              help={t('formularios.objeto.ipAjuda')}
              error={errorFor('obj-ip')}
            >
              <Input
                id="obj-ip"
                value={form.ip}
                onChange={(e) => set('ip')(e.target.value)}
                onBlur={touch('obj-ip')}
                placeholder="10.0.0.0/24"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                className="h-10 font-mono"
                aria-invalid={Boolean(errorFor('obj-ip')) || undefined}
                aria-describedby={described('obj-ip', true)}
              />
            </FormField>
            {endereco?.cidr ? (
              <div className="grid content-start gap-2">
                <span className="text-sm font-medium">{t('formularios.objeto.mascara')}</span>
                <p className="flex h-10 items-center rounded-md border border-dashed px-3 font-mono text-sm text-muted-foreground">
                  {endereco.masc}
                </p>
                <p className="text-xs text-muted-foreground">{prefixToMask(endereco.masc.slice(1))}</p>
              </div>
            ) : (
              <FormField
                id="obj-mascara"
                label={t('formularios.objeto.mascara')}
                help={prefixToMask(form.masc.slice(1))}
              >
                <Select value={form.masc} onValueChange={set('masc')}>
                  <SelectTrigger
                    id="obj-mascara"
                    className="h-10 w-full font-mono"
                    aria-describedby={described('obj-mascara', true)}
                  >
                    {/* Só o prefixo no gatilho; a máscara decimal fica na ajuda e na lista. */}
                    <SelectValue>{form.masc}</SelectValue>
                  </SelectTrigger>
                  <SelectContent position="popper" className="max-h-72">
                    {MASCARAS.map((m) => (
                      <SelectItem key={m.value} value={m.value} className="font-mono">
                        {m.label}
                        <span className="text-xs text-muted-foreground">{m.mask}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            )}
          </div>
        )}

        {form.tipo === 'fqdn' && (
          <FormField
            id="obj-fqdn"
            label="FQDN"
            required
            help={t('formularios.objeto.fqdnAjuda')}
            error={errorFor('obj-fqdn')}
          >
            <Input
              id="obj-fqdn"
              value={form.fqdn}
              onChange={(e) => set('fqdn')(e.target.value)}
              onBlur={touch('obj-fqdn')}
              placeholder={t('formularios.objeto.fqdnPlaceholder')}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              className="h-10 font-mono"
              aria-invalid={Boolean(errorFor('obj-fqdn')) || undefined}
              aria-describedby={described('obj-fqdn', true)}
            />
          </FormField>
        )}

        {form.tipo === 'mac' && (
          <FormField
            id="obj-macs"
            label={t('formularios.objeto.macs')}
            required
            labelFor={false}
            help={t('formularios.objeto.macsAjuda', { max: MAX_MACS })}
            error={errorFor('obj-macs')}
          >
            <ChipsInput
              id="obj-macs"
              label={t('formularios.objeto.macsRotulo')}
              value={form.macs}
              onChange={(value) => {
                set('macs')(value);
                touch('obj-macs')();
              }}
              inputValue={form.macsText}
              onInputValueChange={set('macsText')}
              transform={macDoChip}
              placeholder={t('formularios.objeto.macsPlaceholder')}
              invalid={Boolean(errorFor('obj-macs'))}
              aria-describedby={described('obj-macs', true)}
            />
          </FormField>
        )}

        {form.tipo === 'servico' && (
          <>
            <div className="grid gap-2">
              <Label id="obj-tipo-servico-label">
                {t('formularios.objeto.tipoServico')}
                <span className="text-destructive" aria-hidden="true">
                  *
                </span>
              </Label>
              <ToggleGroup
                type="single"
                variant="outline"
                aria-labelledby="obj-tipo-servico-label"
                value={form.tipoServico}
                onValueChange={(value) => value && set('tipoServico')(value)}
                className="grid w-full grid-cols-3"
              >
                {TIPOS_SERVICO.map((p) => (
                  <ToggleGroupItem
                    key={p}
                    value={p}
                    className="h-10 w-full px-1 font-mono text-xs sm:text-sm data-[state=on]:border-primary/40 data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
                  >
                    {p === 'portas' ? 'TCP/UDP/SCTP' : p}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            {comPortas && (
              <ServicoLinhas
                linhas={linhasServico}
                onChange={set('linhasServico')}
                errorFor={errorFor}
                touch={touch}
                described={described}
              />
            )}

            {form.tipoServico === 'ICMP' && (
              <FormField
                id="obj-icmp-tipo"
                label={t('formularios.objeto.icmpTipo')}
                help={t('formularios.objeto.icmpTipoAjuda')}
                error={errorFor('obj-icmp-tipo')}
                className="sm:max-w-xs"
              >
                <Input
                  id="obj-icmp-tipo"
                  value={form.icmpTipo}
                  maxLength={3}
                  onChange={(e) => set('icmpTipo')(e.target.value)}
                  onBlur={touch('obj-icmp-tipo')}
                  placeholder="8"
                  inputMode="numeric"
                  autoComplete="off"
                  className="h-10 font-mono"
                  aria-invalid={Boolean(errorFor('obj-icmp-tipo')) || undefined}
                  aria-describedby={described('obj-icmp-tipo', true)}
                />
              </FormField>
            )}

            {form.tipoServico === 'IP' && (
              <FormField
                id="obj-protocolo-numero"
                label={t('formularios.objeto.protocoloNumero')}
                required
                help={t('formularios.objeto.protocoloNumeroAjuda')}
                error={errorFor('obj-protocolo-numero')}
                className="sm:max-w-xs"
              >
                <Input
                  id="obj-protocolo-numero"
                  value={form.protocoloNumero}
                  maxLength={3}
                  onChange={(e) => set('protocoloNumero')(e.target.value)}
                  onBlur={touch('obj-protocolo-numero')}
                  placeholder="47"
                  inputMode="numeric"
                  autoComplete="off"
                  className="h-10 font-mono"
                  aria-invalid={Boolean(errorFor('obj-protocolo-numero')) || undefined}
                  aria-describedby={described('obj-protocolo-numero', true)}
                />
              </FormField>
            )}
          </>
        )}

        {form.tipo === 'vip' &&
          (form.localidade && interfaces.error ? (
            <InlineError message={interfaces.error} onRetry={interfaces.reload} />
          ) : (
            <VipCampos
              vip={form.vip}
              onChange={set('vip')}
              interfaces={interfacesDoVip}
              cadastradas={interfaces.data}
              loading={interfaces.loading}
              disabled={!form.localidade}
              errorFor={errorFor}
              touch={touch}
              described={described}
            />
          ))}

        {form.tipo === 'ippool' && (
          <PoolCampos
            pool={form.ippool}
            onChange={set('ippool')}
            errorFor={errorFor}
            touch={touch}
            described={described}
          />
        )}

        {ehGrupo && (
          <>
            {form.localidade && objetos.error ? (
              <InlineError message={objetos.error} onRetry={objetos.reload} />
            ) : (
              <FormField
                id="obj-membros"
                label={t('formularios.objeto.membros')}
                required
                labelFor={false}
                help={
                  !form.localidade
                    ? t('formularios.objeto.membrosSemLocalidade')
                    : t(
                        form.tipo === 'grupoServico'
                          ? 'formularios.objeto.membrosServicoAjuda'
                          : 'formularios.objeto.membrosAjuda'
                      )
                }
                error={errorFor('obj-membros')}
              >
                <ChipsInput
                  // Outra chave por tipo: o grupo de serviços não herda o texto nem o aviso do de endereços.
                  key={form.tipo}
                  id="obj-membros"
                  label={t(
                    form.tipo === 'grupoServico'
                      ? 'formularios.objeto.membrosServicoRotulo'
                      : 'formularios.objeto.membrosRotulo'
                  )}
                  value={form.membros}
                  onChange={set('membros')}
                  inputValue={form.membrosText}
                  onInputValueChange={set('membrosText')}
                  suggestions={sugestoesMembros}
                  allowFreeText={false}
                  loading={Boolean(form.localidade) && objetos.loading}
                  disabled={!form.localidade}
                  placeholder={t(
                    form.tipo === 'grupoServico'
                      ? 'formularios.objeto.membrosServicoPlaceholder'
                      : 'formularios.objeto.membrosPlaceholder'
                  )}
                  emptyText={t('formularios.objeto.membrosVazio')}
                  notFound={() => t('formularios.regra.naoEncontradoInventario')}
                  invalid={Boolean(errorFor('obj-membros'))}
                  aria-describedby={described('obj-membros', true)}
                />
              </FormField>
            )}
          </>
        )}
      </FormSection>

      <FormSection icon={FileText} title={t('formularios.identificacao')}>
        <FormField
          id="obj-desc"
          label={t('formularios.descricao')}
          help={<AjudaDoComentario texto={form.desc} max={MAX_COMENTARIO_OBJETO} />}
          error={errorFor('obj-desc')}
        >
          <Input
            id="obj-desc"
            value={form.desc}
            maxLength={MAX_COMENTARIO_OBJETO}
            onChange={(e) => set('desc')(e.target.value)}
            placeholder={t('formularios.comentarioPlaceholder')}
            autoComplete="off"
            className="h-10"
            aria-invalid={Boolean(errorFor('obj-desc')) || undefined}
            aria-describedby={described('obj-desc', true)}
          />
        </FormField>
        <FormField id="obj-obs" label={t('formularios.observacao')} help={t('formularios.objeto.obsAjuda')}>
          <Textarea
            id="obj-obs"
            value={form.obs}
            onChange={(e) => set('obs')(e.target.value)}
            rows={3}
            aria-describedby={described('obj-obs', true)}
          />
        </FormField>
      </FormSection>
    </div>
  );

  const barra = (
    <SubmitBar
      summary={summary}
      missing={natBloqueado ? [] : problems.map(([, text]) => text)}
      submitting={submitting}
      disabled={natBloqueado}
      width={variante === 'pagina' ? 'max-w-3xl' : 'max-w-none'}
    />
  );

  if (variante === 'painel') {
    return (
      <form id={formId} onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto bg-muted/30 p-4 sm:p-6">{secoes}</div>
        {barra}
      </form>
    );
  }

  return (
    <form id={formId} onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col">
      <PageContainer size="md">
        <PageHeader title={t('formularios.objeto.titulo')} description={t('formularios.objeto.descricao')} />
        {secoes}
      </PageContainer>
      {barra}
    </form>
  );
}
