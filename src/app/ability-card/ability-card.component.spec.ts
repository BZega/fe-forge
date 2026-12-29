import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AbilityCardComponent, AbilityCardEntry } from './ability-card.component';

describe('AbilityCardComponent', () => {
  let fixture: ComponentFixture<AbilityCardComponent>;
  let host: HTMLElement;

  const base: AbilityCardEntry = {
    id: 1, name: 'Test Art', description: 'Base effect.', isCombatArt: true,
    mt: '8', hit: '-30', crit: '0', range: '1',
  };
  const upgraded: AbilityCardEntry = {
    ...base, id: 2, name: 'Test Art+', description: 'Upgraded effect.', mt: '+10',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [AbilityCardComponent] });
    fixture = TestBed.createComponent(AbilityCardComponent);
    fixture.componentRef.setInput('ability', base);
    fixture.componentRef.setInput('variants', [base, upgraded]);
    host = fixture.nativeElement;
    fixture.detectChanges();
  });

  it('starts collapsed and opens its description and combat stats', () => {
    const details = host.querySelector('details')!;
    expect(details.open).toBeFalse();
    details.querySelector('summary')!.click();
    fixture.detectChanges();
    expect(details.open).toBeTrue();
    expect(host.querySelector('.ability-card-description')!.textContent).toContain('Base effect.');
    expect(Array.from(host.querySelectorAll('.ability-card-stats dt')).map((item) => item.textContent?.trim()))
      .toEqual(['Mt', 'Hit', 'Crit', 'Rng']);
  });

  it('offers plus variants and highlights improved combat stats', () => {
    fixture.componentRef.setInput('ability', upgraded);
    fixture.detectChanges();
    expect(host.querySelector<HTMLSelectElement>('.ability-variant')!.value).toBe('Test Art+');
    expect(host.querySelector('.ability-card-stats dd.stat-bonus')!.textContent).toBe('+10');
  });

  it('keeps details visible without a disclosure on resource cards', () => {
    fixture.componentRef.setInput('alwaysExpanded', true);
    fixture.detectChanges();
    expect(host.querySelector('details')).toBeNull();
    expect(host.querySelector('.ability-card-description')!.textContent).toContain('Base effect.');
  });

  it('uses the same framed details for expanded and resource cards', () => {
    document.body.appendChild(host);
    try {
      host.querySelector('summary')!.click();
      const body = host.querySelector<HTMLElement>('.ability-card-body')!;
      const background = getComputedStyle(body).backgroundImage;
      expect(getComputedStyle(body).borderTopStyle).toBe('solid');
      expect(getComputedStyle(body.querySelector('.ability-card-stats > div')!).borderBottomStyle).toBe('solid');
      fixture.componentRef.setInput('alwaysExpanded', true);
      fixture.detectChanges();
      expect(getComputedStyle(host.querySelector('.ability-card-body')!).backgroundImage).toBe(background);
    } finally {
      host.remove();
    }
  });

  it('centers standard combat stats beneath a full-width description divider', () => {
    host.style.width = '400px';
    document.body.appendChild(host);
    try {
      host.querySelector('summary')!.click();
      const checkLayout = () => {
        const body = host.querySelector<HTMLElement>('.ability-card-body')!.getBoundingClientRect();
        const stats = host.querySelector<HTMLElement>('.ability-card-stats--standard')!.getBoundingClientRect();
        expect(stats.width).toBeLessThan(body.width * 0.6);
        expect((stats.left + stats.right) / 2).toBeCloseTo((body.left + body.right) / 2, 0);
        expect(getComputedStyle(host.querySelector('.ability-card-description')!).borderBottomStyle).toBe('solid');
      };
      checkLayout();
      fixture.componentRef.setInput('alwaysExpanded', true);
      fixture.detectChanges();
      checkLayout();

      fixture.componentRef.setInput('ability', {
        ...base,
        statColumns: [[{ label: 'Atk', value: '25' }], [{ label: 'Req', value: '3 Bars' }]],
      });
      fixture.detectChanges();
      expect(host.querySelector('.ability-card-stats--standard')).toBeNull();
      expect(host.querySelectorAll('.ability-card-stat-columns .ability-card-stats').length).toBe(2);
      expect(host.querySelector('.ability-card-stat-columns')!.textContent).toContain('Req3 Bars');
    } finally {
      host.remove();
    }
  });

  it('uses the combat art category icon while leaving abilities unchanged', () => {
    fixture.componentRef.setInput('ability', { ...base, category: 'Spears' });
    fixture.detectChanges();
    expect(host.querySelector('summary img')?.getAttribute('src')).toBe('icons/combat-arts/spear.png');
    fixture.componentRef.setInput('ability', { ...base, category: 'Authority' });
    fixture.detectChanges();
    expect(host.querySelector('summary img')?.getAttribute('src')).toBe('icons/combat-arts/support.png');
    fixture.componentRef.setInput('ability', { ...base, isCombatArt: false, category: 'Spears' });
    fixture.detectChanges();
    expect(host.querySelector('summary img')).toBeNull();
  });
});