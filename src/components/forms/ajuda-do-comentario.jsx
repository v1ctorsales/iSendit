import { useI18n } from '@/i18n';

/**
 * Ajuda do campo de comentário (regra, Enviar objeto e o painel Novo objeto): vai para o firewall como `set comment`, e o
 * servidor acrescenta o identificador ISendIt#<nº> no fim (auditoria, 020). Com o contador `n/max`.
 */
export function AjudaDoComentario({ texto, max }) {
  const { t } = useI18n();
  return (
    <span className="grid gap-1">
      <span className="flex items-start justify-between gap-2">
        <span>{t('formularios.comentario')}</span>
        <span aria-hidden="true" className="shrink-0 tabular-nums">
          {String(texto ?? '').length}/{max}
        </span>
      </span>
      <span>{t('formularios.comentarioMarcadorAjuda')}</span>
    </span>
  );
}
