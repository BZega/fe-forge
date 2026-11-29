import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { GrowthDataService } from '../services/growth-data.service';
import { PlanEntry } from './class-plan.component';
import { ClassPlanComponent } from './class-plan.component';

describe('ClassPlanComponent fixed classes', () => {
  it('forces every step to the character class and blocks reclassing', async () => {
    TestBed.configureTestingModule({ imports: [ClassPlanComponent] });
    const api = TestBed.inject(GrowthDataService);
    const units = await firstValueFrom(api.getUnits());
    const classes = await firstValueFrom(api.getClasses());
    const fixture = TestBed.createComponent(ClassPlanComponent);
    const klapka = units.find((unit) => unit.name === 'Klapka')!;
    const soldier = classes.find((unitClass) => unitClass.name === 'Soldier')!;
    const guardian = classes.find((unitClass) => unitClass.name === 'Guardian')!;
    const initialPlan: PlanEntry[] = [
      { id: 1, classId: soldier.id, fromLevel: 1, mountId: null, bondLevel: null },
      { id: 2, classId: soldier.id, fromLevel: 20, mountId: null, bondLevel: null },
    ];
    fixture.componentRef.setInput('unit', klapka);
    fixture.componentRef.setInput('joiningClassName', 'Soldier');
    fixture.componentRef.setInput('initialPlan', initialPlan);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const plan = fixture.componentInstance;
    expect(plan.startClassId()).toBe(guardian.id);
    expect(plan.steps().map((step) => step.unitClass.name)).toEqual(['Guardian', 'Guardian']);
    expect(plan.classGroups(99).flatMap((group) => group.classes.map((unitClass) => unitClass.name))).toEqual(['Guardian']);
    expect(plan.canAddClass()).toBeFalse();
  });
});
