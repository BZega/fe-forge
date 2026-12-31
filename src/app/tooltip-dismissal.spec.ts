import { fakeAsync, tick } from '@angular/core/testing';
import { installTooltipDismissal } from './tooltip-dismissal';

describe('installTooltipDismissal', () => {
  let trigger: HTMLElement;
  let elsewhere: HTMLElement;
  let uninstall: () => void;

  const setUp = (touchScreen: boolean) => {
    const query = window.matchMedia(touchScreen ? '(min-width: 0px)' : '(max-width: 0px)');
    spyOn(window, 'matchMedia').and.returnValue(query);
    uninstall = installTooltipDismissal(document);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
  };
  const tap = (target: HTMLElement, pointerType = 'touch') => {
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType }));
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  };

  beforeEach(() => {
    trigger = document.createElement('div');
    trigger.className = 'stat-with-popover';
    trigger.tabIndex = 0;
    elsewhere = document.createElement('div');
    document.body.append(trigger, elsewhere);
  });

  afterEach(() => {
    uninstall();
    trigger.remove();
    elsewhere.remove();
  });

  it('closes an open tooltip on touch screens when the page scrolls', () => {
    setUp(true);
    document.dispatchEvent(new Event('scroll'));
    expect(document.activeElement).not.toBe(trigger);
  });

  it('closes an open tooltip when tapping anywhere else', () => {
    setUp(true);
    tap(elsewhere);
    expect(document.activeElement).not.toBe(trigger);
  });

  it('closes an open tooltip when its trigger is tapped again', () => {
    setUp(true);
    tap(trigger);
    expect(document.activeElement).not.toBe(trigger);
  });

  it('opens a mobile stat tooltip on touch and dismisses it on another tap or scroll', () => {
    const tooltip = document.createElement('app-stat-tooltip');
    tooltip.textContent = 'Stat details';
    trigger.appendChild(tooltip);
    setUp(true);
    trigger.blur();

    tap(trigger);
    expect(document.activeElement).toBe(trigger);
    expect(tooltip.matches(':popover-open')).toBeTrue();
    tap(trigger);
    expect(tooltip.matches(':popover-open')).toBeFalse();
    tap(trigger);
    expect(tooltip.matches(':popover-open')).toBeTrue();
    document.dispatchEvent(new Event('scroll'));
    expect(tooltip.matches(':popover-open')).toBeFalse();
    expect(document.activeElement).not.toBe(trigger);
  });

  it('positions explicit timeline tooltips on mobile and closes them on retap or scroll', fakeAsync(() => {
    trigger.setAttribute('aria-expanded', 'false');
    const tooltip = document.createElement('app-stat-tooltip');
    tooltip.textContent = 'Exam details';
    trigger.appendChild(tooltip);
    trigger.addEventListener('click', () =>
      trigger.setAttribute('aria-expanded', trigger.getAttribute('aria-expanded') === 'true' ? 'false' : 'true'));
    trigger.addEventListener('dismiss-stat-tooltip', () => trigger.setAttribute('aria-expanded', 'false'));
    setUp(true);

    tap(trigger);
    tick();
    expect(tooltip.matches(':popover-open')).toBeTrue();
    expect(trigger.classList.contains('tooltip-active')).toBeTrue();
    tap(trigger);
    tick();
    expect(tooltip.matches(':popover-open')).toBeFalse();
    expect(trigger.classList.contains('tooltip-active')).toBeFalse();

    tap(trigger);
    tick();
    document.dispatchEvent(new Event('scroll'));
    tick();
    expect(tooltip.matches(':popover-open')).toBeFalse();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  }));

  it('aligns a hovered tooltip with the field, shifting it only at the viewport edge', () => {
    const tooltip = document.createElement('app-stat-tooltip');
    tooltip.textContent = 'Dodge. Determines the odds of avoiding a critical hit.';
    const value = document.createElement('b');
    value.className = 'stat-bonus';
    value.textContent = '45';
    trigger.appendChild(value);
    trigger.appendChild(tooltip);
    trigger.style.cssText = 'position:fixed;left:100px;top:80px;width:80px;height:24px;display:flex;justify-content:flex-end';
    setUp(false);
    trigger.blur();

    const hover = () => trigger.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    hover();
    let box = trigger.getBoundingClientRect();
    let popup = tooltip.getBoundingClientRect();
    expect(tooltip.matches(':popover-open')).toBeTrue();
    expect(trigger.classList.contains('tooltip-active')).toBeTrue();
    expect(popup.left).toBeCloseTo(box.left, 0);
    expect(popup.top).toBeCloseTo(box.bottom + 6, 0);
    const arrow = getComputedStyle(value, '::after');
    const arrowRight = value.getBoundingClientRect().left + parseFloat(arrow.left) + parseFloat(arrow.width);
    const outline = getComputedStyle(tooltip, '::after');
    const outlineRight = popup.left + parseFloat(outline.left) + parseFloat(outline.width);
    expect(arrowRight).toBeGreaterThan(box.right);
    expect(outlineRight).toBeGreaterThanOrEqual(arrowRight);
    const outlinedWidth = parseFloat(outline.width);
    value.classList.remove('stat-bonus');
    hover();
    expect(parseFloat(getComputedStyle(tooltip, '::after').width)).toBeCloseTo(outlinedWidth, 2);

    trigger.style.left = `${document.documentElement.clientWidth - 30}px`;
    trigger.style.width = '20px';
    hover();
    box = trigger.getBoundingClientRect();
    popup = tooltip.getBoundingClientRect();
    expect(popup.right).toBeLessThanOrEqual(document.documentElement.clientWidth - 8);
    expect(popup.left).toBeLessThan(box.left);
    const pointer = parseFloat(tooltip.style.getPropertyValue('--tooltip-pointer-left'));
    expect(popup.left + pointer).toBeCloseTo(box.left + box.width / 2, 0);
    trigger.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse', relatedTarget: elsewhere }));
    expect(tooltip.matches(':popover-open')).toBeFalse();
    expect(trigger.classList.contains('tooltip-active')).toBeFalse();
  });

  it('closes open character-sheet detail popovers on scroll or a tap elsewhere, for mouse and touch alike', () => {
    setUp(false);
    const row = document.createElement('div');
    row.className = 'sheet-row';
    row.innerHTML = '<details open><summary>Iron Sword</summary><p class="popover">Details</p></details>';
    const unrelated = document.createElement('details');
    unrelated.open = true;
    document.body.append(row, unrelated);
    try {
      const details = row.querySelector('details')!;
      tap(row.querySelector<HTMLElement>('.popover')!, 'mouse');
      expect(details.open).withContext('tapping inside keeps it open').toBeTrue();
      tap(elsewhere, 'mouse');
      expect(details.open).toBeFalse();
      details.open = true;
      document.dispatchEvent(new Event('scroll'));
      expect(details.open).toBeFalse();
      expect(unrelated.open).withContext('details outside character sheets are untouched').toBeTrue();
    } finally {
      row.remove();
      unrelated.remove();
    }
  });

  it('leaves mouse and keyboard tooltips alone on hover-capable screens', () => {
    setUp(false);
    document.dispatchEvent(new Event('scroll'));
    tap(elsewhere, 'mouse');
    expect(document.activeElement).toBe(trigger);
  });
});
