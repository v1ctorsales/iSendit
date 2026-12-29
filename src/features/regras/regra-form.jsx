import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Ban,
  Check,
  FileText,
  Loader2,
  MapPin,
  Network,
  ShieldCheck,
} from 'lucide-react';
import { AjudaDoComentario } from '@/components/forms/ajuda-do-comentario';
import { ChipsInput } from '@/components/forms/chips-input';
import { fieldIds } from '@/components/forms/field-utils';
import { FormField, FormSection, Realce } from '@/components/forms/form-layout';
import { InterfaceSelect } from '@/components/forms/interface-select';
import { CampoLocalidade } from '@/components/forms/campo-localidade';
import { LocalidadeFixa } from '@/components/forms/localidade-fixa';
import { SubmitBar } from '@/components/forms/submit-bar';
import { PageContainer } from '@/components/layout/page-header';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useI18n } from '@/i18n';
import { MAX_COMENTARIO_REGRA } from '@/lib/comentario';
import { infoLegivel } from '@/lib/inventario';
import { cn } from '@/lib/utils';
import { NatSecao } from './nat-secao';
import { PerfisSecao } from './perfis-secao';
import { avisoDaInterface, CAMPO_POOL, CAMPOS, ID_NAT_POOL, MAX_NOME_POLICY } from './regra-estado';

const FORM_ID = 'form-regra';
const cfg = Object.fromEntries(CAMPOS.map((c) => [c.chave, c]));

/**
 * As seções do formulário de regra e a barra de envio. `regra`: o que `useRegraForm` devolve.
 *
 * - cabecalho: acima das seções. localidadeFixaTexto: a localidade aparece só para leitura, com esta explicação.
 * - compacto: meia tela (Pedir com IA): uma coluna, sem largura máxima. realcar: false adia o destaque dos campos.
 * - rotuloEnviar: o texto do botão (padrão "Enviar").
 */
