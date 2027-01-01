import { TestBed } from '@angular/core/testing';
import { StatTooltipComponent } from './stat-tooltip.component';

describe('StatTooltipComponent', () => {
  it('styles stat breakdowns consistently and keeps their values readable on narrow screens', () => {
    const fixture = TestBed.createComponent(StatTooltipComponent);
    fixture.componentRef.setInput('id', 'test-stat');
    fixture.componentRef.setInput('description', 'Dexterity. Determines hit rate and frequency of critical hits.');
    fixture.componentRef.setInput('breakdown', {
      base: '20',
      bonuses: [
        { label: 'Class', value: '+1', highlighted: false },
        { label: 'Assigned', value: '+1', highlighted: true },
        { label: 'Modifier', value: '-2', highlighted: false },
      ],
    });
    const host = fixture.nativeElement as HTMLElement;
    host.style.cssText = 'position:static;visibility:visible;max-width:220px';
    document.body.appendChild(host);
    try {
      fixture.detectChanges();
      expect(host.classList.contains('stat-tooltip--stats')).toBeTrue();
      expect(host.textContent).toContain('Base Value 20 Class +1 Assigned +1 Modifier -2');
      expect(host.querySelector('.stat-popover-bonus')!.textContent).toBe('+1');
      expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth + 1);
      const bounds = host.getBoundingClientRect();
      for (const pair of Array.from(host.querySelectorAll<HTMLElement>('.stat-tooltip-pair'))) {
        const rect = pair.getBoundingClientRect();
        expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
        expect(rect.right).toBeLessThanOrEqual(bounds.right);
      }

      fixture.componentRef.setInput('showStats', false);
      fixture.detectChanges();
      expect(host.classList.contains('stat-tooltip--stats')).toBeFalse();
      expect(host.querySelector('.sheet-description--stats')).toBeNull();
    } finally {
      host.remove();
    }
  });
});
