import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SwipeDirective } from './swipe.directive';

@Component({
  imports: [SwipeDirective],
  template: `<section appSwipe [swipeDisabled]="disabled()" (swiped)="steps.push($event)">
    <p>Content</p><button type="button">Action</button><input type="range" />
    <div style="width:100px;overflow-x:auto"><div style="width:300px">Scrollable</div></div>
  </section>`,
})
class SwipeHost {
  disabled = signal(false);
  steps: number[] = [];
}

describe('SwipeDirective', () => {
  const touch = (type: string, target: Element, x: number, y: number) => {
    const point = new Touch({ identifier: 1, target, clientX: x, clientY: y });
    const event = new TouchEvent(type, {
      bubbles: true, cancelable: true,
      touches: type === 'touchend' || type === 'touchcancel' ? [] : [point],
      changedTouches: [point],
    });
    target.dispatchEvent(event);
    return event;
  };
  const render = () => {
    const mobile = window.matchMedia('(min-width: 0px)');
    const desktop = window.matchMedia('(max-width: 0px)');
    const media = spyOn(window, 'matchMedia').and.returnValue(mobile);
    const fixture = TestBed.createComponent(SwipeHost);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const content = host.querySelector('p')!;
    const swipe = (target: Element, x: number, y = 0) => {
      touch('touchstart', target, 150, 100);
      touch('touchmove', target, 150 + x, 100 + y);
      return touch('touchend', target, 150 + x, 100 + y);
    };
    return { fixture, host, content, swipe, media, desktop, steps: fixture.componentInstance.steps };
  };

  it('advances on a left swipe, goes back on a right swipe, and suppresses the swipe click', () => {
    const ctx = render();
    expect(ctx.swipe(ctx.content, -80).defaultPrevented).toBeTrue();
    expect(ctx.swipe(ctx.content, 80).defaultPrevented).toBeTrue();
    expect(ctx.steps).toEqual([1, -1]);
  });

  it('ignores taps, short drags and vertical scrolling without preventing vertical touch moves', () => {
    const ctx = render();
    ctx.swipe(ctx.content, -30);
    ctx.swipe(ctx.content, -80, 100);
    touch('touchstart', ctx.content, 150, 100);
    expect(touch('touchmove', ctx.content, 145, 140).defaultPrevented).toBeFalse();
    touch('touchend', ctx.content, 60, 150);
    expect(ctx.steps).toEqual([]);
  });

  it('does not hijack buttons, sliders or nested horizontal scrollers', () => {
    const ctx = render();
    document.body.appendChild(ctx.host);
    try {
      for (const target of [ctx.host.querySelector('button')!, ctx.host.querySelector('input')!, ctx.host.querySelector('div > div')!]) {
        expect(ctx.swipe(target, -80).defaultPrevented).toBeFalse();
      }
      expect(ctx.steps).toEqual([]);
    } finally {
      ctx.host.remove();
    }
  });

  it('ignores cancelled and multi-touch gestures and accepts the next single-touch swipe', () => {
    const ctx = render();
    touch('touchstart', ctx.content, 150, 100);
    touch('touchcancel', ctx.content, 100, 100);
    touch('touchend', ctx.content, 50, 100);
    touch('touchstart', ctx.content, 150, 100);
    ctx.content.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [
      new Touch({ identifier: 1, target: ctx.content, clientX: 100, clientY: 100 }),
      new Touch({ identifier: 2, target: ctx.content, clientX: 200, clientY: 100 }),
    ] }));
    touch('touchend', ctx.content, 50, 100);
    expect(ctx.steps).toEqual([]);
    ctx.swipe(ctx.content, -80);
    expect(ctx.steps).toEqual([1]);
  });

  it('leaves desktop and disabled views unchanged', () => {
    const ctx = render();
    ctx.fixture.componentInstance.disabled.set(true);
    ctx.fixture.detectChanges();
    expect(ctx.swipe(ctx.content, -80).defaultPrevented).toBeFalse();
    ctx.fixture.componentInstance.disabled.set(false);
    ctx.fixture.detectChanges();
    ctx.media.and.returnValue(ctx.desktop);
    expect(ctx.swipe(ctx.content, -80).defaultPrevented).toBeFalse();
    expect(ctx.steps).toEqual([]);
  });
});
