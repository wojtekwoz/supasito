// Callback ref for the existing overlays. Leave Escape and unsaved-work checks to each owner.
export function dialogFocus(panel: HTMLDivElement | null) {
  if (!panel) return;
  const before = document.activeElement;
  const controls = () => Array.from(panel.querySelectorAll<HTMLElement>(
    'button, input, select, textarea, a[href], summary, [tabindex="0"]',
  )).filter((el) => !el.matches(":disabled") && el.tabIndex >= 0 && el.getClientRects().length);
  panel.tabIndex = -1;
  if (!panel.contains(before)) (panel.querySelector<HTMLElement>("[data-initial]") ?? panel).focus({ preventScroll: true });
  const trap = (e: KeyboardEvent) => {
    if (e.key !== "Tab" || e.defaultPrevented) return;
    const items = controls();
    const first = items[0], last = items[items.length - 1];
    if (!first || document.activeElement === panel || document.activeElement === (e.shiftKey ? first : last)) {
      e.preventDefault();
      ((e.shiftKey ? last : first) ?? panel).focus();
    }
  };
  panel.addEventListener("keydown", trap);
  return () => {
    panel.removeEventListener("keydown", trap);
    if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
  };
}
