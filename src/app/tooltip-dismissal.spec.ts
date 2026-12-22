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
