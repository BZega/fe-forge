import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ExamDraft } from '../services/seed-mapper-state.service';
import { ExamDialogComponent } from './exam-dialog.component';
import { toGrowth } from '../models/growth.models';
import { simulateExam } from '../models/deterministic-growth';

describe('ExamDialogComponent reclass mode', () => {
  let fixture: ComponentFixture<ExamDialogComponent>;
  let dialog: ExamDialogComponent;
  let confirmed: ExamDraft | null;

  const examGroups = [{ label: 'Intermediate', items: [{ id: 9, name: 'Sniper' }] }];
  const reclassGroups = [{ label: 'Base', items: [{ id: 1, name: 'Noble/Commoner' }] }];

  const open = (inputs: Record<string, unknown> = {}) => {
    fixture = TestBed.createComponent(ExamDialogComponent);
    dialog = fixture.componentInstance;
    fixture.componentRef.setInput('classGroups', examGroups);
    fixture.componentRef.setInput('reclassGroups', reclassGroups);
    Object.entries(inputs).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
    confirmed = null;
    dialog.confirmed.subscribe((draft) => (confirmed = draft));
    fixture.detectChanges();
  };
  const host = () => fixture.nativeElement as HTMLElement;

  it('opens the class lists at the rank usual for the level', () => {
    const groups = ['Beginner', 'Speciality', 'Advanced'].map((label, id) => ({ label, items: [{ id, name: label }] }));

    open({ classGroups: groups, reclassGroups: groups, level: 25 });
    expect(dialog.classFocus()).toBe('Speciality');
    expect(dialog.reclassFocus()).toBe('Speciality');

    fixture.componentRef.setInput('level', 50);
    expect(dialog.classFocus()).toBe('Advanced');
  });

  it('only needs a class to reclass, and emits a passed, no-roll branch', () => {
    open();
    dialog.setMode('reclass');
    fixture.detectChanges();

    expect(host().querySelector('.chance')).toBeNull();
    expect(dialog.canConfirm()).toBeFalse();

    dialog.classId.set(1);
    dialog.confirm();

    expect(confirmed!).toEqual({ classId: 1, chance: 100, passed: true, reclass: true });
  });

  it('clears the picked class when switching between exam and reclass', () => {
    open();
    dialog.classId.set(9);
    dialog.setMode('reclass');

    expect(dialog.classId()).toBeNull();
  });

  it('disables reclass when no classes are available and enables it when options exist', () => {
    open({ reclassGroups: [{ label: 'Base', items: [] }], context: 'Exam context' });
    const reclass = () => host().querySelectorAll<HTMLButtonElement>('.mode-option')[1];
    expect(reclass().disabled).toBeTrue();
    reclass().click();
    dialog.setMode('reclass');
    expect(dialog.reclassing()).toBeFalse();
    expect(host().querySelector('.dialog-context')!.textContent).toContain('Exam context');

    fixture.componentRef.setInput('reclassGroups', reclassGroups);
    fixture.detectChanges();
    expect(reclass().disabled).toBeFalse();
    reclass().click();
    fixture.detectChanges();
    expect(dialog.reclassing()).toBeTrue();
    expect(host().querySelector('.dialog-context')).toBeNull();
  });

  it('forces the result only when the known Str roll settles it, and leaves both open otherwise', () => {
    open({ strBounds: { lower: 55, upper: null } });
    dialog.classId.set(9);
    dialog.chanceText.set('47');
    fixture.detectChanges();

    const buttons = () => Array.from(host().querySelectorAll<HTMLButtonElement>('.outcome-option'));
    expect(host().querySelector('.known')!.textContent).toContain('above 55%');
    expect(buttons().map((button) => button.disabled)).toEqual([false, false]);
    expect(dialog.outcome()).toBeFalse();

    open();
    dialog.classId.set(9);
    dialog.chanceText.set('47');
    fixture.detectChanges();

    expect(buttons().every((button) => !button.disabled)).toBeTrue();
    buttons()[0].click();
    dialog.confirm();
    expect(confirmed!.passed).toBeTrue();
  });

  it('sets default chances for pass and fail and can confirm immediately', () => {
    open();
    dialog.classId.set(9);
    const buttons = () => Array.from(host().querySelectorAll<HTMLButtonElement>('.outcome-option'));
    const chance = () => host().querySelector<HTMLInputElement>('input[aria-label="Pass chance"]')!;
    buttons()[0].click();
    fixture.detectChanges();
    expect(chance().value).toBe('100');
    expect(dialog.canConfirm()).toBeTrue();
    dialog.confirm();
    expect(confirmed!).toEqual({ classId: 9, chance: 100, passed: true, reclass: false, keepClass: false });

    buttons()[1].click();
    fixture.detectChanges();
    expect(chance().value).toBe('1');
    expect(dialog.canConfirm()).toBeTrue();
    dialog.confirm();
    expect(confirmed!).toEqual({ classId: 9, chance: 1, passed: false, reclass: false, keepClass: false });
    dialog.setChance('35');
    expect(dialog.chance()).toBe(35);
  });

  it('disables a default outcome when known rolls make its chance impossible', () => {
    open({ strBounds: { lower: null, upper: 1 } });
    const fail = host().querySelector<HTMLButtonElement>('.outcome-option--fail')!;
    expect(fail.disabled).toBeTrue();
    expect(host().querySelector('.hint--locked')!.textContent).toContain('fail at 1%');
  });

  it('uses the seed exam roll instead of Strength bounds and updates the predicted result with the chance', () => {
    const predict = (chance: number) => ({ ...simulateExam(1, chance), roll: 429_999, passed: chance > 42 });
    open({ predictExam: predict, strBounds: { lower: 80, upper: null } });
    dialog.classId.set(9);
    fixture.detectChanges();
    expect(host().querySelector('.known')!.textContent).toContain('42%');
    expect(host().textContent).not.toContain('Known Str roll');
    expect(dialog.outcome()).toBeNull();
    expect(dialog.passUnavailable()).toBeFalse();

    dialog.setChance('43');
    fixture.detectChanges();
    expect(host().querySelector('.known')!.textContent).toContain('Pass');
    expect(dialog.outcome()).toBeTrue();
    dialog.setChance('42');
    fixture.detectChanges();
    expect(host().querySelector('.known')!.textContent).toContain('Fail');
    expect(dialog.outcome()).toBeFalse();
    dialog.confirm();
    expect(confirmed!.passed).toBeFalse();
  });

  it('automatically passes Dancer and Divine exams selected from the class list or floor table', () => {
    const groups = [
      { label: 'Advanced', items: [{ id: 2, name: 'Dancer' }, { id: 3, name: 'Warrior' }] },
      { label: 'Divine', items: [{ id: 4, name: 'The Blade' }] },
    ];
    open({ classGroups: groups, floorSuggestions: [{ id: 2, name: 'Dancer', boosts: toGrowth({ def: 1 }) }] });
    host().querySelector<HTMLButtonElement>('.floor-notice button')!.click();
    fixture.detectChanges();
    host().querySelector<HTMLButtonElement>('.floor-class')!.click();
    fixture.detectChanges();
    expect(host().querySelector('.floor-popover')).toBeNull();
    const chance = () => host().querySelector<HTMLInputElement>('input[aria-label="Pass chance"]')!;
    expect(chance().value).toBe('100');
    expect(chance().disabled).toBeTrue();
    expect(host().querySelector<HTMLButtonElement>('.outcome-option--fail')!.disabled).toBeTrue();
    expect(dialog.outcome()).toBeTrue();
    expect(dialog.canConfirm()).toBeTrue();
    dialog.setChance('20');
    dialog.selectOutcome(false);
    dialog.confirm();
    expect(confirmed!).toEqual({ classId: 2, chance: 100, passed: true, reclass: false, keepClass: false });

    dialog.selectClass(3);
    fixture.detectChanges();
    expect(chance().disabled).toBeFalse();
    expect(chance().value).toBe('');
    expect(dialog.canConfirm()).toBeFalse();
    dialog.selectClass(4);
    fixture.detectChanges();
    expect(chance().value).toBe('100');
    expect(dialog.outcome()).toBeTrue();
    expect(dialog.canConfirm()).toBeTrue();
  });

  it('opens floor classes as an overlay and closes it without closing the exam', () => {
    open({ floorSuggestions: [{ id: 9, name: 'Sniper', boosts: toGrowth({ def: 1 }) }] });
    const closed = jasmine.createSpy('closed');
    dialog.closed.subscribe(closed);
    const trigger = host().querySelector<HTMLButtonElement>('.floor-notice button')!;
    const show = () => { trigger.click(); fixture.detectChanges(); };
    show();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(host().querySelector('.dialog .floor-popover')).toBeNull();
    host().querySelector<HTMLButtonElement>('.floor-header button')!.click();
    fixture.detectChanges();
    expect(host().querySelector('.floor-popover')).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    show();
    host().querySelector<HTMLElement>('.floor-overlay')!.click();
    fixture.detectChanges();
    expect(host().querySelector('.floor-popover')).toBeNull();
    expect(closed).not.toHaveBeenCalled();
    show();
    dialog.close();
    fixture.detectChanges();
    expect(host().querySelector('.floor-popover')).toBeNull();
    expect(closed).not.toHaveBeenCalled();
  });

  it('anchors floor classes after helper-text changes and keeps them inside a resized mobile viewport', () => {
    open({ context: 'Exam context.', floorSuggestions: [{ id: 9, name: 'Sniper', boosts: toGrowth({ def: 1 }) }] });
    const frame = document.createElement('iframe');
    frame.style.width = '320px';
    frame.style.height = '700px';
    document.body.appendChild(frame);
    const doc = frame.contentDocument!;
    for (const style of document.querySelectorAll('style')) doc.head.appendChild(style.cloneNode(true));
    const sizing = doc.createElement('style');
    sizing.textContent = 'body { margin: 0; } *, *::before, *::after { box-sizing: border-box; }';
    doc.head.appendChild(sizing);
    doc.body.appendChild(host());
    try {
      const trigger = host().querySelector<HTMLButtonElement>('.floor-notice button')!;
      trigger.click();
      fixture.detectChanges();
      const panel = host().querySelector<HTMLElement>('.floor-popover')!;
      const before = panel.getBoundingClientRect();
      expect(before.top).toBeCloseTo(trigger.getBoundingClientRect().bottom + 6, 0);
      expect(before.left).toBeGreaterThanOrEqual(16);
      expect(before.right).toBeLessThanOrEqual(304);

      fixture.componentRef.setInput('context', 'The exam occurs before this level-up and class growths apply afterward. '.repeat(3));
      fixture.detectChanges();
      doc.defaultView!.dispatchEvent(new Event('resize'));
      const updated = panel.getBoundingClientRect();
      expect(updated.top).toBeCloseTo(trigger.getBoundingClientRect().bottom + 6, 0);
      expect(updated.top).not.toBeCloseTo(before.top, 0);

      const exam = host().querySelector<HTMLElement>('.dialog')!;
      exam.style.maxHeight = '280px';
      exam.scrollTop = 40;
      exam.dispatchEvent(new Event('scroll'));
      expect(panel.getBoundingClientRect().top).toBeCloseTo(trigger.getBoundingClientRect().bottom + 6, 0);

      frame.style.height = '300px';
      doc.defaultView!.dispatchEvent(new Event('resize'));
      const resized = panel.getBoundingClientRect();
      expect(resized.top).toBeGreaterThanOrEqual(16);
      expect(resized.bottom).toBeLessThanOrEqual(284);
      expect(resized.left).toBeGreaterThanOrEqual(16);
      expect(resized.right).toBeLessThanOrEqual(304);
      panel.querySelector<HTMLButtonElement>('.floor-class')!.click();
      fixture.detectChanges();
      expect(dialog.classId()).toBe(9);
      expect(host().querySelector('.floor-popover')).toBeNull();
      expect(doc.activeElement).toBe(trigger);
    } finally {
      fixture.destroy();
      frame.remove();
    }
  });

  it('normalizes an existing guaranteed exam without changing reclass behavior', () => {
    const groups = [{ label: 'Divine', items: [{ id: 4, name: 'The Blade' }] }];
    open({ classGroups: groups, initial: { classId: 4, chance: 25, passed: false } });
    expect(dialog.chance()).toBe(100);
    expect(dialog.outcome()).toBeTrue();
    dialog.confirm();
    expect(confirmed!).toEqual({ classId: 4, chance: 100, passed: true, reclass: false, keepClass: false });

    open({ reclassGroups: groups, initialMode: 'reclass', initial: { classId: 4, chance: 25, passed: false } });
    expect(dialog.guaranteedExam()).toBeFalse();
    dialog.confirm();
    expect(confirmed!).toEqual({ classId: 4, chance: 100, passed: true, reclass: true });
  });

  it('marks exams as not reclassing', () => {
    open();
    dialog.classId.set(9);
    dialog.chanceText.set('40');
    dialog.passed.set(true);
    dialog.confirm();

    expect(confirmed!).toEqual({ classId: 9, chance: 40, passed: true, reclass: false, keepClass: false });
  });

  it('offers "Switch to new class" on a pass, ticked by default, and can keep the current class', () => {
    open();
    dialog.classId.set(9);
    dialog.chanceText.set('40');
    const toggle = () => host().querySelector<HTMLInputElement>('.switch-class input');

    dialog.passed.set(false);
    fixture.detectChanges();
    expect(toggle()).toBeNull();

    dialog.passed.set(true);
    fixture.detectChanges();
    expect(toggle()!.checked).toBeTrue();
    expect(host().querySelector('.switch-class')!.textContent).toContain('Switch to new class');

    toggle()!.click();
    fixture.detectChanges();
    dialog.confirm();

    expect(confirmed!).toEqual({ classId: 9, chance: 40, passed: true, reclass: false, keepClass: true });
  });

  it('shows a saved keep-class pass unticked when editing', () => {
    open({ canSwitchMode: false, initial: { classId: 9, chance: 40, passed: true, keepClass: true } });

    expect(host().querySelector<HTMLInputElement>('.switch-class input')!.checked).toBeFalse();
  });

  it('hides the Exam/Reclass switch when editing', () => {
    open({ initialMode: 'reclass', canSwitchMode: false, initial: { classId: 1, chance: 100, passed: true } });

    expect(host().querySelector('.mode')).toBeNull();
    expect(dialog.reclassing()).toBeTrue();
    expect(dialog.classId()).toBe(1);
  });
});
