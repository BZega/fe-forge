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