import { FileText, Loader2, MapPin } from 'lucide-react';
import { AjudaDoComentario } from '@/components/forms/ajuda-do-comentario';
import { ChipsInput } from '@/components/forms/chips-input';
import { FormField, FormSection, InlineError, Realce } from '@/components/forms/form-layout';
import { LocalidadeFixa } from '@/components/forms/localidade-fixa';
import { LocalidadeSelect } from '@/components/forms/localidade-select';
import { SubmitBar } from '@/components/forms/submit-bar';
import { PageContainer } from '@/components/layout/page-header';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { AvisoAmbar } from '@/features/configuracoes/aviso-ambar';
import { useI18n } from '@/i18n';
import { MAX_COMENTARIO_OBJETO } from '@/lib/comentario';
import { prefixToMask } from '@/lib/net';
import { cn } from '@/lib/utils';
import { PoolCampos, VipCampos } from './nat-campos';
import { GRUPOS_DE_TIPO, macDoChip, MAX_MACS, MAX_NOME_OBJETO } from './objeto-estado';
import { ServicoLinhas } from './servico-linhas';

/** Tipo do serviço (ajuste da T0): 'portas' = linhas TCP/UDP/SCTP; ICMP e IP com os campos próprios. */
const TIPOS_SERVICO = ['portas', 'ICMP', 'IP'];

// /32 → /1, como o seletor antigo (/0 pode ser digitado como 0.0.0.0/0).
const MASCARAS = Array.from({ length: 32 }, (_, i) => 32 - i).map((n) => ({
  value: `/${n}`,
  label: `/${n}`,
  mask: prefixToMask(n),
}));

/**
 * As seções do formulário de objeto (os 8 tipos) e a barra de envio. `objeto`: o que `useObjetoForm` devolve. É o mesmo na
 * página Enviar objeto, no painel Novo objeto da regra e em Pedir com IA.
 *
 * - cabecalho: acima das seções (só na página).
 * - localidadeFixaTexto: a localidade aparece só para leitura, com esta explicação.
 * - variante: 'pagina' (barra de envio presa ao rodapé) | 'painel' (só o conteúdo, com a barra no fim do painel).
 * - compacto: meia tela (Pedir com IA): uma coluna, sem largura máxima. realcar: false adia o destaque dos campos.
 * - rotuloEnviar: o texto do botão (padrão "Enviar").
 */
export function ObjetoForm({
  objeto,
  formId = 'form-objeto',
  cabecalho,
  localidadeFixaTexto,
  variante = 'pagina',
  compacto = false,
  realcar = true,
  rotuloEnviar,
}) {
  const { t } = useI18n();
  const { form, dispatch, set, touch, problems, errorFor, described, summary, submitting, handleSubmit } = objeto;
  const { tipo, ehGrupo, endereco, localidades, semLocalidadesTexto, prefetchLocalidade } = objeto;
  const { objetos, sugestoesMembros, nome, situacaoNat, natBloqueado, interfaces, interfacesDoVip } = objeto;
  const titulo = (valor) => t(`formularios.objeto.titulos.${valor}`);
  const realces = new Set(realcar ? form.ia.recentes.campos : []);

  const secoes = (
    <div className="grid gap-4">
      <FormSection icon={MapPin} title={t('formularios.objeto.tipoELocalidade')}>
        <fieldset className="grid gap-3">
          <legend className="mb-2 text-sm font-medium">{t('formularios.objeto.tipo')}</legend>
          {/* Três grupos (endereços na linha de cima; serviços e NAT embaixo), uma escolha só: os grupos sem o tipo atual
              ficam sem item marcado. */}
          <div className={cn('grid gap-3', !compacto && 'sm:grid-cols-2')}>
            {GRUPOS_DE_TIPO.map((grupo) => (
              <div
                key={grupo.chave}
                className={cn('grid content-start gap-1.5', grupo.tipos.length === 4 && !compacto && 'sm:col-span-2')}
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
                  className={cn(
                    'grid w-full',
                    grupo.tipos.length === 4 && !compacto ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'
                  )}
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

        {localidadeFixaTexto ? (
          <LocalidadeFixa id="obj-localidade" localidade={form.localidade} ajuda={localidadeFixaTexto} />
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
          realce={realces.has('nomeObj')}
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
              realce={realces.has('ip')}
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
            realce={realces.has('fqdn')}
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
            realce={realces.has('macs')}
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
                <Realce ativo={realces.has('tipoServico') || realces.has('linhasServico')} />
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

            {form.tipoServico === 'portas' && (
              <ServicoLinhas
                linhas={form.linhasServico}
                onChange={set('linhasServico')}
                errorFor={errorFor}
                touch={touch}
                described={described}
                compacto={compacto}
              />
            )}

            {form.tipoServico === 'ICMP' && (
              <FormField
                id="obj-icmp-tipo"
                realce={realces.has('icmpTipo')}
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
                realce={realces.has('protocoloNumero')}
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
              compacto={compacto}
              realces={realces}
            />
          ))}

        {form.tipo === 'ippool' && (
          <PoolCampos
            pool={form.ippool}
            onChange={set('ippool')}
            errorFor={errorFor}
            touch={touch}
            described={described}
            compacto={compacto}
            realces={realces}
          />
        )}

        {ehGrupo && (
          <>
            {form.localidade && objetos.error ? (
              <InlineError message={objetos.error} onRetry={objetos.reload} />
            ) : (
              <FormField
                id="obj-membros"
                realce={realces.has('membros')}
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
          realce={realces.has('desc')}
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
      width={variante === 'pagina' && !compacto ? 'max-w-3xl' : 'max-w-none'}
      label={rotuloEnviar}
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
      <PageContainer size="md" className={compacto ? 'max-w-none lg:py-6' : undefined}>
        {cabecalho}
        {secoes}
      </PageContainer>
      {barra}
    </form>
  );
}
