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

  it('leaves mouse and keyboard tooltips alone on hover-capable screens', () => {
    setUp(false);
    document.dispatchEvent(new Event('scroll'));
    tap(elsewhere, 'mouse');
    expect(document.activeElement).toBe(trigger);
  });
});
