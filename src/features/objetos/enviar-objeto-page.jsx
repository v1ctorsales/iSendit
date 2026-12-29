import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { useI18n } from '@/i18n';
import { avisarObjetoEnviado } from './aviso-de-envio';
import { ObjetoForm } from './objeto-form';
import { useObjetoForm } from './use-objeto-form';

/**
 * Enviar objeto (/objetos): o formulário de objeto (8 tipos) na página inteira, o mesmo do painel Novo objeto da regra.
 * Continua aceitando `?localidade=&tipo=&nome=` (links da T0 fase 2 e antigos).
 */
export function EnviarObjetoPage() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const objeto = useObjetoForm({
    inicial: { tipo: params.get('tipo'), localidade: params.get('localidade'), nome: params.get('nome') },
    onEnviado: (enviado) => avisarObjetoEnviado(t, enviado),
  });
  return (
    <ObjetoForm
      objeto={objeto}
      cabecalho={<PageHeader title={t('formularios.objeto.titulo')} description={t('formularios.objeto.descricao')} />}
    />
  );
}
