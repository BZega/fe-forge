const TRIGGER = '.stat-with-popover';

/**
 * On touch screens a tapped tooltip trigger keeps focus (and so its tooltip) until something else takes it.
 * Close it whenever the user scrolls or taps anywhere else, and let a second tap on the same trigger close it.
 */
export function installTooltipDismissal(doc: Document): () => void {
  const touchScreen = matchMedia('(hover: none)');
  let lastPointerWasTouch = false;
  let retappedTrigger: Element | null = null;

  const openTrigger = (): HTMLElement | null =>
    doc.activeElement instanceof HTMLElement ? doc.activeElement.closest<HTMLElement>(TRIGGER) : null;
  const dismiss = (): void => {
    if (openTrigger()) (doc.activeElement as HTMLElement).blur();
  };
  const isTouch = (event?: PointerEvent): boolean =>
    touchScreen.matches || (event ? event.pointerType !== 'mouse' : lastPointerWasTouch);

  const onPointerDown = (event: PointerEvent): void => {
    lastPointerWasTouch = event.pointerType !== 'mouse';
    if (!isTouch(event)) return;
    const open = openTrigger();
    const tapped = event.target instanceof Element ? event.target.closest(TRIGGER) : null;
    retappedTrigger = open && tapped === open ? open : null;
    if (open && tapped !== open) dismiss();
  };
  const onClick = (event: MouseEvent): void => {
    const tapped = event.target instanceof Element ? event.target.closest(TRIGGER) : null;
    if (retappedTrigger && tapped === retappedTrigger) dismiss();
    retappedTrigger = null;
  };
  const onScroll = (): void => {
    if (isTouch()) dismiss();
  };

  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true });
  return () => {
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('click', onClick, true);
    doc.removeEventListener('scroll', onScroll, true);
  };
}
