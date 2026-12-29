import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HomePageComponent } from './home-page.component';

describe('HomePageComponent', () => {
  it('centers incomplete resource rows without widening the cards', () => {
    TestBed.configureTestingModule({ imports: [HomePageComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(HomePageComponent);
    fixture.detectChanges();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;width:1200px;height:900px;border:0;visibility:hidden';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      document.head.querySelectorAll('style').forEach((style) => doc.head.appendChild(style.cloneNode(true)));
      const boxSizing = doc.createElement('style');
      boxSizing.textContent = '* { box-sizing: border-box; }';
      doc.head.appendChild(boxSizing);
      doc.body.appendChild(fixture.nativeElement.cloneNode(true));
      const group = doc.querySelector<HTMLElement>('.cards--compact')!;
      const cards = Array.from(group.querySelectorAll<HTMLElement>('.card'));

      for (const width of ['1200px', '800px', '500px']) {
        frame.style.width = width;
        const bounds = group.getBoundingClientRect();
        const first = cards[0].getBoundingClientRect();
        const last = cards[cards.length - 1].getBoundingClientRect();
        const lastRow = cards.map((card) => card.getBoundingClientRect())
          .filter((card) => Math.abs(card.top - last.top) < 1);
        expect((lastRow[0].left + lastRow[lastRow.length - 1].right) / 2)
          .withContext(width).toBeCloseTo((bounds.left + bounds.right) / 2, 0);
        expect(last.width).withContext(width).toBeCloseTo(first.width, 0);
      }
    } finally {
      frame.remove();
    }
  });

  it('links directly to Ko-fi in a new tab', () => {
    TestBed.configureTestingModule({ imports: [HomePageComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(HomePageComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const link = host.querySelector<HTMLAnchorElement>('.about a.btn')!;

    expect(link.textContent!.trim()).toBe('Support the Developer');
    expect(link.href).toBe('https://ko-fi.com/feforge');
    expect(link.target).toBe('_blank');
    expect(link.rel).toContain('noopener');
    expect(link.rel).toContain('noreferrer');
    expect(host.querySelector('app-support-dialog')).toBeNull();
  });
});