import { AvisoAmbar } from '@/features/configuracoes/aviso-ambar';
import { useI18n } from '@/i18n';
import { fieldIds } from './field-utils';
import { FormField, InlineError } from './form-layout';
import { LocalidadeSelect } from './localidade-select';

/**
 * Seletor de localidade com os avisos dela (inventário desatualizado, erros de carregamento): formulário de regra e topo de
 * Pedir com IA.
 *
 * - rede: `{ form: { localidade }, localidades, semLocalidadesTexto, prefetchLocalidade, desatualizado, interfaces, objetos }`.
 */
export function CampoLocalidade({ id, rede, onChange, erro }) {
  const { t } = useI18n();
  const { form, localidades, semLocalidadesTexto, prefetchLocalidade, desatualizado, interfaces, objetos } = rede;
  return (
    <>
      {localidades.error ? (
        <InlineError message={localidades.error} onRetry={localidades.reload} />
      ) : (
        <FormField
          id={id}
          label={t('formularios.localidade')}
          required
          error={erro}
          help={!localidades.loading && !localidades.data.length ? semLocalidadesTexto : undefined}
          className="sm:max-w-md"
        >
          <LocalidadeSelect
            id={id}
            localidades={localidades.data}
            loading={localidades.loading}
            value={form.localidade}
            onChange={onChange}
            onHighlight={prefetchLocalidade}
            invalid={Boolean(erro)}
            aria-describedby={fieldIds(id, { error: erro })}
          />
        </FormField>
      )}
      {desatualizado && <AvisoAmbar>{t('formularios.regra.inventarioDesatualizado')}</AvisoAmbar>}
      {form.localidade && interfaces.error && <InlineError message={interfaces.error} onRetry={interfaces.reload} />}
      {form.localidade && objetos.error && (
        <InlineError message={t('formularios.regra.erroObjetos', { erro: objetos.error })} onRetry={objetos.reload} />
      )}
    </>
  );
}
