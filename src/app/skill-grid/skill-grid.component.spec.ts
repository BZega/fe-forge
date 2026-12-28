import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SkillGridComponent } from './skill-grid.component';

describe('SkillGridComponent', () => {
  it('shows game-style skill ranks, dimming unusable skills while preserving preference icons', () => {
    const fixture = TestBed.createComponent(SkillGridComponent);
    fixture.componentRef.setInput('items', [
      { key: 'sword', label: 'Sword', value: 'E+', usable: true, preference: 'good' },
      { key: 'axe', label: 'Axe', value: 'E', usable: false, preference: 'bad' },
    ]);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const rows = host.querySelectorAll<HTMLElement>('.skill-rank');
    expect(getComputedStyle(rows[0]).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(rows[0]).borderTopWidth).toBe('0px');
    expect(getComputedStyle(rows[0], '::after').height).toBe('3px');
    expect(getComputedStyle(rows[0].querySelector('.skill-rank-icon')!).opacity).toBe('1');
    expect(getComputedStyle(rows[1].querySelector('.skill-rank-icon')!).opacity).toBe('0.45');
    const value = rows[0].querySelector<HTMLElement>('.skill-rank-value')!;
    expect(value.textContent!.trim()).toBe('E+');
    expect(value.querySelector('.skill-rank-plus')!.textContent).toBe('+');
    expect(rows[1].querySelector('.skill-rank-plus')).toBeNull();
    expect(fixture.componentInstance.fallback(fixture.componentInstance.items()[0])).toContain('gold/sword.svg');
    expect(fixture.componentInstance.fallback(fixture.componentInstance.items()[1])).toContain('silver/axe.svg');
  });

  it('keeps editable rank menus fully visible for unusable skills', () => {
    const fixture = TestBed.createComponent(SkillGridComponent);
    fixture.componentRef.setInput('items', [{ key: 'axe', label: 'Axe', value: 'C+', usable: false }]);
    fixture.componentRef.setInput('editable', true);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const trigger = host.querySelector<HTMLButtonElement>('.skill-rank-trigger')!;
    expect(trigger.getAttribute('aria-label')).toBe('Axe rank C+');
    expect(getComputedStyle(trigger).opacity).toBe('0.45');
    trigger.click();
    fixture.detectChanges();
    const option = host.querySelector<HTMLElement>('.skill-rank-option')!;
    expect(getComputedStyle(option).opacity).toBe('1');
    expect(host.querySelector('.skill-rank-option--current')!.textContent!.trim()).toBe('C+');
  });

  it('pushes rank menus inside a clipping container at its edges and opens them upward when there is no room below', () => {
    const container = document.createElement('div');
    container.style.cssText = 'position:fixed;left:40px;top:40px;width:420px;height:150px;clip-path:inset(0);overflow:auto';
    document.body.appendChild(container);
    try {
      const fixture = TestBed.createComponent(SkillGridComponent);
      container.appendChild(fixture.nativeElement);
      fixture.componentRef.setInput('items', ['sword', 'spear', 'axe', 'bow', 'gauntlet', 'reason'].map((key) =>
        ({ key, label: key, value: 'E', usable: true })));
      fixture.componentRef.setInput('editable', true);
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;
      const triggers = host.querySelectorAll<HTMLButtonElement>('.skill-rank-trigger');
      const bounds = container.getBoundingClientRect();
      // Menu placement runs after the application renders, as on a real click.
      const appRef = TestBed.inject(ApplicationRef);
      appRef.attachView(fixture.componentRef.hostView);
      const render = () => appRef.tick();
      for (const index of [0, triggers.length - 1]) {
        triggers[index].click();
        render();
        const menu = host.querySelector<HTMLElement>('.skill-rank-menu')!.getBoundingClientRect();
        expect(menu.left).withContext(`skill ${index}`).toBeGreaterThanOrEqual(bounds.left);
        expect(menu.right).withContext(`skill ${index}`).toBeLessThanOrEqual(bounds.right);
        expect(menu.top).withContext(`skill ${index}`).toBeGreaterThanOrEqual(bounds.top);
        expect(menu.bottom).withContext(`skill ${index}`).toBeLessThanOrEqual(bounds.bottom);
        expect(container.scrollWidth).withContext(`skill ${index} scroll width`).toBe(container.clientWidth);
        triggers[index].click();
        fixture.detectChanges();
      }

      container.style.top = '300px';
      container.style.height = '260px';
      const grid = host.querySelector<HTMLElement>('.skill-grid')!;
      grid.style.marginTop = '200px';
      triggers[2].click();
      render();
      const menu = host.querySelector<HTMLElement>('.skill-rank-menu')!;
      expect(menu.classList.contains('skill-rank-menu--above')).toBeTrue();
      expect(menu.getBoundingClientRect().bottom).toBeLessThanOrEqual(triggers[2].getBoundingClientRect().top);
      fixture.destroy();
    } finally {
      container.remove();
    }
  });
});
