/** Ids de ajuda/erro de um campo, para o aria-describedby do controle. */
export function fieldIds(id, { help, error, aviso }) {
  return (
    [aviso && `${id}-aviso`, help && !error && `${id}-ajuda`, error && `${id}-erro`].filter(Boolean).join(' ') ||
    undefined
  );
}

/** Foca o controle de um campo pelo id (ou o input do ChipsInput com esse id). */
export function focusField(id) {
  const el = document.getElementById(id) || document.querySelector(`[data-chips-input="${id}"]`);
  el?.focus();
  el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
}
