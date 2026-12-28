import { Directive, ElementRef, HostListener, inject, input, output } from '@angular/core';

@Directive({ selector: '[appSwipe]' })
export class SwipeDirective {
  readonly swipeDisabled = input(false);
  readonly swiped = output<-1 | 1>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private start: { id: number; x: number; y: number } | null = null;

  @HostListener('touchstart', ['$event'])
  onStart(event: TouchEvent): void {
    this.start = null;
    const host = this.host.nativeElement;
    if (this.swipeDisabled() || event.defaultPrevented || event.touches.length !== 1
      || !host.ownerDocument.defaultView?.matchMedia('(max-width: 720px)').matches) return;
    const target = event.target;
    if (!(target instanceof Element)
      || target.closest('button, a, input, select, textarea, summary, [contenteditable], [role="tab"], [role="menu"], [role="listbox"], [role="slider"]')) return;
    for (let node: Element | null = target; node && node !== host; node = node.parentElement) {
      if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return;
    }
    const touch = event.touches[0];
    this.start = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
  }

  @HostListener('touchmove', ['$event'])
  onMove(event: TouchEvent): void {
    if (!this.start) return;
    const touch = event.touches[0];
    if (event.touches.length !== 1 || touch.identifier !== this.start.id) {
      this.start = null;
      return;
    }
    const x = Math.abs(touch.clientX - this.start.x);
    const y = Math.abs(touch.clientY - this.start.y);
    if (y > 12 && y > x) {
      this.start = null;
    } else if (x > 12 && x > y * 1.5 && event.cancelable) {
      event.preventDefault();
    }
  }

  @HostListener('touchend', ['$event'])
  onEnd(event: TouchEvent): void {
    const start = this.start;
    this.start = null;
    const touch = event.changedTouches[0];
    if (!start || !touch || touch.identifier !== start.id || event.touches.length
      || event.defaultPrevented || this.swipeDisabled()) return;
    const x = touch.clientX - start.x;
    const y = touch.clientY - start.y;
    if (Math.abs(x) < 50 || Math.abs(x) <= Math.abs(y) * 1.5) return;
    if (event.cancelable) event.preventDefault();
    this.swiped.emit(x < 0 ? 1 : -1);
  }

  @HostListener('touchcancel')
  onCancel(): void {
    this.start = null;
  }
}
