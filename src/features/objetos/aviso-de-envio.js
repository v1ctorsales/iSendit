import { toast } from 'sonner';

/** Toast do objeto enviado por Enviar objeto ou por Pedir com IA. `enviado`: o que `useObjetoForm` entrega no `onEnviado`. */
export function avisarObjetoEnviado(t, { resposta, formType, nome }) {
  toast.success(
    resposta?.numero
      ? t('formularios.objeto.enviadoNumero', { numero: resposta.numero })
      : t('formularios.objeto.enviado'),
    { description: `${t(`formularios.objeto.titulos.${formType}`)} ${nome}` }
  );
}
