import { TestBed } from '@angular/core/testing';
import { simulateExam, simulateLevelUp } from '../models/deterministic-growth';
import { toGrowth } from '../models/growth.models';
import { RngDetailsDialogComponent } from './rng-details-dialog.component';

describe('RngDetailsDialogComponent', () => {
  it('shows whole-percent rolls in display order and only final gains use level-up indicators', () => {
    const rates = toGrowth({ hp: 150, str: 50, spd: 30, def: 10 });
    const room = toGrowth({ hp: 99, str: 99, spd: 99, dex: 99, def: 99 });
    const growth = {
      ...simulateLevelUp(1, rates, room, 2),
      effectiveGrowthRates: rates,
      attempts: [
        {
          rolls: { hp: 759_999, str: 1, spd: 999_999 },
          gains: toGrowth({ hp: 1, str: 1 }),
          distinctStatCount: 2,
          accepted: false,
        },
        {
          rolls: { hp: 499_999, str: 500_000, spd: 300_000 },
          gains: toGrowth({ hp: 2 }),
          distinctStatCount: 1,
          accepted: true,
        },
      ],
      finalGains: toGrowth({ hp: 2, def: 1 }),
      guaranteedGains: toGrowth({ def: 1 }),
      guaranteedStats: ['def' as const],
    };
    TestBed.configureTestingModule({ imports: [RngDetailsDialogComponent] });
    const fixture = TestBed.createComponent(RngDetailsDialogComponent);
    fixture.componentRef.setInput('details', {
      title: 'Level 2',
      growth,
      observed: { hp: false, str: false, mag: false, spd: false, dex: false, def: true, res: false, lck: false, cha: false },
    });
    fixture.detectChanges();

    const rows = Array.from(fixture.nativeElement.querySelectorAll('tbody tr')) as HTMLTableRowElement[];
    expect(rows.map((row) => row.querySelector('th')!.textContent!.trim()))
      .toEqual(['HP', 'Str', 'Mag', 'Spd', 'Dex', 'Def', 'Res', 'Lck', 'Cha']);
    expect(fixture.nativeElement.querySelector('thead')!.textContent).not.toContain('Recorded');
    expect(rows[0].classList.contains('conflict')).toBeTrue();
    expect(rows[5].classList.contains('conflict')).toBeFalse();
    const cells = (index: number) => rows[index].querySelectorAll('td');
    expect(cells(0)[1].textContent!.trim()).toBe('75%');
    expect(cells(0)[1].classList.contains('hit')).toBeFalse();
    expect(cells(0)[2].textContent!.trim()).toBe('49%');
    expect(cells(0)[2].classList.contains('hit')).toBeTrue();
    expect(cells(1)[1].textContent!.trim()).toBe('00%');
    expect(cells(1)[1].classList.contains('hit')).toBeTrue();
    expect(cells(1)[2].classList.contains('hit')).toBeFalse();
    expect(cells(3)[1].textContent!.trim()).toBe('99%');
    expect(cells(3)[2].classList.contains('hit')).toBeFalse();
    expect(cells(4)[1].textContent!.trim()).toBe('—');
    expect(fixture.nativeElement.querySelectorAll('td.discarded b, td:not(.discarded) b').length).toBe(0);
    expect(cells(0)[3].querySelector('.stat-bonus--gain')!.textContent!.trim()).toBe('+2');
    expect(cells(5)[3].querySelector('.stat-bonus--gain')!.textContent!.trim()).toBe('+1');
    expect(cells(5)[3].textContent).toContain('fallback');
  });

  it('shows exam rolls as whole percentages without changing the predicted result', () => {
    const result = { ...simulateExam(1, 10), roll: 99_999, passed: true };
    TestBed.configureTestingModule({ imports: [RngDetailsDialogComponent] });
    const fixture = TestBed.createComponent(RngDetailsDialogComponent);
    fixture.componentRef.setInput('details', { title: 'Exam', exam: { result, chance: 10 } });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('09%');
    expect(text).toContain('Pass');
    expect(text).not.toContain('9.9999');
  });
});
