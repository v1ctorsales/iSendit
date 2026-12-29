import { ArrowRight, FileText, Globe, Info, Loader2, MapPin, Network, ShieldCheck } from 'lucide-react';
import { AjudaDoComentario } from '@/components/forms/ajuda-do-comentario';
import { ChipsInput } from '@/components/forms/chips-input';
import { Combobox } from '@/components/forms/combobox';
import { fieldIds } from '@/components/forms/field-utils';
import { FormField, FormSection, InlineError, Realce } from '@/components/forms/form-layout';
import { InterfaceSelect } from '@/components/forms/interface-select';
import { LocalidadeFixa } from '@/components/forms/localidade-fixa';
import { LocalidadeSelect } from '@/components/forms/localidade-select';
import { SubmitBar } from '@/components/forms/submit-bar';
import { PageContainer } from '@/components/layout/page-header';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { AvisoAmbar } from '@/features/configuracoes/aviso-ambar';
import { useI18n } from '@/i18n';
import { MAX_COMENTARIO_OBJETO } from '@/lib/comentario';
import { cn } from '@/lib/utils';
import { MAX_NOME_VPN, peerNaoPublico, regrasDaVpn } from '@/lib/vpn';
import { CriptoSecao } from './cripto-secao';
import { CAMPOS, idDe } from './vpn-estado';

const FORM_ID = 'form-vpn';
const CFG = Object.fromEntries(CAMPOS.map((c) => [c.chave, c]));

/**
 * As seções do pedido de VPN e a barra de envio. `vpn`: o que `useVpnForm` devolve.
 *
 * - cabecalho: acima das seções. localidadeFixaTexto: a localidade aparece só para leitura, com esta explicação.
 * - compacto: meia tela (Pedir com IA): uma coluna, sem largura máxima. realcar: false adia o destaque dos campos.
 * - rotuloEnviar: o texto do botão (padrão "Enviar").
 */
export function VpnForm({ vpn, cabecalho, localidadeFixaTexto, compacto = false, realcar = true, rotuloEnviar }) {
  const { t } = useI18n();
  const v = (chave, vars) => t(`formularios.vpn.${chave}`, vars);
  const { form, dispatch, set, problemas, erroDe, controle, entrada, summary, submitting } = vpn;
  const { handleSubmit, localidades, semLocalidadesTexto, prefetchLocalidade, semLocalidade, desatualizado } = vpn;
  const { semVpnImportada, interfaces, objetos, nome, nomeVpn, wansOpcoes, semWan, interfacesLocais } = vpn;
  const { tunelPendente, criptoAberta, setCriptoAberta, setPeerVisto } = vpn;
  const { restrito, comNovoObjeto, pedirAbaixo, painel } = vpn;
  const realces = new Set(realcar ? form.ia.recentes.campos : []);

  const [regraOut, regraIn] = regrasDaVpn(nomeVpn || '<VPN>');
  const escolhaLocalidade = t('formularios.regra.escolhaLocalidadePrimeiro');

  const campoDeRedes = (campo) => (
    <FormField
      id={idDe(campo)}
      realce={realces.has(campo)}
      label={v(campo)}
      required
      labelFor={false}
      help={v('redesAjuda')}
      error={erroDe(campo)}
    >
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
        <PageContainer size="lg" className={compacto ? 'max-w-none lg:py-6' : undefined}>
          {cabecalho}

          <div className="grid gap-4">
            <FormSection icon={MapPin} title={t('formularios.localidade')} description={v('localidadeDescricao')}>
              {localidadeFixaTexto ? (
                <LocalidadeFixa id={idDe('localidade')} localidade={form.localidade} ajuda={localidadeFixaTexto} />
              ) : localidades.error ? (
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

            <FormSection icon={FileText} title={t('formularios.identificacao')} columns={compacto ? 1 : 2}>
              <FormField
                id={idDe('nome')}
                realce={realces.has('nome')}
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
                realce={realces.has('desc')}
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

            <div className={cn('grid gap-4', !compacto && 'lg:grid-cols-2')}>
              <FormSection icon={Network} title={v('ladoLocal')} description={v('ladoLocalDescricao')}>
                {semWan ? (
                  <AvisoAmbar>{v('semWan')}</AvisoAmbar>
                ) : (
                  <FormField
                    id={idDe('wan')}
                    realce={realces.has('wan')}
                    label={v('wan')}
                    required
                    help={v('wanAjuda')}
                    error={erroDe('wan')}
                  >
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
                    realce={realces.has('interfaceLocal')}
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
                <FormField
                  id={idDe('peer')}
                  realce={realces.has('peer')}
                  label={v('peer')}
                  required
                  error={erroDe('peer')}
                >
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
              compacto={compacto}
              realces={realces}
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
                  <Label htmlFor={idDe('gerarRegras')}>
                    {v('regras.gerar')}
                    <Realce ativo={realces.has('gerarRegras')} />
                  </Label>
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
                    realce={realces.has('servicos')}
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
          width={compacto ? 'max-w-none' : undefined}
          label={rotuloEnviar}
        />
      </form>
      {painel}
    </>
  );
}
