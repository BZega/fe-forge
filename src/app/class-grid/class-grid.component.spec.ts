import { TestBed } from '@angular/core/testing';
import unitData from '../data/units.json';
import { GrowthDataService } from '../services/growth-data.service';
import { SpoilerService } from '../services/spoiler.service';
import { ClassGridComponent } from './class-grid.component';

describe('ClassGridComponent', () => {
  it('uses the unit origin and hides female-only classes for male units', () => {
    TestBed.configureTestingModule({ imports: [ClassGridComponent] });
    const api = TestBed.inject(GrowthDataService);
    TestBed.inject(SpoilerService).setAllHidden(false);
    const fixture = TestBed.createComponent(ClassGridComponent);
    const cai = api.unitById(unitData.find((unit) => unit.name === 'Cai')!.id)!;
    fixture.componentRef.setInput('unit', cai);
    fixture.detectChanges();

    const labels = Array.from(fixture.nativeElement.querySelectorAll('.class-icon'), (element) =>
      (element as HTMLElement).getAttribute('aria-label'));
    expect(labels).toContain(`${cai.origin}, owned`);
    expect(labels).not.toContain('Winged Soldier, not owned');
    expect(labels).not.toContain('Celestial Trooper, not owned');
    expect(labels).not.toContain('Badhbh Cath, not owned');
  });
});
