import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HomePageComponent } from './home-page.component';

describe('HomePageComponent', () => {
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