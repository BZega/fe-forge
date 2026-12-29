import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SKILL_KEYS, SKILL_LABELS } from '../models/growth.models';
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

  it('fits six icon and rank pairs per row without overlaps at narrow and reference widths', () => {
    const fixture = TestBed.createComponent(SkillGridComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.componentRef.setInput('items', SKILL_KEYS.map((key) =>
        ({ key, label: SKILL_LABELS[key], value: 'S+', usable: true })));
      fixture.componentRef.setInput('editable', true);
      fixture.detectChanges();
      const grid = host.querySelector<HTMLElement>('.skill-grid')!;
      const cells = Array.from(host.querySelectorAll<HTMLElement>('.skill-rank'));
      const canvas = document.createElement('canvas').getContext('2d')!;
      for (const width of [200, 230, 288, 400, 600]) {
        host.style.width = `${width}px`;
        const bounds = grid.getBoundingClientRect();
        expect(bounds.width).withContext(`${width}px grid`).toBeCloseTo(width, 0);
        for (let index = 0; index < cells.length; index++) {
          const icon = cells[index].querySelector<HTMLElement>('.skill-rank-icon')!.getBoundingClientRect();
          const trigger = cells[index].querySelector<HTMLElement>('.skill-rank-trigger')!;
          const rank = trigger.getBoundingClientRect();
          const style = getComputedStyle(trigger);
          const plus = cells[index].querySelector<HTMLElement>('.skill-rank-plus')!.getBoundingClientRect();
          canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const innerSize = rank.width - 2 * parseFloat(style.borderLeftWidth);
          for (const value of ['E', 'D', 'A', 'S']) {
            const letter = canvas.measureText(value);
            expect(letter.actualBoundingBoxLeft + letter.actualBoundingBoxRight).toBeLessThan(innerSize);
            expect(letter.actualBoundingBoxAscent + letter.actualBoundingBoxDescent).toBeLessThan(innerSize);
          }
          expect(parseFloat(style.fontSize) / rank.width).toBeGreaterThan(0.75);
          expect(style.fontWeight).toBe('500');
          expect(Math.abs(icon.top + icon.height / 2 - rank.top - rank.height / 2)).toBeLessThan(1);
          expect(rank.left).withContext(`${width}px skill ${index}`).toBeGreaterThanOrEqual(icon.right);
          expect(plus.right).withContext(`${width}px skill ${index}`).toBeLessThanOrEqual(bounds.right + 1);
          if (index % 6 < 5) {
            const next = cells[index + 1].querySelector('.skill-rank-icon')!.getBoundingClientRect();
            expect(next.left - plus.right).withContext(`${width}px skill ${index}`).toBeGreaterThan(3);
          }
          expect(Math.abs(icon.top - cells[index < 6 ? 0 : 6].querySelector('.skill-rank-icon')!.getBoundingClientRect().top))
            .toBeLessThan(1);
        }
        if (width === 288) {
          const icon = cells[0].querySelector('.skill-rank-icon')!.getBoundingClientRect();
          const nextRow = cells[6].querySelector('.skill-rank-icon')!.getBoundingClientRect();
          expect(icon.width).toBeGreaterThan(19);
          expect(icon.width).toBeLessThan(20);
          expect(nextRow.top - icon.top).toBeGreaterThan(28);
          expect(nextRow.top - icon.top).toBeLessThan(31);
        }
        if (width === 400) {
          const icon = cells[0].querySelector('.skill-rank-icon')!.getBoundingClientRect();
          expect(icon.width).toBeGreaterThan(28);
          expect(icon.width).toBeLessThan(29);
        }
        if (width === 600) {
          expect(cells[0].querySelector('.skill-rank-icon')!.getBoundingClientRect().width).toBeLessThanOrEqual(32);
        }
      }
    } finally {
      host.remove();
      fixture.destroy();
    }
  });

  it('centers rank letters inside both read-only and editable circles', () => {
    for (const editable of [false, true]) {
      const fixture = TestBed.createComponent(SkillGridComponent);
      const host = fixture.nativeElement as HTMLElement;
      document.body.appendChild(host);
      try {
        fixture.componentRef.setInput('items', [{ key: 'sword', label: 'Sword', value: 'C', usable: true }]);
        fixture.componentRef.setInput('editable', editable);
        fixture.detectChanges();
        for (const width of [230, 288, 400]) {
          host.style.width = `${width}px`;
          const value = host.querySelector<HTMLElement>('.skill-rank-value')!;
          const circle = value.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(value);
          const letter = range.getBoundingClientRect();
          expect(Math.abs((letter.top + letter.bottom - circle.top - circle.bottom) / 2))
            .withContext(`${editable ? 'editable' : 'read-only'} at ${width}px`)
            .toBeLessThan(1);
        }
      } finally {
        host.remove();
        fixture.destroy();
      }
    }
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
