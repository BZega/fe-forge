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
});
