/** Props do DialogContent enquanto os códigos estão na tela: sem X, Esc nem clique fora (eles só aparecem uma vez). */
export const TRAVADO = {
  showCloseButton: false,
  onEscapeKeyDown: (e) => e.preventDefault(),
  onInteractOutside: (e) => e.preventDefault(),
};