export function RegraForm({ regra, cabecalho, localidadeFixaTexto, compacto = false, realcar = true, rotuloEnviar }) {
  const { t } = useI18n();
  const { form, dispatch, set, missing, missingIds, showErrors, summary, submitting, handleSubmit } = regra;
  const { semLocalidade, desatualizado, interfaces, objetos, objetosLoading } = regra;
  const { nome, nomeErro, comentarioErro, errorFor, erroDoCampo, erroDestino, ajudaDaInterface } = regra;
  const { vipsDoDestino, vipsErrados, situacaoPerfis, errosPerfis, situacaoNat, pools } = regra;
  const { restrito, comNovoObjeto, pedirAbaixo, painel } = regra;

  const ifPlaceholder = t(
    semLocalidade ? 'formularios.regra.escolhaLocalidadePrimeiro' : 'formularios.seletores.interface'
  );
  // Pedir com IA (025): os campos recém-preenchidos e o aviso da interface que sai para a internet.
  const realces = new Set(realcar ? form.ia.recentes.campos : []);
  const avisoDe = (campo) => {
    const aviso = avisoDaInterface(form, campo);
    return aviso && { ...aviso, texto: t(`formularios.regra.conferirInterface.${campo}`) };
  };

  return (
    <>
      <form id={FORM_ID} onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col">
        <PageContainer size="lg" className={compacto ? 'max-w-none lg:py-6' : undefined}>
          {cabecalho}

          <div className="grid gap-4">
            {/* 1. Localidade */}
            <FormSection
              icon={MapPin}
              title={t('formularios.localidade')}
              description={localidadeFixaTexto ? undefined : t('formularios.regra.localidadeDescricao')}
            >
              {localidadeFixaTexto ? (
                <LocalidadeFixa id="regra-localidade" localidade={form.localidade} ajuda={localidadeFixaTexto} />
              ) : (
                <CampoLocalidade
                  id="regra-localidade"
                  rede={regra}
                  onChange={(value) => dispatch({ type: 'localidade', value })}
                  erro={errorFor('regra-localidade', t('formularios.escolhaLocalidade'))}
                />
              )}
            </FormSection>

            {/* 2 e 3. Origem e Destino: lado a lado a partir de lg */}
            <div className={cn('grid gap-4', !compacto && 'lg:grid-cols-2')}>
              <FormSection
                icon={ArrowUpFromLine}
                title={t('formularios.regra.origem')}
                description={t('formularios.regra.origemDescricao')}
              >
                <FormField
                  id="regra-if-origem"
                  label={t('formularios.regra.interface')}
                  required
                  realce={realces.has('interfaceOrigem')}
                  aviso={avisoDe('interfaceOrigem')}
                  help={ajudaDaInterface(form.interfaceOrigem)}
                  error={errorFor('regra-if-origem', t('formularios.regra.escolhaIfOrigem'))}
                >
                  <InterfaceSelect
                    id="regra-if-origem"
                    interfaces={interfaces.data}
                    loading={Boolean(form.localidade) && interfaces.loading}
                    disabled={semLocalidade}
                    placeholder={ifPlaceholder}
                    emptyText={t('formularios.regra.naoEncontradoInventario')}
                    value={form.interfaceOrigem}
                    onChange={set('interfaceOrigem')}
                    invalid={missingIds.has('regra-if-origem') && showErrors}
                    aria-describedby={fieldIds('regra-if-origem', {
                      aviso: avisoDe('interfaceOrigem'),
                      help: ajudaDaInterface(form.interfaceOrigem),
                      error: errorFor('regra-if-origem', true),
                    })}
                  />
                </FormField>
                <FormField
                  id="regra-obj-origem"
                  label={t('formularios.regra.objetos')}
                  realce={realces.has('origem')}
                  required
                  labelFor={false}
                  help={t('formularios.regra.objetosAjuda')}
                  error={erroDoCampo('regra-obj-origem', t('formularios.regra.informeObjOrigem'))}
                >
                  {comNovoObjeto(
                    cfg.origem,
                    <ChipsInput
                      {...restrito(cfg.origem)}
                      label={t('formularios.regra.objetosOrigem')}
                      placeholder={t('formularios.regra.objetosOrigemPlaceholder')}
                      invalid={missingIds.has('regra-obj-origem') && showErrors}
                      aria-describedby={fieldIds('regra-obj-origem', {
                        help: true,
                        error: errorFor('regra-obj-origem', true),
                      })}
                    />
                  )}
                  {pedirAbaixo(cfg.origem)}
                </FormField>
                <FormField
                  id="regra-users"
                  label={t('formularios.regra.usuarios')}
                  realce={realces.has('users')}
                  labelFor={false}
                  help={t('formularios.regra.usuariosAjuda')}
                  error={erroDoCampo('regra-users')}
                >
                  <ChipsInput
                    {...restrito(cfg.users)}
                    label={t('formularios.regra.usuarios')}
                    placeholder={t('formularios.regra.usuariosPlaceholder')}
                    invalid={missingIds.has('regra-users') && showErrors}
                    aria-describedby={fieldIds('regra-users', { help: true, error: errorFor('regra-users', true) })}
                  />
                </FormField>
                <FormField
                  id="regra-grupos"
                  label={t('formularios.regra.grupos')}
                  realce={realces.has('grupos')}
                  labelFor={false}
                  help={t('formularios.regra.gruposAjuda')}
                  error={erroDoCampo('regra-grupos')}
                >
                  <ChipsInput
                    {...restrito(cfg.grupos)}
                    label={t('formularios.regra.grupos')}
                    placeholder={t('formularios.regra.gruposPlaceholder')}
                    invalid={missingIds.has('regra-grupos') && showErrors}
                    aria-describedby={fieldIds('regra-grupos', { help: true, error: errorFor('regra-grupos', true) })}
                  />
                </FormField>
              </FormSection>

              <FormSection
                icon={ArrowDownToLine}
                title={t('formularios.regra.destino')}
                description={t('formularios.regra.destinoDescricao')}
              >
                <FormField
                  id="regra-if-destino"
                  label={t('formularios.regra.interface')}
                  required
                  realce={realces.has('interfaceDestino')}
                  aviso={avisoDe('interfaceDestino')}
                  help={ajudaDaInterface(form.interfaceDestino)}
                  error={errorFor('regra-if-destino', t('formularios.regra.escolhaIfDestino'))}
                >
                  <InterfaceSelect
                    id="regra-if-destino"
                    interfaces={interfaces.data}
                    loading={Boolean(form.localidade) && interfaces.loading}
                    disabled={semLocalidade}
                    placeholder={ifPlaceholder}
                    emptyText={t('formularios.regra.naoEncontradoInventario')}
                    value={form.interfaceDestino}
                    onChange={set('interfaceDestino')}
                    invalid={missingIds.has('regra-if-destino') && showErrors}
                    aria-describedby={fieldIds('regra-if-destino', {
                      aviso: avisoDe('interfaceDestino'),
                      help: ajudaDaInterface(form.interfaceDestino),
                      error: errorFor('regra-if-destino', true),
                    })}
                  />
                </FormField>
                <FormField
                  id="regra-obj-destino"
                  label={t('formularios.regra.objetos')}
                  realce={realces.has('destino')}
                  required
                  labelFor={false}
                  help={t('formularios.regra.semMac')}
                  error={erroDestino}
                >
                  {comNovoObjeto(
                    cfg.destino,
                    <ChipsInput
                      {...restrito(cfg.destino)}
                      label={t('formularios.regra.objetosDestino')}
                      placeholder={t('formularios.regra.objetosDestinoPlaceholder')}
                      invalid={Boolean(erroDestino)}
                      aria-describedby={fieldIds('regra-obj-destino', { help: true, error: erroDestino })}
                    />
                  )}
                  {/* 023: para onde cada VIP escolhido traduz (o que não serve para a origem, em vermelho). */}
                  {vipsDoDestino.length > 0 && (
                    <ul className="grid gap-1 text-xs text-muted-foreground">
                      {vipsDoDestino.map((v) => (
                        <li
                          key={v.nome}
                          className={cn(
                            '[overflow-wrap:anywhere]',
                            vipsErrados.some((e) => e.nome === v.nome) && 'text-destructive'
                          )}
                        >
                          <span className="font-medium">{v.nome}</span>:{' '}
                          <span className="font-mono">{infoLegivel(v) ?? '?'}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {pedirAbaixo(cfg.destino)}
                </FormField>
              </FormSection>
            </div>

            {/* 4. Serviço */}
            <FormSection
              icon={Network}
              title={t('formularios.regra.servico')}
              description={t('formularios.regra.servicoDescricao')}
            >
              <FormField
                id="regra-portas"
                label={t('formularios.regra.portas')}
                realce={realces.has('portas')}
                required
                labelFor={false}
                help={t('formularios.regra.portasAjuda')}
                error={erroDoCampo('regra-portas', t('formularios.regra.informePortas'))}
              >
                {comNovoObjeto(
                  cfg.portas,
                  <ChipsInput
                    {...restrito(cfg.portas)}
                    label={t('formularios.regra.portasRotulo')}
                    placeholder={t('formularios.regra.portasPlaceholder')}
                    invalid={missingIds.has('regra-portas') && showErrors}
                    aria-describedby={fieldIds('regra-portas', { help: true, error: errorFor('regra-portas', true) })}
                  />
                )}
                {pedirAbaixo(cfg.portas)}
              </FormField>
            </FormSection>

            {/* 4b. Perfis de segurança (T1): opcional, desligada por padrão. */}
            <PerfisSecao
              perfis={form.perfis}
              onChange={set('perfis')}
              objetos={objetos.data}
              objetosLoading={objetosLoading}
              situacao={situacaoPerfis}
              action={form.action}
              semLocalidade={semLocalidade}
              erros={errosPerfis}
            />

            {/* 5. Ação */}
            <FormSection icon={ShieldCheck} title={t('formularios.regra.acao')}>
              {/* Ação sozinha no topo; embaixo, os dois interruptores num grid (2 colunas no desktop, 1 no celular). */}
              <div className="grid gap-2">
                <Label id="regra-acao-label">
                  {t('formularios.regra.acao')}
                  <Realce ativo={realces.has('action')} />
                </Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  aria-labelledby="regra-acao-label"
                  value={form.action}
                  // Ignora o clique que "desmarcaria" o item ativo: sempre há uma ação.
                  onValueChange={(value) => value && set('action')(value)}
                  className="w-full sm:w-auto sm:justify-self-start"
                >
                  <ToggleGroupItem
                    value="accept"
                    className="h-10 flex-1 gap-2 px-4 data-[state=on]:border-emerald-600/40 data-[state=on]:bg-emerald-600/10 data-[state=on]:text-emerald-700 dark:data-[state=on]:text-emerald-400"
                  >
                    <Check aria-hidden="true" /> {t('formularios.regra.permitir')}
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="deny"
                    className="h-10 flex-1 gap-2 px-4 data-[state=on]:border-destructive/40 data-[state=on]:bg-destructive/10 data-[state=on]:text-destructive"
                  >
                    <Ban aria-hidden="true" /> {t('formularios.regra.negar')}
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {/* Log e status: sempre explícitos no script (set logtraffic e set status). */}
                <div className="flex items-start gap-3">
                  <Switch
                    id="regra-log"
                    checked={form.logTodo}
                    onCheckedChange={set('logTodo')}
                    aria-describedby="regra-log-ajuda"
                  />
                  <div className="grid gap-1">
                    <Label htmlFor="regra-log">
                      {t('formularios.regra.logTodo')}
                      <Realce ativo={realces.has('logTodo')} />
                    </Label>
                    <p id="regra-log-ajuda" className="text-xs text-muted-foreground">
                      {t('formularios.regra.logTodoAjuda')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Switch
                    id="regra-habilitada"
                    checked={form.habilitada}
                    onCheckedChange={set('habilitada')}
                    aria-describedby="regra-habilitada-ajuda"
                  />
                  <div className="grid gap-1">
                    <Label htmlFor="regra-habilitada">{t('formularios.regra.habilitada')}</Label>
                    <p id="regra-habilitada-ajuda" className="text-xs text-muted-foreground">
                      {t('formularios.regra.habilitadaAjuda')}
                    </p>
                  </div>
                </div>
              </div>
            </FormSection>

            {/* 5b. NAT (023): só com Permitir. */}
            {form.action === 'accept' && (
              <NatSecao
                opcao={form.natOpcao}
                onOpcao={set('natOpcao')}
                pool={form.natPool}
                onPool={set('natPool')}
                pools={pools}
                loading={objetosLoading}
                situacao={situacaoNat}
                erroPool={errorFor(ID_NAT_POOL, t('formularios.regra.nat.informePool'))}
                comNovoObjeto={(controle) => comNovoObjeto(CAMPO_POOL, controle)}
                compacto={compacto}
              />
            )}

            {/* 6. Identificação */}
            <FormSection icon={FileText} title={t('formularios.identificacao')} columns={2}>
              <FormField
                id="regra-nome"
                label={t('formularios.regra.nome')}
                required
                // Nome único (T0 fase 2): verificado enquanto digita (300 ms depois da última tecla).
                help={
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1">
                      {nome.verificando && (
                        <>
                          <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                          {t('formularios.regra.verificandoNome')}
                        </>
                      )}
                    </span>
                    <span aria-hidden="true" className="tabular-nums">
                      {form.nomeRegra.length}/{MAX_NOME_POLICY}
                    </span>
                  </span>
                }
                error={nomeErro}
              >
                <Input
                  id="regra-nome"
                  value={form.nomeRegra}
                  maxLength={MAX_NOME_POLICY}
                  onChange={(e) => set('nomeRegra')(e.target.value)}
                  placeholder={t('formularios.regra.nomePlaceholder')}
                  autoComplete="off"
                  className="h-10"
                  aria-invalid={Boolean(nomeErro) || undefined}
                  aria-describedby={fieldIds('regra-nome', { help: true, error: nomeErro })}
                />
              </FormField>
              <FormField
                id="regra-desc"
                label={t('formularios.descricao')}
                realce={realces.has('desc')}
                help={<AjudaDoComentario texto={form.desc} max={MAX_COMENTARIO_REGRA} />}
                error={comentarioErro}
              >
                <Input
                  id="regra-desc"
                  value={form.desc}
                  maxLength={MAX_COMENTARIO_REGRA}
                  onChange={(e) => set('desc')(e.target.value)}
                  placeholder={t('formularios.comentarioPlaceholder')}
                  autoComplete="off"
                  className="h-10"
                  aria-invalid={Boolean(comentarioErro) || undefined}
                  aria-describedby={fieldIds('regra-desc', { help: true, error: comentarioErro })}
                />
              </FormField>
              <FormField
                id="regra-obs"
                label={t('formularios.observacao')}
                help={t('formularios.regra.obsAjuda')}
                className="sm:col-span-2"
              >
                <Textarea
                  id="regra-obs"
                  value={form.obs}
                  onChange={(e) => set('obs')(e.target.value)}
                  placeholder={t('formularios.regra.obsPlaceholder')}
                  rows={3}
                  aria-describedby={fieldIds('regra-obs', { help: true })}
                />
              </FormField>
            </FormSection>
          </div>
        </PageContainer>

        <SubmitBar
          summary={desatualizado ? t('formularios.regra.inventarioDesatualizadoCurto') : summary}
          missing={desatualizado ? [] : missing.map(([, chave]) => t(chave))}
          submitting={submitting}
          disabled={desatualizado}
          label={rotuloEnviar}
          width={compacto ? 'max-w-none' : undefined}
        />
      </form>
      {/* T1 fase 3: Novo objeto sem sair da regra. Fora do <form> da regra: o submit do painel subiria pelo portal até o onSubmit da regra. */}
      {painel}
    </>
  );
}
