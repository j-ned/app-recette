/** Ctrl, Cmd, Maj, Alt ou un autre bouton que le gauche : le navigateur ouvre le lien ailleurs. */
export const opensElsewhere = (event: MouseEvent): boolean =>
  event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
