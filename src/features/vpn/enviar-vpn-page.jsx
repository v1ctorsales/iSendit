import { useMemo, useReducer, useState } from 'react';
import { ArrowRight, FileText, Globe, Info, Loader2, MapPin, Network, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { AjudaDoComentario } from '@/components/forms/ajuda-do-comentario';
import { ChipsInput } from '@/components/forms/chips-input';
import { Combobox } from '@/components/forms/combobox';
import { fieldIds, focusField } from '@/components/forms/field-utils';
import { FormField, FormSection, InlineError } from '@/components/forms/form-layout';
import { InterfaceSelect } from '@/components/forms/interface-select';
import { LocalidadeSelect } from '@/components/forms/localidade-select';
import { SubmitBar } from '@/components/forms/submit-bar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { AvisoAmbar } from '@/features/configuracoes/aviso-ambar';
import { useSemLocalidadesTexto } from '@/features/conta/queries';
import {
  useInterfacesCadastradas,
  useInventarioStatus,
  useLocalidades,
  useObjetos,
  usePrefetchLocalidade,
} from '@/features/rede/hooks';
import { useCamposDoInventario } from '@/features/regras/campos-do-inventario';
import { motivoNaoCabeNaVpn, resultadoDoPainel, selecionarNoCampo } from '@/features/regras/novo-objeto';
import { useCriarVpn } from '@/features/tarefas/mutations';
import { useVerificarNome } from '@/features/tarefas/queries';
import { useI18n } from '@/i18n';
import { MAX_COMENTARIO_OBJETO } from '@/lib/comentario';
import { sugestoesDoCampo } from '@/lib/inventario';
import { splitAlias } from '@/lib/interfaces';
import {
  camposDoErro,
  CAMPOS_DE_CRIPTO,
  CRIPTO_INICIAL,
  DA_LOCALIDADE,
  descricaoDaWan,
  MAX_NOME_VPN,
  mudarCripto,
  NOME_VPN,
  payloadDaVpn,
  peerNaoPublico,
  problemasDaVpn,
  regrasDaVpn,
  resumoDaCripto,
  servicosDoForm,
  VPN_INICIAL,
  wansDaLocalidade,
} from '@/lib/vpn';
import { CriptoSecao } from './cripto-secao';

const FORM_ID = 'form-vpn';
/** Id do controle de cada campo (o mesmo nome do payload). */
const idDe = (campo) => `vpn-${campo}`;

/** Campos de chips (ver useCamposDoInventario). */
const CAMPOS = [
  { chave: 'redesLocais', id: idDe('redesLocais'), campo: 'redeVpn', pedir: 'ip' },
  { chave: 'redesRemotas', id: idDe('redesRemotas'), campo: 'redeVpn', pedir: 'ip' },
  { chave: 'servicos', id: idDe('servicos'), campo: 'servico', pedir: 'servico' },
];
const CFG = Object.fromEntries(CAMPOS.map((c) => [c.chave, c]));

function reducer(state, event) {
  switch (event.type) {
    case 'set':
      return { ...state, [event.field]: event.value };
    case 'cripto':
      return mudarCripto(state, event.field, event.value);
    case 'criptoPadrao':
      return { ...state, ...CRIPTO_INICIAL };
    case 'localidade':
      if (event.value === state.localidade) return state;
      return { ...state, ...DA_LOCALIDADE, localidade: event.value };
    case 'adicionarObjeto':
      // Serviços ainda no padrão (null): o serviço pedido entra no lugar do ALL, que o tornaria inútil.
      return selecionarNoCampo({ ...state, [event.chave]: state[event.chave] ?? [] }, event.chave, event.nome);
    case 'reset':
      return { ...VPN_INICIAL, localidade: state.localidade };
    default:
      return state;
  }
}

/**
 * Pedido de VPN IPsec site-to-site (T2, só o cliente). Regras em src/lib/vpn.js; o servidor confere tudo de novo. Não há
 * campo de chave pré-compartilhada: quem copia o script a informa no navegador.
 */
export function EnviarVpnPage() {
  const { t } = useI18n();
  const v = (chave, vars) => t(`formularios.vpn.${chave}`, vars);
  const [estado, dispatchForm] = useReducer(reducer, VPN_INICIAL);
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
    const { cabe } = resultadoDoPainel(contexto, enviado, objetos.data);
    if (cabe) dispatch({ type: 'adicionarObjeto', chave: contexto.chave, nome: enviado.nome });
    const numero = enviado.resposta?.numero;
    const titulo = numero ? t('formularios.novoObjeto.enviadoNumero', { numero }) : t('formularios.novoObjeto.enviado');
    toast.success(titulo, {
      description: cabe
        ? `${t(`formularios.objeto.titulos.${enviado.formType}`)} ${enviado.nome}`
        : v(`naoCabe.${motivoNaoCabeNaVpn(contexto, enviado.formType)}`),
      duration: cabe ? undefined : 8000,
    });
  };
  const { lists, rejeitados, restrito, comNovoObjeto, pedirAbaixo, painel } = useCamposDoInventario({
    campos: CAMPOS,
    form,
    set,
    objetos,
    tela: 'vpn',
    onCriado: onObjetoCriado,
    dicaPendente: v('pendente'),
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
      const r = await criarVpn(payloadDaVpn(form, lists));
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
      dispatch({ type: 'reset' });
      setShowErrors(false);
      setCriptoAberta(false);
    } catch (err) {
      toast.error(err.message || t('app.erros.enviarVpn'));
      const campos = camposDoErro(err);
      if (campos.length) {
        setErrosDoServidor(Object.fromEntries(campos.map((c) => [c, err.message])));
        irPara(campos[0]);
      }
      // 404: a localidade deixou de ser desta Filha. Limpa só o que é dela.
      if (err.status === 404) dispatch({ type: 'localidade', value: '' });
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

  const [regraOut, regraIn] = regrasDaVpn(nomeVpn || '<VPN>');
  const escolhaLocalidade = t('formularios.regra.escolhaLocalidadePrimeiro');

  const campoDeRedes = (campo) => (
    <FormField id={idDe(campo)} label={v(campo)} required labelFor={false} help={v('redesAjuda')} error={erroDe(campo)}>
      {comNovoObjeto(
        CFG[campo],
        <ChipsInput
          {...restrito(CFG[campo])}
          label={v(campo)}
          placeholder={v('redesPlaceholder')}
          {...controle(campo, true)}
        />
      )}
      {pedirAbaixo(CFG[campo])}
    </FormField>
  );

  return (
    <>
      <form id={FORM_ID} onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col">
        <PageContainer size="lg">
          <PageHeader title={v('titulo')} description={v('descricao')} />

          <div className="grid gap-4">
            <FormSection icon={MapPin} title={t('formularios.localidade')} description={v('localidadeDescricao')}>
              {localidades.error ? (
                <InlineError message={localidades.error} onRetry={localidades.reload} />
              ) : (
                <FormField
                  id={idDe('localidade')}
                  label={t('formularios.localidade')}
                  required
                  error={erroDe('localidade')}
                  help={!localidades.loading && !localidades.data.length ? semLocalidadesTexto : undefined}
                  className="sm:max-w-md"
                >
                  <LocalidadeSelect
                    id={idDe('localidade')}
                    localidades={localidades.data}
                    loading={localidades.loading}
                    value={form.localidade}
                    onChange={(value) => dispatch({ type: 'localidade', value })}
                    onHighlight={prefetchLocalidade}
                    {...controle('localidade')}
                  />
                </FormField>
              )}
              {desatualizado && <AvisoAmbar>{v('inventarioDesatualizado')}</AvisoAmbar>}
              {semVpnImportada && <AvisoAmbar>{v('semVpnImportada')}</AvisoAmbar>}
              {!semLocalidade && interfaces.error && (
                <InlineError message={interfaces.error} onRetry={interfaces.reload} />
              )}
              {!semLocalidade && objetos.error && (
                <InlineError
                  message={t('formularios.regra.erroObjetos', { erro: objetos.error })}
                  onRetry={objetos.reload}
                />
              )}
            </FormSection>

            <FormSection icon={FileText} title={t('formularios.identificacao')} columns={2}>
              <FormField
                id={idDe('nome')}
                label={v('nome')}
                required
                help={
                  <span className="flex items-start justify-between gap-2">
                    {nome.verificando ? (
                      <span className="flex items-center gap-1">
                        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                        {v('verificandoNome')}
                      </span>
                    ) : (
                      <span>{v('nomeAjuda')}</span>
                    )}
                    <span aria-hidden="true" className="tabular-nums">
                      {form.nome.length}/{MAX_NOME_VPN}
                    </span>
                  </span>
                }
                error={erroDe('nome')}
              >
                <Input
                  id={idDe('nome')}
                  value={form.nome}
                  maxLength={MAX_NOME_VPN}
                  onChange={(e) => set('nome')(e.target.value)}
                  placeholder={v('nomePlaceholder')}
                  autoComplete="off"
                  spellCheck={false}
                  className="h-10"
                  {...entrada('nome', true)}
                />
              </FormField>
              <FormField
                id={idDe('desc')}
                label={t('formularios.descricao')}
                help={<AjudaDoComentario texto={form.desc} max={MAX_COMENTARIO_OBJETO} />}
                error={erroDe('desc')}
              >
                <Input
                  id={idDe('desc')}
                  value={form.desc}
                  maxLength={MAX_COMENTARIO_OBJETO}
                  onChange={(e) => set('desc')(e.target.value)}
                  placeholder={t('formularios.comentarioPlaceholder')}
                  autoComplete="off"
                  className="h-10"
                  {...entrada('desc', true)}
                />
              </FormField>
            </FormSection>

            <div className="grid gap-4 lg:grid-cols-2">
              <FormSection icon={Network} title={v('ladoLocal')} description={v('ladoLocalDescricao')}>
                {semWan ? (
                  <AvisoAmbar>{v('semWan')}</AvisoAmbar>
                ) : (
                  <FormField id={idDe('wan')} label={v('wan')} required help={v('wanAjuda')} error={erroDe('wan')}>
                    <Combobox
                      id={idDe('wan')}
                      value={form.wan}
                      onChange={set('wan')}
                      options={wansOpcoes}
                      placeholder={semLocalidade ? escolhaLocalidade : v('wanPlaceholder')}
                      searchPlaceholder={t('formularios.seletores.buscarInterface')}
                      emptyText={t('formularios.seletores.nenhumaInterface')}
                      loading={!semLocalidade && interfaces.loading}
                      disabled={semLocalidade}
                      {...controle('wan', true)}
                    />
                  </FormField>
                )}
                {campoDeRedes('redesLocais')}
                {form.gerarRegras && (
                  <FormField
                    id={idDe('interfaceLocal')}
                    label={v('interfaceLocal')}
                    required
                    help={tunelPendente ? v('pendente') : v('interfaceLocalAjuda')}
                    error={erroDe('interfaceLocal')}
                  >
                    <InterfaceSelect
                      id={idDe('interfaceLocal')}
                      interfaces={interfacesLocais}
                      dicaPendente={v('pendente')}
                      loading={!semLocalidade && interfaces.loading}
                      disabled={semLocalidade}
                      placeholder={semLocalidade ? escolhaLocalidade : t('formularios.seletores.interface')}
                      emptyText={t('formularios.regra.naoEncontradoInventario')}
                      value={form.interfaceLocal}
                      onChange={set('interfaceLocal')}
                      {...controle('interfaceLocal', true)}
                    />
                  </FormField>
                )}
              </FormSection>

              <FormSection icon={Globe} title={v('ladoRemoto')} description={v('ladoRemotoDescricao')}>
                <FormField id={idDe('peer')} label={v('peer')} required error={erroDe('peer')}>
                  <Input
                    id={idDe('peer')}
                    value={form.peer}
                    maxLength={15}
                    onChange={(e) => {
                      setPeerVisto(false);
                      set('peer')(e.target.value);
                    }}
                    onBlur={() => setPeerVisto(true)}
                    placeholder="203.0.113.10"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    className="h-10 font-mono"
                    {...entrada('peer')}
                  />
                  {!erroDe('peer') && peerNaoPublico(form.peer) && <AvisoAmbar>{v('peerNaoPublico')}</AvisoAmbar>}
                </FormField>
                {campoDeRedes('redesRemotas')}
              </FormSection>
            </div>

            <CriptoSecao
              form={form}
              onChange={(field, value) => dispatch({ type: 'cripto', field, value })}
              onPadrao={() => dispatch({ type: 'criptoPadrao' })}
              aberta={criptoAberta}
              onAberta={setCriptoAberta}
              erroDe={erroDe}
            />

            <p className="flex items-start gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0">{v('semChave')}</span>
            </p>

            <FormSection icon={ShieldCheck} title={v('regras.titulo')}>
              <div className="flex items-start gap-3">
                <Switch
                  id={idDe('gerarRegras')}
                  checked={form.gerarRegras}
                  onCheckedChange={set('gerarRegras')}
                  aria-describedby={`${idDe('gerarRegras')}-ajuda`}
                />
                <div className="grid gap-1">
                  <Label htmlFor={idDe('gerarRegras')}>{v('regras.gerar')}</Label>
                  <p id={`${idDe('gerarRegras')}-ajuda`} className="text-xs text-muted-foreground">
                    {v('regras.gerarAjuda')}
                  </p>
                </div>
              </div>
              {form.gerarRegras && (
                <>
                  <div className="grid gap-1 text-sm">
                    <span className="text-muted-foreground">{v('regras.nomes')}</span>
                    <ul className="grid gap-1">
                      {[
                        [regraOut, v('redesLocais'), v('redesRemotas')],
                        [regraIn, v('redesRemotas'), v('redesLocais')],
                      ].map(([regra, de, para]) => (
                        <li key={regra} className="flex flex-wrap items-center gap-x-2">
                          <span className="font-mono [overflow-wrap:anywhere]">{regra}</span>
                          <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            {de} <ArrowRight className="size-3" aria-hidden="true" /> {para}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <FormField
                    id={idDe('servicos')}
                    label={v('regras.servicos')}
                    required
                    labelFor={false}
                    help={v('regras.servicosAjuda')}
                    error={erroDe('servicos')}
                  >
                    {comNovoObjeto(
                      CFG.servicos,
                      <ChipsInput
                        {...restrito(CFG.servicos)}
                        label={v('regras.servicos')}
                        placeholder={t('formularios.regra.portasPlaceholder')}
                        {...controle('servicos', true)}
                      />
                    )}
                    {pedirAbaixo(CFG.servicos)}
                  </FormField>
                </>
              )}
            </FormSection>

            <FormSection icon={FileText} title={t('formularios.observacao')}>
              <FormField id={idDe('obs')} label={t('formularios.observacao')} help={v('obsAjuda')}>
                <Textarea
                  id={idDe('obs')}
                  value={form.obs}
                  onChange={(e) => set('obs')(e.target.value)}
                  placeholder={v('obsPlaceholder')}
                  rows={3}
                  aria-describedby={fieldIds(idDe('obs'), { help: true })}
                />
              </FormField>
            </FormSection>
          </div>
        </PageContainer>

        <SubmitBar
          summary={summary}
          missing={desatualizado || semWan ? [] : problemas.map((p) => v(`faltam.${p.campo}`))}
          submitting={submitting}
          disabled={desatualizado || semWan}
        />
      </form>
      {painel}
    </>
  );
}
