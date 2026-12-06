import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useI18n } from '@/i18n';
import { ObjetoForm } from './objeto-form';

/**
 * Enviar objeto. O formulário (6 tipos) é o `ObjetoForm`, o mesmo do painel Novo objeto da regra (T1 fase 3).
 * Continua aceitando `?localidade=&tipo=&nome=` (links da T0 fase 2 e antigos).
 */
export function EnviarObjetoPage() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const inicial = { tipo: params.get('tipo'), localidade: params.get('localidade'), nome: params.get('nome') };

  const onEnviado = ({ resposta, formType, nome }) => {
    toast.success(
      resposta?.numero
        ? t('formularios.objeto.enviadoNumero', { numero: resposta.numero })
        : t('formularios.objeto.enviado'),
      { description: `${t(`formularios.objeto.titulos.${formType}`)} ${nome}` }
    );
  };

  return <ObjetoForm inicial={inicial} onEnviado={onEnviado} />;
}
