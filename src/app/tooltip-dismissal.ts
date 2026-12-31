const TRIGGER = '.stat-with-popover';
const EXPANDED_TRIGGER = `${TRIGGER}[aria-expanded="true"]`;
const DISMISS_TOOLTIP_EVENT = 'dismiss-stat-tooltip';
const SHEET_POPOVER = 'details.sheet-row[open], .sheet-row details[open], .sheet-cards details[open]';
const SHEET_DETAILS = 'details.sheet-row, .sheet-row details, .sheet-cards details';
const SHEET_CONTENT = '.sheet-popover, .equipment-details, .ability-card-body';

export function installTooltipDismissal(doc: Document): () => void {
  const touchScreen = matchMedia('(hover: none)');
  const mobile = matchMedia('(max-width: 720px)');
  let lastPointerWasTouch = false;
  let retappedTrigger: Element | null = null;
  let positionedTooltip: { trigger: HTMLElement; content: HTMLElement } | null = null;
  let pendingClick: number | null = null;

  const closeTooltip = (): void => {
    if (!positionedTooltip) return;
    const { trigger, content } = positionedTooltip;
    if (content.matches(':popover-open')) content.hidePopover();
    content.removeAttribute('popover');
    content.removeAttribute('data-positioned-tooltip');
    content.style.removeProperty('--tooltip-left');
    content.style.removeProperty('--tooltip-top');
    content.style.removeProperty('--tooltip-width');
    content.style.removeProperty('--tooltip-pointer-left');
    content.style.removeProperty('--highlight-left');
    content.style.removeProperty('--highlight-top');
    content.style.removeProperty('--highlight-width');
    content.style.removeProperty('--highlight-height');
    trigger.classList.remove('tooltip-active');
    positionedTooltip = null;
  };

  const positionTooltip = (trigger: HTMLElement, content: HTMLElement): void => {
    const rect = trigger.getBoundingClientRect();
    const left = 8;
    const right = doc.documentElement.clientWidth - 8;
    content.style.setProperty('--tooltip-width', `${Math.max(0, right - left)}px`);
    content.style.setProperty('--tooltip-top', `${rect.bottom + 6}px`);
    const width = content.getBoundingClientRect().width;
    const tooltipLeft = Math.max(left, Math.min(rect.left, right - width));
    content.style.setProperty('--tooltip-left', `${tooltipLeft}px`);
    content.style.setProperty('--tooltip-pointer-left', `${Math.max(8, Math.min(rect.left + rect.width / 2 - tooltipLeft, width - 8))}px`);
    let indicatorSize = parseFloat(getComputedStyle(trigger).fontSize);
    for (const value of trigger.querySelectorAll<HTMLElement>('dd, b, .stat-row-value')) {
      if (!content.contains(value)) indicatorSize = Math.max(indicatorSize, parseFloat(getComputedStyle(value).fontSize));
    }
    let highlightRight = rect.right + (trigger.matches(TRIGGER) ? indicatorSize * 0.6 : 0);
    for (const value of trigger.querySelectorAll<HTMLElement>('.stat-bonus:not(.stat-bonus--gain)')) {
      const arrow = getComputedStyle(value, '::after');
      if (arrow.position !== 'absolute' || arrow.content === 'none' || arrow.display === 'none') continue;
      highlightRight = Math.max(highlightRight, value.getBoundingClientRect().left + parseFloat(arrow.left) + parseFloat(arrow.width));
    }
    content.style.setProperty('--highlight-left', `${rect.left - tooltipLeft - 1}px`);
    content.style.setProperty('--highlight-top', `${rect.top - rect.bottom - 7}px`);
    content.style.setProperty('--highlight-width', `${highlightRight - rect.left + 2}px`);
    content.style.setProperty('--highlight-height', `${rect.height + 2}px`);
  };

  const showTooltip = (trigger: HTMLElement, content: HTMLElement): void => {
    if (positionedTooltip?.trigger === trigger && positionedTooltip.content === content) {
      positionTooltip(trigger, content);
      return;
    }
    closeTooltip();
    content.setAttribute('popover', 'manual');
    content.setAttribute('data-positioned-tooltip', '');
    content.style.setProperty('--tooltip-left', '8px');
    content.style.setProperty('--tooltip-top', '0px');
    content.style.setProperty('--tooltip-width', `${doc.documentElement.clientWidth - 16}px`);
    trigger.classList.add('tooltip-active');
    positionedTooltip = { trigger, content };
    content.showPopover();
    positionTooltip(trigger, content);
  };

  const openTrigger = (): HTMLElement | null =>
    doc.activeElement instanceof HTMLElement ? doc.activeElement.closest<HTMLElement>(TRIGGER) : null;
  const dismiss = (): void => {
    if (pendingClick !== null) {
      clearTimeout(pendingClick);
      pendingClick = null;
    }
    closeTooltip();
    for (const trigger of doc.querySelectorAll(EXPANDED_TRIGGER)) {
      trigger.dispatchEvent(new Event(DISMISS_TOOLTIP_EVENT));
    }
    if (openTrigger()) (doc.activeElement as HTMLElement).blur();
  };
  const isTouch = (event?: PointerEvent): boolean =>
    touchScreen.matches || (event ? event.pointerType !== 'mouse' : lastPointerWasTouch);

  const closePopovers = (keep?: EventTarget | null): void => {
    for (const popover of doc.querySelectorAll<HTMLDetailsElement>(SHEET_POPOVER)) {
      if (!(keep instanceof Node && popover.contains(keep))) {
        if (positionedTooltip && popover.contains(positionedTooltip.content)) closeTooltip();
        popover.open = false;
      }
    }
  };

  const onPointerDown = (event: PointerEvent): void => {
    closePopovers(event.target);
    lastPointerWasTouch = event.pointerType !== 'mouse';
    if (!isTouch(event)) return;
    const open = openTrigger();
    const tapped = event.target instanceof Element ? event.target.closest(TRIGGER) : null;
    retappedTrigger = open && tapped === open ? open : null;
    if ((open && tapped !== open) || Array.from(doc.querySelectorAll(EXPANDED_TRIGGER)).some((trigger) => trigger !== tapped)) {
      dismiss();
    }
    if (mobile.matches && tapped instanceof HTMLElement && tapped !== open) {
      tapped.focus({ preventScroll: true });
    }
  };
  const onClick = (event: MouseEvent): void => {
    const tapped = event.target instanceof Element ? event.target.closest(TRIGGER) : null;
    if (retappedTrigger && tapped === retappedTrigger && !retappedTrigger.hasAttribute('aria-expanded')) dismiss();
    retappedTrigger = null;
    if (tapped?.hasAttribute('aria-expanded')) {
      if (pendingClick !== null) clearTimeout(pendingClick);
      pendingClick = window.setTimeout(() => {
        pendingClick = null;
        const expanded = doc.querySelector<HTMLElement>(EXPANDED_TRIGGER);
        const content = expanded?.querySelector<HTMLElement>('app-stat-tooltip');
        if (expanded && content) showTooltip(expanded, content);
        else if (positionedTooltip?.trigger === tapped && !tapped.matches(':hover')) closeTooltip();
      });
    }
  };
  const onFocusIn = (event: FocusEvent): void => {
    if (!(event.target instanceof HTMLElement)) return;
    const trigger = event.target.closest<HTMLElement>(TRIGGER);
    const content = trigger?.querySelector<HTMLElement>('app-stat-tooltip');
    if (trigger && content && !trigger.hasAttribute('aria-expanded') && (mobile.matches || trigger.matches(':focus-visible'))) {
      showTooltip(trigger, content);
    }
  };
  const onFocusOut = (event: FocusEvent): void => {
    if (event.target === positionedTooltip?.trigger && positionedTooltip.trigger.matches(TRIGGER)
      && (lastPointerWasTouch || !positionedTooltip.trigger.matches(':hover'))) closeTooltip();
  };
  const onPointerOver = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse' || !(event.target instanceof Element)) return;
    const trigger = event.target.closest<HTMLElement>(TRIGGER);
    const content = trigger?.querySelector<HTMLElement>('app-stat-tooltip');
    if (trigger && content) showTooltip(trigger, content);
  };
  const onPointerOut = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse' || !positionedTooltip || !(event.target instanceof Element)) return;
    const { trigger } = positionedTooltip;
    if (!trigger.contains(event.target) || (event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget))) return;
    if (trigger.matches(':focus-visible') || trigger.getAttribute('aria-expanded') === 'true') return;
    closeTooltip();
  };
  const onToggle = (event: Event): void => {
    if (!(event.target instanceof HTMLDetailsElement) || !event.target.matches(SHEET_DETAILS)) return;
    const details = event.target;
    if (!details.open) {
      if (positionedTooltip?.trigger === details.querySelector('summary')) closeTooltip();
      return;
    }
    const summary = details.querySelector<HTMLElement>('summary');
    const content = details.querySelector<HTMLElement>(SHEET_CONTENT);
    if (summary && content) showTooltip(summary, content);
  };
  const onScroll = (): void => {
    closePopovers();
    if (mobile.matches || isTouch()) dismiss();
    else if (positionedTooltip) positionTooltip(positionedTooltip.trigger, positionedTooltip.content);
  };

  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('focusin', onFocusIn, true);
  doc.addEventListener('focusout', onFocusOut, true);
  doc.addEventListener('pointerover', onPointerOver, true);
  doc.addEventListener('pointerout', onPointerOut, true);
  doc.addEventListener('toggle', onToggle, true);
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true });
  return () => {
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('click', onClick, true);
    doc.removeEventListener('focusin', onFocusIn, true);
    doc.removeEventListener('focusout', onFocusOut, true);
    doc.removeEventListener('pointerover', onPointerOver, true);
    doc.removeEventListener('pointerout', onPointerOut, true);
    doc.removeEventListener('toggle', onToggle, true);
    doc.removeEventListener('scroll', onScroll, true);
    if (pendingClick !== null) clearTimeout(pendingClick);
    closeTooltip();
  };
}
