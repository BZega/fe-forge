const TRIGGER = '.stat-with-popover';
const SHEET_POPOVER = 'details.sheet-row[open], .sheet-row details[open], .sheet-cards details[open]';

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

  const closePopovers = (keep?: EventTarget | null): void => {
    for (const popover of doc.querySelectorAll<HTMLDetailsElement>(SHEET_POPOVER)) {
      if (!(keep instanceof Node && popover.contains(keep))) popover.open = false;
    }
  };

  const onPointerDown = (event: PointerEvent): void => {
    closePopovers(event.target);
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
    closePopovers();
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
