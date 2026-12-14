export const activeElement = () =>
  document.activeElement instanceof HTMLElement && document.activeElement !== document.body
    ? document.activeElement
    : null;

/**
 * Повернути фокус на кнопку, що відкрила шторку. vaul знімає шторку після анімації й лишає
 * фокус на body (відкриття без Drawer.Trigger), тож чекаємо, доки шторка зникне.
 */
export function returnFocus(el: HTMLElement | null) {
  if (!el) return;
  let tries = 0;
  const tick = () => {
    tries++;
    const open = document.querySelector('[role="dialog"]');
    if (!open && el.isConnected) {
      if (!activeElement()) el.focus();
      return;
    }
    if (tries < 40) setTimeout(tick, 50);
  };
  setTimeout(tick, 50);
}
