import { PageHeader } from '@/components/layout/page-header';
import { useI18n } from '@/i18n';
import { useVpnForm } from './use-vpn-form';
import { VpnForm } from './vpn-form';

/** Pedir VPN IPsec (/vpn): o formulário de VPN na página inteira. */
export function EnviarVpnPage() {
  const { t } = useI18n();
  const vpn = useVpnForm();
  return (
    <VpnForm
      vpn={vpn}
      cabecalho={<PageHeader title={t('formularios.vpn.titulo')} description={t('formularios.vpn.descricao')} />}
    />
  );
}
