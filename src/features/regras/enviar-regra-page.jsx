import { PageHeader } from '@/components/layout/page-header';
import { useI18n } from '@/i18n';
import { RegraForm } from './regra-form';
import { useRegraForm } from './use-regra-form';

/** Enviar regra (/firewall): o formulário de regra na página inteira. */
export function EnviarRegraPage() {
  const { t } = useI18n();
  const regra = useRegraForm();
  return (
    <RegraForm
      regra={regra}
      cabecalho={<PageHeader title={t('formularios.regra.titulo')} description={t('formularios.regra.descricao')} />}
    />
  );
}
