import { TestBed } from '@angular/core/testing';
import { computed, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import unitClassData from '../data/unit-classes.json';
import classAbilityData from '../data/class-abilities.json';
import unitData from '../data/units.json';
import { CLASS_LEVEL_CONFIGS, mountBonusAt, mountGrowthAt, scaleGrowth, STAT_KEYS, StatKey, sumGrowth, toGrowth, Unit, UnitClass, ZERO_GROWTH } from '../models/growth.models';
import { SeedMapperStateService } from '../services/seed-mapper-state.service';
import { SeedSerializerService } from '../services/seed-serializer.service';
import { RecruitmentDataService } from '../services/recruitment-data.service';
import { SeedMapperPageComponent } from '../seed-mapper-page/seed-mapper-page.component';
import { SeedTimelineComponent } from './seed-timeline.component';
import { EquipmentDialogComponent } from '../equipment-dialog/equipment-dialog.component';
import { PickerDialogComponent } from '../picker-dialog/picker-dialog.component';
import { SearchableSelectComponent } from '../searchable-select/searchable-select.component';
import { migrateSave } from '../models/seed-save';
import { ITEMS } from '../models/equipment';
import { MAX_LEVEL } from '../services/seed-mapper-state.service';
import { SwipeDirective } from '../swipe.directive';
import { installTooltipDismissal } from '../tooltip-dismissal';

const classes = unitClassData as UnitClass[];
const classId = (name: string) => classes.find((unitClass) => unitClass.name === name)!.id;
const unitId = (name: string) => (unitData as Pick<Unit, 'id' | 'name'>[]).find((unit) => unit.name === name)!.id;

describe('Seed timeline branches', () => {
  let page: SeedMapperPageComponent;
  let state: SeedMapperStateService;

  const seed = () => state.seedMap().sections[0];
  const view = (sectionId: number) => page.sectionViews().find((candidate) => candidate.section.id === sectionId)!;
  const seedView = () => page.sectionViews()[0];
  const lv12 = () => seed().rows[10].id;
  const exam = (name: string, passed = true) =>
    state.addBranch(seed().id, lv12(), { classId: classId(name), chance: 40, passed })!;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [SeedMapperPageComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(SeedMapperPageComponent);
    page = fixture.componentInstance;
    state = TestBed.inject(SeedMapperStateService);
    state.reset();
    state.setUnit(unitId('Cai'));

    for (let index = 0; index < 12; index++) {
      state.addLevel(seed().id);
    }
  });

  it('lets several exams branch off at the same level, all using one roll and sharing the level ups after it', () => {
    const diviner = view(exam('Diviner'));
    const gladiator = view(exam('Gladiator'));
    const failed = view(exam('Diviner', false));

    for (const branch of [diviner, gladiator, failed]) {
      expect(branch.exam!.slot).toBe(page.slotOf(seedView(), 11));
      expect(page.slotOf(branch, 0)).toBe(page.slotOf(seedView(), 12));
      expect(page.levelOf(branch, 0)).toBe(13);
    }
  });

  it('makes a reclass a branch that uses no roll, so its first level up shares the roll of the level it replaces', () => {
    const reclass = view(
      state.addBranch(seed().id, lv12(), { classId: classId('Gladiator'), chance: 0, passed: true, reclass: true })!,
    );

    expect(reclass.title).toBe('Reclass 1');
    expect(reclass.exam).toBeNull();
    expect(reclass.classId).toBe(classId('Gladiator'));
    expect(page.levelOf(reclass, 0)).toBe(13);
    expect(page.slotOf(reclass, 0)).toBe(page.slotOf(seedView(), 11));
  });

  it('has a level up with the same roll and growth rates follow the one that holds the marks', () => {
    const failed = view(exam('Diviner', false));
    const owner = page.rowOwner(failed, 0);

    expect(owner.view.section.id).toBe(seed().id);
    expect(owner.rowIndex).toBe(12);

    page.setSharedMark(failed, 0, 'str', true);

    expect(seed().rows[12].marks.str).toBe(1);
    expect(view(failed.section.id).section.rows[0].marks.str).toBe(1);
    expect(page.rowOwner(view(exam('Gladiator')), 0).view.section.id).not.toBe(seed().id);
  });

  it('keeps reclass branches and same-level exams as branches through save and load', () => {
    const last = seed().rows.at(-1)!.id;
    state.addBranch(seed().id, last, { classId: classId('Diviner'), chance: 40, passed: true });
    state.addBranch(seed().id, last, { classId: classId('Gladiator'), chance: 60, passed: false });
    state.addBranch(seed().id, lv12(), { classId: classId('Gladiator'), chance: 0, passed: true, reclass: true });

    const serializer = TestBed.inject(SeedSerializerService);
    const loaded = serializer.fromDto(serializer.toDto(state.snapshot()));
    state.reset();
    state.restore(loaded, null);

    const branches = state.seedMap().sections.slice(1);
    expect(branches.length).toBe(3);
    expect(branches.map((section) => section.exam!.reclass === true)).toEqual([false, false, true]);
    expect(page.sectionViews().map((candidate) => candidate.title)).toEqual(['Seed', 'Exam 1', 'Exam 2', 'Reclass 1']);
  });

  it('can pass an exam but stay in the current class, unlocking the exam class without its base stats', () => {
    state.addAvailableClass(classId('Gladiator'));
    state.setClass(seed().id, classId('Gladiator'));
    const stayed = view(
      state.addBranch(seed().id, lv12(), { classId: classId('Ornius Rider'), chance: 40, passed: true, keepClass: true })!,
    );
    const switched = view(exam('Ornius Rider'));

    expect(stayed.classId).toBe(classId('Gladiator'));
    expect(switched.classId).toBe(classId('Ornius Rider'));
    expect(page.availableClasses(stayed).map((unitClass) => unitClass.name)).toContain('Ornius Rider');
    expect(Object.values(page.examBoostOf(stayed)).every((boost) => boost === 0)).toBeTrue();
    expect(page.rollsAt(stayed.exam!.slot)[1].text).toBe('≤40%');

    state.addExamLevel(seed().id, { classId: classId('Diviner'), chance: 30, passed: true, keepClass: true });
    expect(page.rowClassId(seedView(), seed().rows.length - 1)).toBe(classId('Gladiator'));

    const serializer = TestBed.inject(SeedSerializerService);
    const loaded = serializer.fromDto(serializer.toDto(state.snapshot()));
    state.reset();
    state.restore(loaded, null);

    expect(state.seedMap().sections[1].exam!.keepClass).toBeTrue();
    expect(seed().rows.at(-1)!.exam!.keepClass).toBeTrue();
  });

  describe('bad level ups', () => {
    const str = STAT_KEYS.indexOf('str');
    const mark = (sectionId: number, rowIndex: number, ...stats: StatKey[]) => {
      const row = state.seedMap().sections.find((section) => section.id === sectionId)!.rows[rowIndex];
      stats.forEach((stat) => state.toggleStat(sectionId, row.id, stat));
    };
    const lv13Slot = () => page.slotOf(seedView(), 11);

    it("shows '?' for a roll only a 1–2 stat level up used, and doesn't force an exam on it", () => {
      mark(seed().id, 11, 'hp', 'def');

      expect(page.rollsAt(lv13Slot())[str].text).toBe('?');
      page.openBranchAt(seedView(), 11);
      expect(page.examDialog()!.strBounds).toEqual({ lower: null, upper: null });

      mark(seed().id, 11, 'spd');
      const strGrowth = page.rowGrowth(seedView(), 11)!.str;

      expect(page.rollsAt(lv13Slot())[str].text).toBe(`>${strGrowth}%`);
      page.openBranchAt(seedView(), 11);
      expect(page.examDialog()!.strBounds).toEqual({ lower: strGrowth, upper: null });
    });

    it('fills the other level ups on a roll in once one reliable (3+ stat) level up used it', () => {
      const easyStr = { ...ZERO_GROWTH, str: 100 };
      const blank = { id: -1, marks: { ...ZERO_GROWTH } };
      const autoStr = () => page.effectiveRow(easyStr, blank, lv13Slot()).auto.str;

      mark(seed().id, 11, 'str', 'def');
      expect(autoStr()).toBeFalse();

      state.addAvailableClass(classId('Hunter'));
      const hunter = state.addBranch(seed().id, lv12(), { classId: classId('Hunter'), chance: 0, passed: true, reclass: true })!;
      mark(hunter, 0, 'str', 'dex', 'def');

      expect(page.slotOf(view(hunter), 0)).toBe(lv13Slot());
      expect(autoStr()).toBeTrue();
    });
  });

  it("doesn't offer a class another branch at the same level already took", () => {
    exam('Ornius Rider');
    page.openBranchAt(seedView(), 11);
    const names = page.examDialog()!.classGroups.flatMap((group) => group.items.map((item) => item.name));

    expect(names).not.toContain('Ornius Rider');
    expect(names).toContain('Diviner');
  });

  it('only offers exam classes unlocked by the level, and tells the dialog that level', () => {
    const ranks = () => page.examDialog()!.classGroups.map((group) => group.label);

    page.openBranchAt(seedView(), 11);
    expect(page.examDialog()!.level).toBe(13);
    expect(page.examDialog()!.title).toBe('Branch for Lv 13 Growth');
    expect(page.examDialog()!.context).toBe('');
    expect(ranks()).not.toContain('Speciality');

    for (let index = 0; index < 4; index++) {
      state.addLevel(seed().id);
    }

    page.openBranchAt(seedView(), 14);
    expect(page.examDialog()!.level).toBe(16);
    expect(page.examDialog()!.title).toBe('Branch for Lv 16 Growth');
    expect(ranks()).toContain('Speciality');
  });

  it('lets an exam action add another exam at a level that already branches', () => {
    exam('Diviner');

    expect(page.canTakeExamAtRow(seedView(), 11)).toBeTrue();
    page.openExamAt(seedView(), 11);
    page.onExamConfirmed({ classId: classId('Gladiator'), chance: 40, passed: true });

    const branches = state.seedMap().sections.filter((section) => section.exam?.afterRowId === lv12());
    expect(branches.map((section) => section.exam!.classId)).toEqual([classId('Diviner'), classId('Gladiator')]);
  });

  it('projects stats from the end of a branch, in the class it ends in', () => {
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 10));
    state.toggleStat(seed().id, seed().rows[0].id, 'str');
    const branch = view(exam('Gladiator'));

    expect(page.canProject(branch)).toBeTrue();
    page.openProjection(branch);

    const start = page.projection()!.start;
    expect(page.projection()!.unit.name).toBe('Cai');
    expect(start.level).toBe(page.endLevelOf(branch));
    expect(start.className).toBe('Gladiator');
    expect(start.stats.str).toBe(11 + page.examBoostOf(branch).str);
  });
});

describe('SeedTimelineComponent', () => {
  let state: SeedMapperStateService;

  const seed = () => state.seedMap().sections[0];

  const render = (beta = true) => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [SeedMapperPageComponent],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(SeedMapperPageComponent);
    fixture.componentInstance.betaView.set(beta);
    state = TestBed.inject(SeedMapperStateService);
    state.reset();
    state.setUnit(unitId('Cai'));
    state.addLevel(seed().id);
    state.addLevel(seed().id);
    fixture.detectChanges();

    return { fixture, page: fixture.componentInstance, host: fixture.nativeElement as HTMLElement };
  };
  const toggleButton = (host: HTMLElement, label: string) =>
    Array.from(host.querySelectorAll<HTMLButtonElement>('.timeline-actions button')).find((button) =>
      button.textContent!.includes(label),
    );

  for (const kind of ['inline', 'branch'] as const) {
    it(`dismisses a ${kind} exam tooltip on a later touch or scroll, even without focus`, () => {
      const hoverScreen = window.matchMedia('(max-width: 0px)');
      spyOn(window, 'matchMedia').and.returnValue(hoverScreen);
      const { fixture, page, host } = render();
      if (kind === 'inline') {
        state.setInlineExam(seed().id, seed().rows[0].id, { classId: classId('Gladiator'), chance: 40, passed: true });
      } else {
        page.timelineFocusId.set(state.addBranch(seed().id, seed().rows[0].id,
          { classId: classId('Gladiator'), chance: 40, passed: true })!);
      }
      document.body.appendChild(host);
      fixture.detectChanges();
      const uninstall = installTooltipDismissal(document);
      try {
        const button = () => host.querySelector<HTMLButtonElement>(
          kind === 'inline' ? '.tgrid-event' : '.tgrid-fork .chip--event',
        )!;
        const tap = (target: HTMLElement) => {
          target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
          target.click();
          fixture.detectChanges();
        };
        tap(button());
        expect(button().getAttribute('aria-expanded')).toBe('true');
        expect(document.activeElement).not.toBe(button());
        host.querySelector('.timeline')!.dispatchEvent(new Event('scroll'));
        fixture.detectChanges();
        expect(button().getAttribute('aria-expanded')).toBe('false');

        tap(button());
        document.dispatchEvent(new Event('scroll'));
        fixture.detectChanges();
        expect(button().getAttribute('aria-expanded')).toBe('false');

        tap(button());
        expect(button().getAttribute('aria-expanded')).toBe('true');
        host.querySelector('.timeline-picker')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
        fixture.detectChanges();
        expect(button().getAttribute('aria-expanded')).toBe('false');

        button().focus();
        tap(button());
        expect(button().getAttribute('aria-expanded')).toBe('true');
        tap(button());
        expect(button().getAttribute('aria-expanded')).toBe('false');
      } finally {
        uninstall();
        host.remove();
      }
    });
  }

  it('keeps an inline event tooltip open on desktop scroll and mouse interaction', () => {
    const hoverScreen = window.matchMedia('(max-width: 0px)');
    spyOn(window, 'matchMedia').and.returnValue(hoverScreen);
    const { fixture, host } = render();
    state.setInlineExam(seed().id, seed().rows[0].id, { classId: classId('Gladiator'), chance: 40, passed: true });
    document.body.appendChild(host);
    fixture.detectChanges();
    const uninstall = installTooltipDismissal(document);
    try {
      const button = host.querySelector<HTMLButtonElement>('.tgrid-event')!;
      button.click();
      fixture.detectChanges();
      document.dispatchEvent(new Event('scroll'));
      host.querySelector('.timeline-picker')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
      fixture.detectChanges();
      expect(button.getAttribute('aria-expanded')).toBe('true');
    } finally {
      uninstall();
      host.remove();
    }
  });

  it('guarantees 100%+ growth while respecting remaining base-stat room', () => {
    const { fixture, page, host } = render();
    const timeline = fixture.debugElement.query(By.directive(SeedTimelineComponent)).componentInstance as SeedTimelineComponent;
    const growth = { ...ZERO_GROWTH, str: 110 };
    spyOn(page, 'rowGrowth').and.returnValue(growth);
    const row = () => timeline.asLevel(timeline.items().find((item) => item.kind === 'level')!)!;
    const cell = () => host.querySelector<HTMLButtonElement>('.cell[aria-label="Str at Lv 2"]')!;

    state.setStartStat('str', 90);
    fixture.detectChanges();
    expect(row().marks.str).toBe(1);
    expect(cell().textContent!.trim()).toBe('+1');
    expect(page.isStatLockedAt(page.sectionViews()[0], 0, 'str')).toBeFalse();
    page.setSharedMark(page.sectionViews()[0], 0, 'str', 2);
    fixture.detectChanges();
    expect(row().marks.str).toBe(2);
    expect(cell().textContent!.trim()).toBe('+2');

    state.setStartStat('str', 98);
    fixture.detectChanges();
    expect(row().marks.str).toBe(1);
    expect(cell().disabled).toBeTrue();
    expect(page.isStatLockedAt(page.sectionViews()[0], 0, 'str')).toBeTrue();

    state.setStartStat('str', 99);
    fixture.detectChanges();
    expect(row().marks.str).toBe(0);
    expect(cell().textContent!.trim()).toBe('0');
    expect(cell().querySelector('.stat-bonus')).toBeNull();
    expect(page.isStatCappedAt(page.sectionViews()[0], 0, 'str')).toBeTrue();
  });

  for (const planner of [true, false]) {
    it(`animates gains only on the last edited row until adding a level in ${planner ? 'Planner' : 'Mapper'}`, () => {
      const { fixture, host } = render(planner);
      const cell = (stat: string, level: number) =>
        host.querySelector<HTMLButtonElement>(`.cell[aria-label="${stat} at Lv ${level}"]`)!;
      const hoppingGains = () => Array.from(host.querySelectorAll('.cell--hopping .stat-bonus--gain'));
      expect(hoppingGains().length).toBe(0);

      cell('Str', 2).click();
      fixture.detectChanges();
      cell('Mag', 2).click();
      fixture.detectChanges();
      expect(hoppingGains().length).toBe(2);
      expect(cell('Str', 2).textContent!.trim()).toBe('+1');

      cell('Mag', 2).click();
      fixture.detectChanges();
      expect(hoppingGains().length).toBe(1);
      cell('Str', 3).click();
      fixture.detectChanges();
      expect(hoppingGains()).toEqual([cell('Str', 3).querySelector('.stat-bonus--gain')!]);
      expect(cell('Str', 2).textContent!.trim()).toBe('+1');

      host.querySelector<HTMLButtonElement>('.timeline-footer button')!.click();
      fixture.detectChanges();
      expect(hoppingGains().length).toBe(0);
      expect(cell('Str', 4)).not.toBeNull();
    });
  }

  it('stops edited-row hops on document and nested scrolling, and restarts on another selection', () => {
    const { fixture, host } = render();
    document.body.appendChild(host);
    try {
      for (const [stat, scroller] of [
        ['Str', document],
        ['Mag', host.querySelector('.timeline')!],
      ] as const) {
        host.querySelector<HTMLButtonElement>(`.cell[aria-label="${stat} at Lv 2"]`)!.click();
        fixture.detectChanges();
        expect(host.querySelectorAll('.stat-bonus--hopping').length).toBeGreaterThan(0);
        scroller.dispatchEvent(new Event('scroll'));
        fixture.detectChanges();
        expect(host.querySelectorAll('.stat-bonus--hopping').length).toBe(0);
        expect(host.classList.contains('gain-hop-clock')).toBeFalse();
      }
    } finally {
      host.remove();
    }
  });

  it('hops and flashes gain arrows in sync at the peak, then rests for a second', () => {
    const { fixture, host } = render();
    document.body.appendChild(host);
    try {
      host.querySelector<HTMLButtonElement>('.cell[aria-label="Str at Lv 2"]')!.click();
      fixture.detectChanges();
      const gain = host.querySelector<HTMLElement>('.cell--hopping .stat-bonus--gain')!;
      const style = () => getComputedStyle(gain, '::after');
      expect(getComputedStyle(host).animationName).toBe('gain-hop');
      const animation = host.getAnimations({ subtree: true }).find(
        (candidate) => candidate instanceof CSSAnimation && candidate.animationName === 'gain-hop',
      )!;
      expect(animation).toBeDefined();
      animation.pause();
      const offsetAt = (time: number) => {
        animation.currentTime = time;
        return new DOMMatrixReadOnly(style().transform).m42;
      };
      expect(offsetAt(0)).toBe(0);
      const restingFilter = style().filter;
      offsetAt(200);
      expect(style().filter).toBe(restingFilter);
      const peak = offsetAt(300);
      const peakFilter = style().filter;
      expect(parseFloat(/brightness\(([\d.]+)\)/.exec(peakFilter)![1])).toBeGreaterThan(1);
      expect(parseFloat(/brightness\(([\d.]+)\)/.exec(peakFilter)![1])).toBeLessThanOrEqual(1.2);
      expect(parseFloat(/saturate\(([\d.]+)\)/.exec(peakFilter)![1])).toBeLessThan(1);
      expect(parseFloat(/saturate\(([\d.]+)\)/.exec(peakFilter)![1])).toBeGreaterThanOrEqual(0.9);
      expect(peak).toBeLessThan(0);
      const capHeight = parseFloat(style().height) - 1;
      expect(-peak / capHeight).toBeCloseTo(0.4, 2);
      expect(parseFloat(style().width) / parseFloat(style().height)).toBeCloseTo(12 / 15.8, 2);

      host.querySelector<HTMLButtonElement>('.cell[aria-label="Mag at Lv 2"]')!.click();
      fixture.detectChanges();
      const nextGain = host.querySelector<HTMLElement>('.cell[aria-label="Mag at Lv 2"] .stat-bonus--gain')!;
      expect(new DOMMatrixReadOnly(getComputedStyle(nextGain, '::after').transform).m42).toBeCloseTo(peak, 2);
      expect(getComputedStyle(nextGain, '::after').filter).toBe(peakFilter);
      expect(host.getAnimations().length).toBe(1);
      offsetAt(400);
      expect(style().filter).toBe(restingFilter);
      expect(offsetAt(601)).toBe(0);
      expect(style().filter).toBe(restingFilter);
      expect(offsetAt(1599)).toBe(0);
      expect(offsetAt(1900)).toBeLessThan(0);
    } finally {
      host.remove();
    }
  });

  it('uses equal-sided triangles with the lower base at the image baseline', () => {
    render();
    const icon = getComputedStyle(document.documentElement).getPropertyValue('--stat-level-gain-icon').trim();
    const source = decodeURIComponent(icon.slice(5, -2).split(',')[1]);
    const parsed = new DOMParser().parseFromString(source, 'image/svg+xml');
    const svg = document.importNode(parsed.documentElement, true);
    document.body.appendChild(svg);
    try {
      const triangles = Array.from(svg.querySelectorAll<SVGPathElement>('path'), (path) => path.getBBox());
      expect(triangles.length).toBe(2);
      for (const triangle of triangles) {
        expect(Math.hypot(triangle.width / 2, triangle.height)).toBeCloseTo(triangle.width, 2);
      }
      const imageHeight = Number(svg.getAttribute('viewBox')!.split(' ')[3]);
      expect(triangles[1].y + triangles[1].height).toBeCloseTo(imageHeight, 2);
    } finally {
      svg.remove();
    }
  });

  it('keeps signed gains and baseline-aligned indicators inside all nine cells at existing viewport sizes', () => {
    const { fixture, page, host } = render();
    const growth = { ...ZERO_GROWTH };
    STAT_KEYS.forEach((stat) => {
      growth[stat] = 110;
      state.setStartStat(stat, 20);
    });
    spyOn(page, 'rowGrowth').and.returnValue(growth);
    STAT_KEYS.forEach((stat) => page.setSharedMark(page.sectionViews()[0], 0, stat, 2));
    fixture.detectChanges();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;height:900px;border:0;visibility:hidden;pointer-events:none';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      const styles = doc.createElement('style');
      styles.textContent = Array.from(document.styleSheets, (sheet) =>
        Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n')).join('\n');
      doc.head.appendChild(styles);
      doc.body.replaceChildren(host.cloneNode(true));
      for (const width of [320, 390, 720, 1280]) {
        frame.style.width = `${width}px`;
        const cells = Array.from(doc.querySelectorAll<HTMLButtonElement>('.cell')).slice(0, STAT_KEYS.length);
        expect(cells.length).toBe(STAT_KEYS.length);
        for (const cell of cells) {
          const value = cell.querySelector<HTMLElement>('.cell-value')!;
          const box = cell.getBoundingClientRect();
          const text = value.getBoundingClientRect();
          const indicator = frame.contentWindow!.getComputedStyle(value, '::after');
          const valueStyle = frame.contentWindow!.getComputedStyle(value);
          const canvas = doc.createElement('canvas').getContext('2d')!;
          canvas.font = `${valueStyle.fontWeight} ${valueStyle.fontSize} ${valueStyle.fontFamily}`;
          const cap = canvas.measureText('H');
          const capHeight = cap.actualBoundingBoxAscent + cap.actualBoundingBoxDescent;
          const trianglesHeight = parseFloat(indicator.height);
          const context = `${width}px ${cell.getAttribute('aria-label')} (${text.width}px value, ${indicator.width} icon)`;
          expect(value.textContent).withContext(context).toBe('+2');
          expect(text.left).withContext(context).toBeGreaterThanOrEqual(box.left);
          expect(text.right).withContext(context).toBeLessThanOrEqual(box.right);
          expect(indicator.position).withContext(context).toBe('static');
          expect(indicator.verticalAlign).withContext(context).toBe('baseline');
          expect(trianglesHeight).withContext(context).toBeGreaterThanOrEqual(capHeight);
          expect(trianglesHeight).withContext(context).toBeLessThanOrEqual(capHeight + 2);
          expect(box.right).withContext(context).toBeLessThanOrEqual(width);
          expect(Math.abs(box.top - cells[0].getBoundingClientRect().top)).withContext(context).toBeLessThan(1);
        }
      }
    } finally {
      frame.remove();
    }
  });

  it('locks an exact 100% growth stat at one', () => {
    const { fixture, page } = render();
    const timeline = fixture.debugElement.query(By.directive(SeedTimelineComponent)).componentInstance as SeedTimelineComponent;
    spyOn(page, 'rowGrowth').and.returnValue({ ...ZERO_GROWTH, str: 100 });
    state.setStartStat('str', 90);
    fixture.detectChanges();

    const row = timeline.asLevel(timeline.items().find((item) => item.kind === 'level')!)!;
    expect(row.marks.str).toBe(1);
    expect(page.isStatLockedAt(page.sectionViews()[0], 0, 'str')).toBeTrue();
  });

  it('only offers the timeline view, without a section view toggle', () => {
    const { host } = render();

    expect(host.querySelector('app-seed-timeline')).not.toBeNull();
    expect(host.querySelector('.seed-group')).toBeNull();

    expect(toggleButton(host, 'Section view')).toBeUndefined();
    expect(toggleButton(host, 'Timeline view')).toBeUndefined();
    expect(host.querySelector('[aria-label="Seed setup"]')).not.toBeNull();
    expect(host.querySelector('.saves')).toBeNull();
  });

  it('closes Actions after choosing an action, on outside clicks, and on Escape', () => {
    const { fixture, page, host } = render();
    const trigger = host.querySelector<HTMLButtonElement>('.timeline-actions-trigger')!;
    const openRng = spyOn(page, 'openRng');
    const restoreFocus = spyOn(trigger, 'focus');

    trigger.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    toggleButton(host, 'Seed RNG')!.click();
    fixture.detectChanges();
    expect(openRng).toHaveBeenCalled();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(restoreFocus).toHaveBeenCalled();

    trigger.click();
    fixture.detectChanges();
    document.body.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    trigger.click();
    fixture.detectChanges();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('orders and separates mobile save, new and branch actions without changing desktop order', () => {
    const { fixture, page, host } = render();
    const menu = () => host.querySelector<HTMLElement>('.timeline-actions')!;
    const children = () => Array.from(menu().children).filter((child) =>
      child.matches('button, app-stat-increase-menu, .timeline-actions-divider'));
    const labels = () => children().map((child) =>
      child.matches('.timeline-actions-divider') ? 'divider' : child.textContent!.replace(/\s+/g, ' ').trim());
    const branchId = state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Gladiator'), chance: 100, passed: true })!;
    page.timelineFocusId.set(branchId);
    for (const planner of [true, false]) {
      page.betaView.set(planner);
      page.mobileLayout.set(false);
      fixture.detectChanges();
      expect(labels().slice(-3)).toEqual([`+ New ${planner ? 'Plan' : 'Map'}`, `Save ${planner ? 'Plan' : 'Map'}`, 'Remove branch']);
      expect(host.querySelectorAll('.timeline-actions-divider').length).toBe(0);

      page.mobileLayout.set(true);
      fixture.detectChanges();
      expect(labels().slice(0, 3)).toEqual([`Save ${planner ? 'Plan' : 'Map'}`, `+ New ${planner ? 'Plan' : 'Map'}`, 'divider']);
      expect(labels().slice(-2)).toEqual(['divider', 'Remove branch']);
      expect(host.querySelectorAll('.timeline-actions-divider[aria-hidden="true"]').length).toBe(2);
      expect(host.querySelector('.remove-branch-icon[aria-hidden="true"]')).not.toBeNull();
    }

    page.timelineFocusId.set(seed().id);
    fixture.detectChanges();
    expect(host.querySelectorAll('.timeline-actions-divider').length).toBe(1);
    expect(host.querySelector('.remove-branch')).toBeNull();
  });

  it('shows the mobile dividers and trash icon within the Actions menu', () => {
    const { fixture, page, host } = render();
    state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Gladiator'), chance: 100, passed: true });
    page.mobileLayout.set(true);
    fixture.detectChanges();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;width:390px;height:900px;border:0;visibility:hidden';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      document.head.querySelectorAll('style').forEach((style) => doc.head.appendChild(style.cloneNode(true)));
      const menu = host.querySelector<HTMLElement>('.timeline-actions')!.cloneNode(true) as HTMLElement;
      menu.classList.add('timeline-actions--open');
      menu.style.maxHeight = '800px';
      menu.style.setProperty('--panel-border', '#2a4a4c');
      doc.body.appendChild(menu);
      const dividers = Array.from(menu.querySelectorAll<HTMLElement>('.timeline-actions-divider'));
      const icon = menu.querySelector<SVGElement>('.remove-branch-icon')!;
      const remove = menu.querySelector<HTMLButtonElement>('.remove-branch')!;
      expect(dividers.length).toBe(2);
      expect(dividers.every((divider) => divider.getBoundingClientRect().width > 0
        && getComputedStyle(divider).borderTopWidth === '1px')).toBeTrue();
      expect(dividers[1].getBoundingClientRect().bottom).toBeLessThanOrEqual(remove.getBoundingClientRect().top);
      expect(icon.getBoundingClientRect().width).toBeGreaterThan(0);
      expect(icon.getBoundingClientRect().left).toBeGreaterThanOrEqual(remove.getBoundingClientRect().left);
      expect(icon.getBoundingClientRect().right).toBeLessThan(remove.getBoundingClientRect().right);
      for (const width of [390, 1000]) {
        frame.style.width = `${width}px`;
        const style = getComputedStyle(remove);
        expect(style.color).toBe('rgb(255, 141, 141)');
        expect(style.backgroundColor).toBe('rgba(255, 141, 141, 0.18)');
        remove.disabled = true;
        expect(getComputedStyle(remove).opacity).toBe('0.35');
        remove.disabled = false;
      }
    } finally {
      frame.remove();
    }
  });

  it('keeps the mobile Actions menu above an overlapping open timeline tooltip', () => {
    const { fixture, host } = render();
    fixture.detectChanges();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;width:390px;height:900px;border:0;opacity:0';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      document.head.querySelectorAll('style').forEach((style) => doc.head.appendChild(style.cloneNode(true)));
      const timeline = host.querySelector<HTMLElement>('.timeline')!.cloneNode(true) as HTMLElement;
      const bar = timeline.querySelector<HTMLElement>('.timeline-bar')!;
      const menu = timeline.querySelector<HTMLElement>('.timeline-actions')!;
      bar.classList.add('timeline-bar--actions-open');
      menu.classList.add('timeline-actions--open');
      menu.style.maxHeight = '800px';
      doc.body.appendChild(timeline);
      const box = menu.getBoundingClientRect();
      const event = timeline.querySelector<HTMLButtonElement>('.tgrid-add')!.cloneNode(true) as HTMLButtonElement;
      event.className = 'tgrid-event stat-with-popover tgrid-event--open';
      event.style.cssText = `position:fixed;left:${box.left + 5}px;top:${box.top + 5}px;width:40px;height:30px`;
      event.appendChild(timeline.querySelector('app-stat-tooltip')!.cloneNode(true));
      timeline.querySelector('.tgrid')!.appendChild(event);

      expect(menu.contains(doc.elementFromPoint(box.left + 15, box.top + 15))).toBeTrue();
      bar.classList.remove('timeline-bar--actions-open');
      expect(event.contains(doc.elementFromPoint(box.left + 15, box.top + 15))).toBeTrue();
    } finally {
      frame.remove();
    }
  });

  it('preserves disabled actions and opens stat boosters from Planner Actions', () => {
    const { fixture, page, host } = render();
    const trigger = host.querySelector<HTMLButtonElement>('.timeline-actions-trigger')!;
    state.reset();
    fixture.detectChanges();
    trigger.click();
    fixture.detectChanges();
    const rng = toggleButton(host, 'Seed RNG')!;
    expect(rng.disabled).toBeTrue();
    rng.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    expect(host.querySelector('.timeline-actions .stat-menu')).toBeNull();
    toggleButton(host, 'Stat Booster')!.click();
    fixture.detectChanges();
    expect(page.boosterEditor()).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('app-stat-booster-dialog')).not.toBeNull();
  });

  it('opens Actions upward when space below is limited and closes when its scroller moves', async () => {
    const { fixture, host } = render();
    const trigger = host.querySelector<HTMLButtonElement>('.timeline-actions-trigger')!;
    spyOn(trigger, 'getBoundingClientRect').and.returnValues(
      DOMRect.fromRect({ y: window.innerHeight - 80, height: 40 }),
      DOMRect.fromRect({ y: window.innerHeight - 160, height: 40 }),
    );
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(host.querySelector('.timeline-actions--above')).not.toBeNull();
    expect(host.querySelector<HTMLElement>('.timeline-actions')!.style.getPropertyValue('--actions-max-height'))
      .toBe(`${window.innerHeight - 168}px`);
    host.querySelector('.seeds')!.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('applies recruitment data for the selected route and chapter to a new map', () => {
    const { fixture, page, host } = render(false);
    state.reset();
    fixture.detectChanges();
    const before = state.snapshot();
    const recruitedButton = host.querySelectorAll<HTMLButtonElement>('.setup-mode button')[1];
    expect(recruitedButton.textContent!.trim()).toBe('Recruited');
    recruitedButton.click();
    fixture.detectChanges();
    expect(state.snapshot()).toEqual(before);
    expect(recruitedButton.getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('.seed-header')!.textContent).not.toContain('Classes (');

    page.selectRecruitmentUnit(unitId('Anatolia'));
    fixture.detectChanges();
    expect(host.querySelector('.seed-header')!.textContent).toContain('Classes (');
    const recruitment = TestBed.inject(RecruitmentDataService).forUnit('Anatolia')!;
    const route = recruitment.routes.find((entry) => entry.key === 'Cai')!;
    const chapter = route.chapters.find((entry) => entry.chapter === 5)!;
    const chapterSelect = host.querySelector<HTMLSelectElement>('[aria-label="Recruitment chapter"]')!;
    chapterSelect.value = '5';
    chapterSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(state.seedMap().unitId).toBe(unitId('Anatolia'));
    expect(seed().classId).toBe(classId(chapter.className));
    expect(state.seedMap().availableClassIds).toContain(seed().classId!);
    expect(state.seedMap().statsLevel).toBe(chapter.level);
    expect(state.seedMap().startStats).toEqual(chapter.stats);
    expect<string | undefined>(state.seedMap().skillRanks?.blackMagic).toBe(chapter.skillRanks.blackMagic);
    expect(state.seedMap().loadout?.abilities).toEqual(chapter.equippedAbilities.map((ability) => ability.name));
    expect(state.seedMap().loadout?.combatArts)
      .toEqual(chapter.inventory.find((group) => group.label === 'Combat Arts')?.entries.map((entry) => entry.name) ?? []);

    const routeSelect = host.querySelector<HTMLSelectElement>('[aria-label="Recruitment route"]')!;
    routeSelect.value = 'SalvationArc';
    routeSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const other = recruitment.routes.find((entry) => entry.key === 'SalvationArc')!.chapters[0];
    expect(state.seedMap().statsLevel).toBe(other.level);
    expect(state.seedMap().startStats).toEqual(other.stats);
    expect(seed().classId).toBe(classId(other.className));
    expect(state.seedMap().availableClassIds).not.toContain(classId(chapter.className));
    expect(state.seedMap().loadout?.equipment).toContain('Salamander');
    expect(state.seedMap().loadout?.inventory).toEqual(['Salamander', 'Da Mina Gauntlets+1']);
    expect(state.seedMap().loadout?.equipment).not.toContain('Da Mina Gauntlets+1');
    expect(host.querySelector('.setup-notice')).toBeNull();

    const serializer = TestBed.inject(SeedSerializerService);
    const restored = serializer.fromDto(serializer.toDto(state.snapshot()));
    expect(restored.skillRanks).toEqual(state.seedMap().skillRanks);
    expect(restored.loadout).toEqual(state.seedMap().loadout);
    const selected = state.snapshot();
    host.querySelectorAll<HTMLButtonElement>('.setup-mode button')[0].click();
    fixture.detectChanges();
    expect(state.snapshot()).toEqual(selected);
    expect(host.querySelector('app-confirm-dialog')).not.toBeNull();
    host.querySelector<HTMLButtonElement>('app-confirm-dialog .button--primary')!.click();
    fixture.detectChanges();
    expect(state.seedMap().unitId).toBeNull();
    expect(host.querySelector('.seed-header')!.textContent).toContain('Classes (');
  });

  it('labels the empty equipped slot in both character views and replaces it when a weapon is equipped', () => {
    const { fixture, page, host } = render();
    const sword = ITEMS.find((item) => item.Name === 'Wooden Sword')!;
    for (const expanded of [false, true]) {
      state.setCharacterLoadout(seed().id, { inventory: [sword.Name], equipment: [] });
      page.sheetExpanded.set(expanded);
      page.summaryTab.set('inventory');
      page.sheetPage.set('stats');
      fixture.detectChanges();
      const root = expanded ? host.querySelector<HTMLElement>('#mapper-character-sheet .inventory-column')!
        : host.querySelector<HTMLElement>('[data-panel="inventory"]')!;
      const heading = Array.from(root.querySelectorAll<HTMLElement>('h4')).find((element) => element.textContent!.trim() === 'Equipped')!;
      const equipped = () => heading.parentElement!.nextElementSibling!;
      expect(equipped().textContent!.trim()).toBe('None Equipped');
      expect(equipped().querySelector('.empty-box')).not.toBeNull();
      page.selectSheetItem(page.sectionViews()[0], sword, 0);
      fixture.detectChanges();
      expect(equipped().textContent).toContain('Wooden Sword');
      expect(equipped().textContent).not.toContain('None Equipped');
    }
  });

  it('keeps multiple recruitment weapons and switches the equipped weapon without losing inventory', () => {
    const { fixture, page, host } = render();
    state.reset();
    fixture.detectChanges();
    page.setSetupSource('recruited');
    page.selectRecruitmentUnit(unitId('Diego'));
    fixture.detectChanges();
    const view = () => page.sectionViews()[0];
    expect(page.inventoryNames(seed())).toEqual(['Bronze Sword', 'Wooden Bow']);
    expect(page.equipmentNames(view())).toEqual(['Bronze Sword']);
    expect(page.sheetWeapon(view())?.Name).toBe('Bronze Sword');
    host.querySelector<HTMLButtonElement>('.summary-expand')!.click();
    fixture.detectChanges();
    const bow = Array.from(host.querySelectorAll<HTMLElement>('.inventory-column .sheet-item-row'))
      .find((button) => button.textContent!.includes('Wooden Bow'))!;
    expect(bow).toBeDefined();
    const bowHeading = bow.querySelector<HTMLElement>('.equipment-toggle')!;
    const bowDetails = bow.querySelector<HTMLDetailsElement>('details')!;
    bowHeading.click();
    fixture.detectChanges();
    expect(bowDetails.open).toBeFalse();
    expect(page.sheetWeapon(view())?.Name).toBe('Wooden Bow');
    expect(page.activeEquipment(view()).map((item) => item.Name)).toContain('Wooden Bow');
    expect(page.activeEquipment(view()).map((item) => item.Name)).not.toContain('Bronze Sword');
    expect(page.inventoryNames(seed())).toEqual(['Bronze Sword', 'Wooden Bow']);
    expect(page.equipmentNames(view())).toEqual(['Wooden Bow']);
    expect(bow.querySelector('[aria-label="Equipped"]')).not.toBeNull();
    bowHeading.click();
    fixture.detectChanges();
    expect(page.sheetWeapon(view())).toBeNull();
    expect(page.equipmentSectionId()).toBeNull();
    bowHeading.click();
    fixture.detectChanges();
    expect(page.sheetWeapon(view())?.Name).toBe('Wooden Bow');
    bow.querySelector<HTMLElement>('.picker-item-disclosure')!.click();
    fixture.detectChanges();
    expect(bowDetails.open).toBeTrue();
    expect(page.sheetWeapon(view())?.Name).toBe('Wooden Bow');

    page.equipmentSectionId.set(seed().id);
    fixture.detectChanges();
    const dialog = fixture.debugElement.query(By.directive(EquipmentDialogComponent)).componentInstance as EquipmentDialogComponent;
    expect(dialog.selection()).toEqual(['Bronze Sword', 'Wooden Bow']);
    page.onEquipmentConfirmed([...dialog.selection()]);
    fixture.detectChanges();
    const serializer = TestBed.inject(SeedSerializerService);
    const save = migrateSave({ version: 2, seed: serializer.toDto(state.snapshot()) });
    state.restore(serializer.fromDto(save.seed), null);
    fixture.detectChanges();
    expect(page.inventoryNames(seed())).toEqual(['Bronze Sword', 'Wooden Bow']);
    expect(page.equipmentNames(view())).toEqual(['Wooden Bow']);
    expect(page.sheetWeapon(view())?.Name).toBe('Wooden Bow');
  });

  it('automatically equips the first added weapon and accessory of each type', () => {
    const { fixture, page } = render();
    state.reset();
    fixture.detectChanges();
    page.equipmentSectionId.set(seed().id);
    page.onEquipmentConfirmed(['Wooden Sword', 'Iron Sword', 'Wooden Shield', 'Bronze Shield', 'Archer Ring']);
    fixture.detectChanges();
    expect(state.seedMap().loadout?.inventory)
      .toEqual(['Wooden Sword', 'Iron Sword', 'Wooden Shield', 'Bronze Shield', 'Archer Ring']);
    expect(state.seedMap().loadout?.equipment).toEqual(['Wooden Sword', 'Wooden Shield', 'Archer Ring']);
  });

  it('confirms before replacing a changed map with recruited selection', () => {
    const { fixture, page, host } = render(false);
    const button = host.querySelectorAll<HTMLButtonElement>('.setup-mode button')[1];
    const before = state.snapshot();
    expect(button.disabled).toBeFalse();
    button.click();
    fixture.detectChanges();
    expect(host.querySelector('app-confirm-dialog')!.textContent).toContain('start a new growth map');
    host.querySelector<HTMLButtonElement>('app-confirm-dialog .button:not(.button--primary)')!.click();
    fixture.detectChanges();
    expect(page.setupSource()).toBe('manual');
    expect(state.snapshot()).toEqual(before);

    button.click();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-confirm-dialog .button--primary')!.click();
    fixture.detectChanges();
    expect(page.setupSource()).toBe('recruited');
    expect(state.seedMap().unitId).toBeNull();
    expect(seed().rows.length).toBe(1);
    page.selectRecruitmentUnit(unitId('Cai'));
    fixture.detectChanges();
    state.toggleStat(seed().id, seed().rows[0].id, 'str');
    fixture.detectChanges();
    expect(page.setupSource()).toBe('recruited');
  });

  it('preserves a modified recruited map when changing chapter is cancelled', () => {
    const { fixture, page, host } = render(false);
    state.reset();
    page.setSetupSource('recruited');
    page.selectRecruitmentUnit(unitId('Anatolia'));
    fixture.detectChanges();
    const chapterSelect = host.querySelector<HTMLSelectElement>('[aria-label="Recruitment chapter"]')!;
    const firstChapter = chapterSelect.value;
    state.toggleStat(seed().id, seed().rows[0].id, 'str');
    const before = state.snapshot();
    chapterSelect.value = '5';
    chapterSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(chapterSelect.value).toBe(firstChapter);
    expect(state.snapshot()).toEqual(before);
    expect(host.querySelector('app-confirm-dialog')!.textContent).toContain('start a new growth map');
    host.querySelector<HTMLButtonElement>('app-confirm-dialog .button:not(.button--primary)')!.click();
    fixture.detectChanges();
    expect(chapterSelect.value).toBe(firstChapter);
    expect(state.snapshot()).toEqual(before);

    chapterSelect.value = '5';
    chapterSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-confirm-dialog .button--primary')!.click();
    fixture.detectChanges();
    expect(page.recruitmentChapterNumber()).toBe(5);
    expect(host.querySelector<HTMLSelectElement>('[aria-label="Recruitment chapter"]')!.value).toBe('5');
    expect(seed().rows[0].marks.str).toBe(0);
    expect(state.seedMap().statsLevel).toBe(
      TestBed.inject(RecruitmentDataService).forUnit('Anatolia')!.routes.find((route) => route.key === 'Cai')!
        .chapters.find((chapter) => chapter.chapter === 5)!.level,
    );
  });

  it('confirms replacing an edited recruited map with another character', () => {
    const { fixture, page, host } = render(false);
    state.reset();
    page.setSetupSource('recruited');
    page.selectRecruitmentUnit(unitId('Cai'));
    state.setStartStat('str', 42);
    fixture.detectChanges();
    const before = state.snapshot();
    page.selectRecruitmentUnit(unitId('Anatolia'));
    fixture.detectChanges();
    expect(page.recruitmentUnitId()).toBe(unitId('Cai'));
    expect(state.snapshot()).toEqual(before);
    host.querySelector<HTMLButtonElement>('app-confirm-dialog .button:not(.button--primary)')!.click();
    fixture.detectChanges();
    expect(page.recruitmentUnitId()).toBe(unitId('Cai'));
    expect(state.snapshot()).toEqual(before);
    page.selectRecruitmentUnit(unitId('Anatolia'));
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-confirm-dialog .button--primary')!.click();
    fixture.detectChanges();
    expect(state.seedMap().unitId).toBe(unitId('Anatolia'));
    expect(state.seedMap().startStats.str).not.toBe(42);
  });

  it('uses the recruitment signature mount when the chapter class can ride it', () => {
    const { fixture, page } = render(false);
    state.reset();
    fixture.detectChanges();
    page.setSetupSource('recruited');
    page.selectRecruitmentUnit(unitId('Io'));
    fixture.detectChanges();
    const view = page.sectionViews()[0];
    expect(view.mount?.name).toBe('Rocinan');
    expect(view.mountLevel).toBe(3);
  });

  it('switches from Mapper to Planner through a new-map confirmation', () => {
    const { fixture, page, host } = render(false);
    expect(host.querySelector('.mapper-summary')).toBeNull();
    expect(host.querySelector('.page-header-actions')!.textContent).toContain('Add levels');
    host.querySelector<HTMLButtonElement>('.view-switch-button')!.click();
    fixture.detectChanges();
    expect(page.pending()?.kind).toBe('mode');
    page.confirmPending();
    state.setUnit(unitId('Cai'));
    fixture.detectChanges();
    expect(host.querySelector('.seeds .mapper-summary')).not.toBeNull();
    expect(toggleButton(host, 'Add levels')).toBeUndefined();
    host.querySelector<HTMLButtonElement>('.summary-expand')!.click();
    fixture.detectChanges();
    expect(page.sheetExpanded()).toBeTrue();
    expect(host.querySelector('#mapper-character-sheet')).not.toBeNull();
    expect(host.querySelector('.sheet-collapse')!.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('.page-header .mapper-summary')).toBeNull();
    expect(host.querySelector('.mobile-sticky-summary')).toBeNull();
    // The expanded sheet itself must not offset the timeline before the compact header appears.
    expect(host.style.getPropertyValue('--mapper-header-height')).toBe('0px');
    expect(host.style.getPropertyValue('--mapper-legacy-header-height')).toBe('0px');
  });

  it('keeps mobile on the tabbed summary, without Expand/Collapse, and lets it scroll away above the timeline', () => {
    const mobile = window.matchMedia('(min-width: 0px)');
    spyOn(window, 'matchMedia').and.returnValue(mobile);
    const { fixture, page, host } = render();
    fixture.detectChanges();
    expect(page.mobileLayout()).toBeTrue();
    page.sheetExpanded.set(true);
    mobile.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(page.sheetExpanded()).toBeFalse();
    expect(host.querySelector('#mapper-character-sheet')).toBeNull();
    expect(Array.from(host.querySelectorAll('button')).filter((button) => ['Expand', 'Collapse'].includes(button.textContent!.trim()))).toEqual([]);
    expect(host.querySelectorAll('.summary-pager .sheet-pager-dot').length).toBe(page.summaryTabs().length);
    expect(host.classList.contains('summary-scrolls')).toBeTrue();
    expect(host.style.getPropertyValue('--mapper-header-height')).toBe('0px');
    expect(host.style.getPropertyValue('--mapper-legacy-header-height')).toBe('0px');

    const open = () => Array.from(host.querySelectorAll<HTMLElement>('.tgrid-stats--open')).map((row) => row.dataset['row']);
    expect(open()).toEqual(['level']);
    expect(host.querySelector('.tgrid-caption')!.textContent!.trim()).toBe('Total Level-Up Stats');
    page.summaryTableHidden.set(true);
    fixture.detectChanges();
    expect(open()).toEqual(['base', 'class', 'bonus', 'level', 'current']);
    expect(host.querySelector('.tgrid-caption')!.textContent!.trim()).toBe('Stats');
    expect(Array.from(host.querySelectorAll('.tgrid-stats .tgrid-stat-label')).map((label) => label.textContent!.trim()))
      .toEqual(['Base', 'Class', 'Bonus', 'Level', 'Current']);
    expect(Array.from(host.querySelectorAll<HTMLElement>('.tgrid-stats')).some((row) => row.inert)).toBeFalse();
    page.summaryTableHidden.set(false);
    fixture.detectChanges();
    expect(open()).toEqual(['level']);
    expect(Array.from(host.querySelectorAll<HTMLElement>('.tgrid-stats:not(.tgrid-stats--open)')).every((row) => row.inert)).toBeTrue();
  });

  it('cycles the collapsed summary through in-game style tabs at a constant height, with Bloodmarks by the name', () => {
    const { fixture, page, host } = render();
    document.body.appendChild(host);
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 20));
    fixture.detectChanges();
    const summary = host.querySelector<HTMLElement>('.page-header .mapper-summary')!;
    const labels = (selector: string) => Array.from(summary.querySelectorAll(selector)).map((label) => label.textContent!.trim());
    expect(summary.querySelector('.summary-unit-name')!.textContent!.trim()).toBe('Cai');
    const mark = summary.querySelector<HTMLElement>('.summary-name-row .summary-bloodmark')!;
    expect(mark.querySelector('.stat-tooltip-heading')!.textContent!.trim()).toBe(page.sheetUnit()!.bloodmarks[0].name);
    expect(mark.querySelector('.sheet-description--stats')).toBeNull();
    const tooltip = mark.querySelector<HTMLElement>('app-stat-tooltip')!;
    mark.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
    expect(document.activeElement).toBe(mark);
    expect(getComputedStyle(tooltip).visibility).toBe('visible');
    mark.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(getComputedStyle(tooltip).visibility).toBe('hidden');
    expect(labels('.summary-identity-combat dt')).toEqual(['Atk', 'Hit', 'Prt', 'Rsl']);
    expect(labels('.summary-table-combat dt')).toEqual(['AS', 'Avo', 'Crit', 'Ddg', 'Rng', 'Rating']);
    expect(page.summaryTabs().map((tab) => tab.label))
      .toEqual(['Stats', 'Inventory', 'Magic', 'Abilities', 'Combat Arts', 'Skill Lv', 'Blaze']);
    const pager = summary.querySelector<HTMLElement>('.summary-pager')!;
    expect(summary.querySelector('.summary-tab-stack')!.compareDocumentPosition(pager) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const height = summary.getBoundingClientRect().height;
    for (const tab of page.summaryTabs()) {
      pager.querySelector<HTMLButtonElement>(`[aria-label="${tab.label}"]`)!.click();
      fixture.detectChanges();
      expect(pager.querySelector('.sheet-pager-label')!.textContent!.trim()).toBe(tab.label);
      expect(summary.getBoundingClientRect().height).withContext(tab.key).toBeCloseTo(height, 0);
      const panels = Array.from(summary.querySelectorAll<HTMLElement>('.summary-table-panel, .summary-tab'));
      const shown = panels.filter((panel) => !panel.classList.contains('summary-tab--hidden'));
      expect(shown.map((panel) => panel.dataset['panel'] ?? 'table')).withContext(tab.key).toEqual([tab.key]);
      expect(panels.filter((panel) => panel !== shown[0]).every((panel) => panel.inert)).withContext(tab.key).toBeTrue();
    }

    summary.querySelector<HTMLButtonElement>('.summary-pager .summary-expand')!.click();
    fixture.detectChanges();
    expect(page.sheetExpanded()).toBeTrue();
    expect(host.querySelector('#mapper-character-sheet')).not.toBeNull();
    host.remove();
  });

  it('updates Underworld HP costs from the displayed maximum HP in both character views', () => {
    const { fixture, page, host } = render();
    const costs = (selector: string) => Array.from(host.querySelectorAll<HTMLElement>(`${selector} .ability-cost`))
      .map((cost) => cost.textContent!.trim());
    page.summaryTab.set('blaze');
    state.setStartStat('hp', null);
    fixture.detectChanges();
    expect(costs('.page-header [data-panel="blaze"]')).toEqual(['20%', '30%', '30%']);

    state.setStartStat('hp', 32);
    fixture.detectChanges();
    expect(page.summaryTotals(page.focusedTimeline()!)[STAT_KEYS.indexOf('hp')].value).toBe(32);
    expect(costs('.page-header [data-panel="blaze"]')).toEqual(['7', '10', '10']);

    page.sheetExpanded.set(true);
    page.sheetPage.set('unique');
    fixture.detectChanges();
    expect(costs('#mapper-character-sheet .blaze-arts-list')).toEqual(['7', '10', '10']);

    state.setStartStat('hp', 40);
    fixture.detectChanges();
    expect(costs('#mapper-character-sheet .blaze-arts-list')).toEqual(['8', '12', '12']);

    state.setStartStat('hp', 34);
    state.toggleStat(seed().id, seed().rows[0].id, 'hp');
    fixture.detectChanges();
    expect(page.endStatsOf(page.focusedTimeline()!)[STAT_KEYS.indexOf('hp')].value).toBe(35);
    expect(costs('#mapper-character-sheet .blaze-arts-list')).toEqual(['7', '11', '11']);

    const view = page.focusedTimeline()!;
    const totals = page.endStatsOf(view);
    spyOn(page, 'endStatsOf').and.returnValue(totals.map((total, index) =>
      index === STAT_KEYS.indexOf('hp') ? { ...total, value: 100 } : total));
    expect(page.sheetArtCards(view).map((art) => art.headingStat?.value)).toEqual(['20', '30', '30']);
  });

  it('keeps Manage Blaze in the expanded sheet but only the source and arts in character info', () => {
    const { fixture, page, host } = render();
    document.body.appendChild(host);
    const uninstall = installTooltipDismissal(document);
    const checkTooltip = (trigger: HTMLElement) => {
      const tooltip = trigger.querySelector<HTMLElement>('app-stat-tooltip')!;
      expect(tooltip.getAttribute('role')).toBe('tooltip');
      expect(trigger.getAttribute('aria-describedby')).toBe(tooltip.id);
      expect(tooltip.textContent!.trim()).toBe('Reverts Blaze Gauge to 0.');
      expect(tooltip.querySelector('.sheet-description--stats')).toBeNull();
      trigger.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
      expect(tooltip.matches(':popover-open')).toBeTrue();
      expect(tooltip.getBoundingClientRect().top).toBeCloseTo(trigger.getBoundingClientRect().bottom + 6, 0);
      trigger.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse', relatedTarget: document.body }));
      expect(tooltip.matches(':popover-open')).toBeFalse();
    };
    try {
      page.summaryTab.set('blaze');
      fixture.detectChanges();
      const summary = host.querySelector<HTMLElement>('[data-panel="blaze"]')!;
      const summaryArts = summary.querySelector('.sheet-cards')!;
      expect(summaryArts.nextElementSibling).toBeNull();
      expect(summary.querySelector('.sheet-detail-name')!.textContent!.trim()).toBe(page.sheetUnit()!.blaze!.source!.name);
      expect(summary.querySelectorAll('.sheet-detail').length).toBe(1);
      expect(summary.textContent).not.toContain('Manage Blaze');
      expect(summary.textContent).not.toContain('Underworld Calm');
      const cards = summaryArts.querySelectorAll<HTMLElement>('app-ability-card');
      expect(cards.length).toBe(3);
      const positions = Array.from(cards, (card) => card.getBoundingClientRect());
      expect(positions[1].left).toBeCloseTo(positions[0].left, 0);
      expect(positions[2].left).toBeCloseTo(positions[0].left, 0);
      expect(positions[1].top).toBeGreaterThan(positions[0].top);
      expect(positions[2].top).toBeGreaterThan(positions[1].top);

      page.sheetExpanded.set(true);
      page.sheetPage.set('unique');
      fixture.detectChanges();
      const detailArts = host.querySelector<HTMLElement>('#mapper-character-sheet .blaze-arts-list')!;
      expect(detailArts.nextElementSibling!.textContent).toContain('Manage Blaze');
      expect(detailArts.nextElementSibling!.nextElementSibling!.textContent).toContain('Underworld Calm');
      checkTooltip(detailArts.nextElementSibling!.nextElementSibling as HTMLElement);

      state.setUnit(unitId('Eshmel (M)'));
      fixture.detectChanges();
      expect(host.querySelector('#mapper-character-sheet .blaze-arts-list')!.nextElementSibling).toBeNull();
      page.sheetExpanded.set(false);
      fixture.detectChanges();
      expect(host.querySelector('[data-panel="blaze"] .sheet-cards')!.nextElementSibling).toBeNull();
    } finally {
      uninstall();
      host.remove();
    }
  });

  it('groups Blaze upgrades and scrolls long lists without enlarging character info', () => {
    const { fixture, page, host } = render();
    document.body.appendChild(host);
    const uninstall = installTooltipDismissal(document);
    try {
      const summary = host.querySelector<HTMLElement>('.mapper-summary')!;
      summary.style.width = '300px';
      summary.style.gridTemplateColumns = 'minmax(0, 1fr)';
      page.summaryTab.set('blaze');
      fixture.detectChanges();
      const height = summary.getBoundingClientRect().height;

      state.setUnit(unitId('Leda'));
      fixture.detectChanges();
      expect(summary.getBoundingClientRect().height).toBeCloseTo(height, 0);
      const panel = summary.querySelector<HTMLElement>('[data-panel="blaze"]')!;
      const scroll = panel.querySelector<HTMLElement>('.summary-blaze-scroll')!;
      scroll.style.maxHeight = '140px';
      const cards = panel.querySelectorAll<HTMLElement>('app-ability-card');
      expect(cards.length).toBe(6);
      expect(cards[1].getBoundingClientRect().left).toBeCloseTo(cards[0].getBoundingClientRect().left, 0);
      expect(cards[3].getBoundingClientRect().left).toBeGreaterThan(cards[0].getBoundingClientRect().right);
      expect(cards[3].getBoundingClientRect().top).toBeCloseTo(cards[0].getBoundingClientRect().top, 0);
      expect(Array.from(cards).every((card) => !card.querySelector('details')!.open)).toBeTrue();
      const version = cards[0].querySelector<HTMLSelectElement>('.ability-variant')!;
      expect(Array.from(version.options).map((option) => option.value))
        .toEqual(['Song of Passion', 'Song of Passion+', 'Song of Passion++']);
      version.value = 'Song of Passion++';
      version.dispatchEvent(new Event('change', { bubbles: true }));
      fixture.detectChanges();
      expect(cards[0].querySelector('.ability-card-description')!.textContent).toContain('Str/Mag+10');
      expect(cards[0].querySelector('details')!.open).toBeFalse();
      const nextTop = cards[1].getBoundingClientRect().top;
      cards[0].querySelector('summary')!.click();
      cards[0].querySelector('details')!.dispatchEvent(new Event('toggle'));
      fixture.detectChanges();
      const name = cards[0].querySelector('.ability-heading-name')!.getBoundingClientRect();
      const arrow = cards[0].querySelector('.ability-card-chevron')!.getBoundingClientRect();
      const description = cards[0].querySelector('.ability-card-description')!.getBoundingClientRect();
      expect(name.width).toBeGreaterThan(0);
      expect(arrow.right).toBeLessThanOrEqual(cards[0].getBoundingClientRect().right);
      expect(description.height).toBeGreaterThan(0);
      const body = cards[0].querySelector('.ability-card-body')!;
      expect(body.matches(':popover-open')).toBeTrue();
      expect(body.getBoundingClientRect().bottom).toBeGreaterThan(scroll.getBoundingClientRect().bottom);
      expect(cards[1].getBoundingClientRect().top).toBeCloseTo(nextTop, 0);
      expect(summary.getBoundingClientRect().height).toBeCloseTo(height, 0);
      expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
      scroll.scrollTop = scroll.scrollHeight;
      scroll.dispatchEvent(new Event('scroll'));
      expect(scroll.scrollTop).toBeGreaterThan(0);
      expect(cards[0].querySelector('details')!.open).toBeFalse();

      page.sheetExpanded.set(true);
      page.sheetPage.set('unique');
      fixture.detectChanges();
      const expanded = host.querySelector('#mapper-character-sheet .blaze-arts-list')!;
      expect(expanded.querySelectorAll('app-ability-card').length).toBe(10);
      expect(expanded.querySelector('.ability-variant')).toBeNull();
    } finally {
      uninstall();
      host.remove();
    }
  });

  for (const name of ['Eshmel (M)', 'Eshmel (F)']) {
    it(`shows ${name}'s gauge-dependent Blaze Arts separately without upgrade selectors`, () => {
      const { fixture, page, host } = render();
      state.setUnit(unitId(name));
      state.setStartStat('hp', null);
      page.summaryTab.set('blaze');
      fixture.detectChanges();
      const cards = host.querySelectorAll<HTMLElement>('[data-panel="blaze"] app-ability-card');
      expect(cards.length).toBe(5);
      expect(Array.from(cards, (card) => card.querySelector('.ability-heading-name')!.textContent!.trim()))
        .toEqual(['Purifying Flash', 'Purifying Flash+', 'Nine-Sky Strike', 'Nine-Sky Strike', 'Cleave Heaven']);
      expect(Array.from(cards, (card) => card.querySelector('.ability-cost')!.textContent!.trim()))
        .toEqual(['20%', '30%', '40%', '50%', '60%']);
      expect(host.querySelector('[data-panel="blaze"] .ability-variant')).toBeNull();
      expect(cards[2].querySelector('.ability-card-body')!.textContent).toContain('6 Bars');
      expect(cards[3].querySelector('.ability-card-body')!.textContent).toContain('9 Bars');
    });
  }

  for (const name of ['Cai', 'Leda', 'Dietrich', 'Theodora', 'Anatolia', 'Talimun', 'Bertrand', 'Orchel', 'Eshmel (M)', 'Eshmel (F)']) {
    it(`calculates ${name}'s Blaze HP costs from displayed maximum HP`, () => {
      const { fixture, page, host } = render();
      state.setUnit(unitId(name));
      state.setStartStat('hp', 31);
      page.summaryTab.set('blaze');
      fixture.detectChanges();
      const costs = page.sheetUnit()!.blaze!.arts.map((art) => art.hpCost);
      expect(page.sheetArtCards(page.focusedTimeline()!).map((art) => art.headingStat?.value))
        .toEqual(costs.map((cost) => String(Math.ceil(31 * Number.parseFloat(cost!) / 100))));
      expect(Array.from(host.querySelectorAll<HTMLElement>('[data-panel="blaze"] .ability-cost'))
        .every((cost) => !cost.textContent!.includes('%'))).toBeTrue();

      state.setStartStat('hp', 40);
      fixture.detectChanges();
      expect(page.sheetArtCards(page.focusedTimeline()!).map((art) => art.headingStat?.value))
        .toEqual(costs.map((cost) => String(Math.ceil(40 * Number.parseFloat(cost!) / 100))));

      state.setStartStat('hp', null);
      fixture.detectChanges();
      expect(page.sheetArtCards(page.focusedTimeline()!).map((art) => art.headingStat?.value))
        .toEqual(costs.map((cost) => cost ?? undefined));
    });
  }

  it('keeps Blaze effectiveness badges aligned when HP costs change width', () => {
    const { fixture, page, host } = render();
    document.body.appendChild(host);
    try {
      state.setUnit(unitId('Eshmel (M)'));
      page.summaryTab.set('blaze');
      fixture.detectChanges();
      const summary = host.querySelector<HTMLElement>('.mapper-summary')!;
      summary.style.width = '300px';
      summary.style.gridTemplateColumns = 'minmax(0, 1fr)';
      const cards = host.querySelectorAll<HTMLElement>('[data-panel="blaze"] app-ability-card');
      state.setStartStat('hp', null);
      fixture.detectChanges();
      const positions = Array.from(cards, (card) =>
        card.querySelector('.ability-effectiveness')!.getBoundingClientRect().left);
      expect(cards[0].querySelector('.ability-cost')!.textContent!.trim()).toBe('20%');
      for (const hp of [31, 40]) {
        state.setStartStat('hp', hp);
        fixture.detectChanges();
        Array.from(cards).forEach((card, index) => {
          expect(card.querySelector('.ability-effectiveness')!.getBoundingClientRect().left).toBeCloseTo(positions[index], 1);
          const cost = card.querySelector('.ability-cost')!.getBoundingClientRect();
          const arrow = card.querySelector('.ability-card-chevron')!.getBoundingClientRect();
          expect(cost.right).toBeLessThanOrEqual(arrow.left);
        });
      }
      expect(cards[0].querySelector('.ability-cost')!.textContent!.trim()).toBe('8');
    } finally {
      host.remove();
    }
  });

  it('fills every two-column summary list down the left column before starting the right', () => {
    const { fixture, host } = render();
    document.body.appendChild(host);
    state.setSkillRank('blackMagic', 'S+');
    state.setSkillRank('whiteMagic', 'S+');
    state.setCharacterLoadout(seed().id, { combatArts: ['Wrath Strike', 'Haze Slice'] });
    fixture.detectChanges();
    const lists = host.querySelectorAll<HTMLElement>('.summary-tab-list:not(.combat-arts-list)');
    expect(lists.length).toBe(3);
    const combatArts = host.querySelector<HTMLElement>('[data-panel="combatArts"] .sheet-cards')!;
    expect(combatArts.querySelectorAll('app-ability-card').length).toBe(2);
    expect(combatArts.querySelectorAll('button[aria-label="Choose combat arts"]').length).toBe(1);
    for (const list of Array.from(lists)) {
      const entries = Array.from(list.children).map((child) => child.getBoundingClientRect());
      if (entries.length < 2) continue;
      const split = Math.ceil(entries.length / 2);
      for (let index = 0; index < split; index++) {
        expect(entries[index].left).withContext(list.parentElement!.dataset['panel']!).toBeCloseTo(entries[0].left, 0);
        if (index > 0) expect(entries[index].top).toBeGreaterThan(entries[index - 1].top);
      }
      expect(entries[split].left).toBeGreaterThan(entries[0].left);
      expect(entries[split].top).toBeCloseTo(entries[0].top, 0);
      for (let index = split + 1; index < entries.length; index++) {
        expect(entries[index].left).toBeCloseTo(entries[split].left, 0);
        expect(entries[index].top).toBeGreaterThan(entries[index - 1].top);
      }
    }
    host.remove();
  });

  it('shows one empty magic slot in the summary and one per missing type in the detailed sheet', () => {
    const { fixture, page, host } = render();
    for (const [black, white, attacks, assists] of [
      ['E', 'E', 0, 0],
      ['D', 'E', 1, 0],
      ['E', 'D', 0, 1],
      ['D', 'D', 1, 1],
    ] as const) {
      state.setSkillRank('blackMagic', black);
      state.setSkillRank('whiteMagic', white);
      page.sheetExpanded.set(false);
      page.summaryTab.set('magic');
      fixture.detectChanges();
      const summary = host.querySelector<HTMLElement>('[data-panel="magic"]')!;
      expect(summary.querySelectorAll('.sheet-item-row').length).withContext(`${black}/${white}`).toBe(attacks + assists);
      const empty = summary.querySelectorAll('.sheet-row:has(.empty-box)');
      expect(empty.length).withContext(`${black}/${white}`).toBe(attacks + assists === 0 ? 1 : 0);
      if (empty.length) expect(empty[0].textContent!.trim()).toBe('None');

      page.sheetExpanded.set(true);
      page.sheetPage.set('arts');
      fixture.detectChanges();
      const inventory = host.querySelector<HTMLElement>('#mapper-character-sheet .inventory-column')!;
      for (const [label, count] of [['Attack Magic', attacks], ['Assist Magic', assists]] as const) {
        const heading = Array.from(inventory.querySelectorAll<HTMLElement>('.sheet-heading'))
          .find((element) => element.textContent!.includes(label))!;
        const rows: Element[] = [];
        for (let row = heading.nextElementSibling; row && !row.classList.contains('sheet-heading'); row = row.nextElementSibling) {
          rows.push(row);
        }
        expect(rows.filter((row) => row.classList.contains('sheet-item-row')).length).withContext(label).toBe(count);
        const missing = rows.filter((row) => row.querySelector('.empty-box'));
        expect(missing.length).withContext(label).toBe(count ? 0 : 1);
        if (missing.length) expect(missing[0].textContent!.trim()).toBe('None');
      }
    }
  });

  it('keeps equipped and mounted ability slots and combat-art slots divided in both views', () => {
    const { fixture, page, host } = render();
    document.body.appendChild(host);
    try {
      state.addAvailableClass(classId('Gladiator'));
      state.setClass(seed().id, classId('Gladiator'));
      state.setCharacterLoadout(seed().id, {
        abilities: ['Swordfaire'], combatArts: ['Wrath Strike', 'Curved Shot', 'Lend Strength'],
      });
      page.summaryTab.set('abilities');
      fixture.detectChanges();

      const checkAbilityRows = (root: HTMLElement) => {
        const filled = Array.from(root.querySelectorAll<HTMLElement>('.sheet-detail'))
          .find((row) => row.textContent!.includes('Swordfaire'))!;
        const empty = root.querySelector<HTMLElement>('button[aria-label="Choose abilities"]')!;
        expect(getComputedStyle(filled).backgroundImage).not.toBe('none');
        expect(getComputedStyle(empty).backgroundImage).not.toBe('none');
      };
      const checkArts = (root: HTMLElement) => {
        const cards = Array.from(root.querySelectorAll<HTMLElement>('.combat-arts-list app-ability-card'));
        const card = (name: string) => cards.find((entry) => entry.textContent!.includes(name))!;
        expect(card('Wrath Strike').classList.contains('sheet-art--unusable')).toBeFalse();
        expect(card('Curved Shot').classList.contains('sheet-art--unusable')).toBeTrue();
        expect(card('Lend Strength').classList.contains('sheet-art--unusable')).toBeFalse();
        expect(Number(getComputedStyle(card('Curved Shot').querySelector('.ability-card-heading')!).opacity)).toBeLessThan(1);
        const details = card('Curved Shot').querySelector<HTMLDetailsElement>('details')!;
        details.open = true;
        expect(getComputedStyle(details.querySelector('.ability-card-body')!).opacity).toBe('1');
        expect(getComputedStyle(card('Wrath Strike')).backgroundImage).not.toBe('none');
      };

      const summary = host.querySelector<HTMLElement>('.mapper-summary')!;
      const abilities = summary.querySelector<HTMLElement>('[data-panel="abilities"]')!;
      checkAbilityRows(abilities);
      expect(Array.from(abilities.querySelectorAll('h4')).map((heading) => heading.textContent!.trim())).toEqual(['Abilities']);
      const mounted = abilities.querySelector<HTMLElement>('[aria-label="Mounted ability: Empty"]')!.parentElement!;
      expect(mounted.parentElement).toBe(abilities.querySelector('.summary-tab-list'));
      expect(getComputedStyle(mounted).backgroundImage).not.toBe('none');
      checkArts(summary.querySelector('[data-panel="combatArts"]')!);
      state.setCharacterLoadout(seed().id, { combatArts: ['Curved Shot'] });
      fixture.detectChanges();
      expect(getComputedStyle(summary.querySelector('.combat-arts-list button[aria-label="Choose combat arts"]')!).backgroundImage).not.toBe('none');

      state.setCharacterLoadout(seed().id, { combatArts: ['Wrath Strike', 'Curved Shot', 'Lend Strength'] });
      page.sheetExpanded.set(true);
      page.sheetPage.set('stats');
      fixture.detectChanges();
      const detail = host.querySelector<HTMLElement>('#mapper-character-sheet')!;
      checkAbilityRows(detail.querySelector('.ability-column')!);
      const heading = Array.from(detail.querySelectorAll<HTMLElement>('.ability-column h4'))
        .find((element) => element.textContent!.trim() === 'Mounted Ability')!;
      expect(heading.parentElement!.nextElementSibling!.querySelector('.empty-box')).not.toBeNull();
      checkArts(detail);
      state.setCharacterLoadout(seed().id, { combatArts: ['Curved Shot'] });
      fixture.detectChanges();
      expect(getComputedStyle(detail.querySelector('.combat-arts-list button[aria-label="Choose combat arts"]')!).backgroundImage).not.toBe('none');
    } finally {
      host.remove();
    }
  });

  it('aligns detailed growth, basic and combat stat values above their row rules', () => {
    const { fixture, page, host } = render();
    document.body.appendChild(host);
    try {
      STAT_KEYS.forEach((stat) => state.setStartStat(stat, 20));
      page.sheetExpanded.set(true);
      for (const growth of [true, false]) {
        page.sheetGrowth.set(growth);
        fixture.detectChanges();
        const rows = host.querySelectorAll<HTMLElement>('#mapper-character-sheet .sheet-stats > div');
        expect(rows.length).toBeGreaterThan(0);
        for (const row of Array.from(rows)) {
          const label = row.querySelector('dt')!.getBoundingClientRect();
          const value = row.querySelector('dd')!.getBoundingClientRect();
          expect(getComputedStyle(row).alignItems).toBe('baseline');
          expect(row.getBoundingClientRect().bottom - Math.max(label.bottom, value.bottom)).toBeGreaterThan(3);
        }
      }
    } finally {
      host.remove();
    }
  });

  it('floats summary item details over the list without moving rows or dimming them', () => {
    const { fixture, page, host } = render();
    document.body.appendChild(host);
    try {
      page.equipmentSectionId.set(seed().id);
      page.onEquipmentConfirmed(['Iron Sword', 'Bronze Sword', 'Wooden Bow', 'Iron Bow']);
      page.summaryTab.set('inventory');
      fixture.detectChanges();
      const list = host.querySelector<HTMLElement>('[data-panel="inventory"] .summary-tab-list')!;
      const positions = () => {
        const origin = list.getBoundingClientRect();
        return Array.from(list.children).map((row) => {
          const rect = row.getBoundingClientRect();
          return [Math.round(rect.left - origin.left), Math.round(rect.top - origin.top)];
        });
      };
      const closed = positions();
      const items = list.querySelectorAll<HTMLDetailsElement>('details');
      for (const index of [0, 2]) {
        items[index].open = true;
        fixture.detectChanges();
        expect(positions()).withContext(`item ${index}`).toEqual(closed);
        const popover = items[index].querySelector<HTMLElement>('.equipment-details')!;
        popover.scrollIntoView({ block: 'end' });
        const box = popover.getBoundingClientRect();
        const card = host.querySelector('.mapper-summary')!.getBoundingClientRect();
        if (index === 2) {
          expect(box.bottom).withContext(`item ${index} overflows the card`).toBeGreaterThan(card.bottom);
        }
        // The bottom of the popover is on top of the rows and card edge below it rather than clipped.
        const hit = document.elementFromPoint(box.left + box.width / 2, box.bottom - 4);
        expect(popover.contains(hit)).withContext(`item ${index}`).toBeTrue();
        let opacity = 1;
        for (let element: HTMLElement | null = popover; element && element !== host; element = element.parentElement) {
          opacity *= Number(getComputedStyle(element).opacity);
        }
        expect(opacity).withContext(`item ${index}`).toBe(1);
        items[index].open = false;
      }
      const unusable = list.querySelector<HTMLElement>('.sheet-item-row.unusable .picker-item-name')!;
      expect(Number(getComputedStyle(unusable).opacity)).toBeLessThan(1);
    } finally {
      host.remove();
    }
  });

  it('fills five combat-art slots down the left before using the right, including empty slots', () => {
    const { fixture, page, host } = render();
    document.body.appendChild(host);
    const names = ['Curved Shot', 'Encloser', 'Wrath Strike', 'Haze Slice', 'Rend Armor', 'Gale Blow', 'Chop', 'Blaze Blow'];
    for (const { count, leftCount } of [{ count: 2, leftCount: 3 }, { count: 4, leftCount: 4 },
      { count: 5, leftCount: 5 }, { count: 6, leftCount: 5 }, { count: 8, leftCount: 5 }]) {
      page.sheetExpanded.set(false);
      state.setCharacterLoadout(seed().id, { combatArts: names.slice(0, count) });
      fixture.detectChanges();
      const list = host.querySelector<HTMLElement>('[data-panel="combatArts"] .combat-arts-list')!;
      const slots = Array.from(list.children).map((child) => child.getBoundingClientRect());
      expect(slots.length).toBe(Math.max(3, count));
      for (let index = 0; index < leftCount; index++) {
        expect(slots[index].left).withContext(`${count} arts, slot ${index + 1}`).toBeCloseTo(slots[0].left, 0);
        if (index > 0) expect(slots[index].top).toBeGreaterThan(slots[index - 1].top);
      }
      if (count === 2) {
        expect(list.children[2].matches('button[aria-label="Choose combat arts"]')).toBeTrue();
      }
      if (slots.length > leftCount) {
        expect(slots[leftCount].left).toBeGreaterThan(slots[0].left);
        expect(slots[leftCount].top).toBeCloseTo(slots[0].top, 0);
      }
      page.sheetExpanded.set(true);
      page.sheetPage.set('arts');
      fixture.detectChanges();
      const detailed = Array.from(host.querySelector<HTMLElement>('#mapper-character-sheet .combat-arts-list')!.children)
        .map((child) => child.getBoundingClientRect());
      expect(detailed.length).toBe(slots.length);
      for (let index = 0; index < leftCount; index++) {
        expect(detailed[index].left).withContext(`expanded ${count} arts, slot ${index + 1}`).toBeCloseTo(detailed[0].left, 0);
        if (index > 0) expect(detailed[index].top).toBeGreaterThan(detailed[index - 1].top);
      }
      if (detailed.length > leftCount) {
        expect(detailed[leftCount].left).toBeGreaterThan(detailed[0].left);
        expect(detailed[leftCount].top).toBeCloseTo(detailed[0].top, 0);
      }
    }
    host.remove();
  });

  it('replaces the stacked identity at scroll speed before pinning the timeline and reverses on return', async () => {
    const realMatchMedia = window.matchMedia.bind(window);
    // Stacked (900px) but wider than the 720px phone layout, where the summary would scroll away instead.
    spyOn(window, 'matchMedia').and.callFake((query: string) =>
      realMatchMedia(query.includes('720px') ? '(max-width: 0px)' : '(min-width: 0px)'));
    const { fixture, page, host } = render(false);
    const main = document.createElement('main');
    document.body.appendChild(main);
    main.appendChild(host);
    host.querySelector<HTMLElement>('.seeds')!.style.overflow = 'visible';
    page.betaView.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    const timeline = host.querySelector<HTMLElement>('app-seed-timeline')!.parentElement!;
    const summary = host.querySelector<HTMLElement>('.page-header .mapper-summary')!;
    const identity = summary.querySelector<HTMLElement>('.summary-identity-column')!;
    const gap = parseFloat(getComputedStyle(summary).rowGap) || 0;
    const distance = 100 + gap;
    let timelineTop = 500;
    spyOn(main, 'getBoundingClientRect').and.returnValue(DOMRect.fromRect({ y: 0 }));
    spyOn(summary, 'getBoundingClientRect').and.returnValue(DOMRect.fromRect({ height: 400 }));
    spyOn(identity, 'getBoundingClientRect').and.returnValue(DOMRect.fromRect({ height: 100 }));
    spyOn(timeline, 'getBoundingClientRect').and.callFake(() => DOMRect.fromRect({ y: timelineTop }));
    const scroll = async (top: number) => {
      timelineTop = top;
      main.dispatchEvent(new Event('scroll'));
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      fixture.detectChanges();
    };
    await scroll(500);
    expect(page.identityOffset()).toBe(0);
    await scroll(400 - distance / 2);
    expect(page.identityOffset()).toBeCloseTo(distance / 2, 1);
    expect(identity.hasAttribute('inert')).toBeFalse();
    await scroll(400 - distance);
    expect(page.identityOffset()).toBeCloseTo(distance, 1);
    expect(identity.hasAttribute('inert')).toBeTrue();
    await scroll(400 - distance - 50);
    expect(page.identityOffset()).toBeCloseTo(distance, 1);
    await scroll(400 - distance / 2);
    expect(page.identityOffset()).toBeCloseTo(distance / 2, 1);
    expect(identity.hasAttribute('inert')).toBeFalse();
    await scroll(500);
    expect(page.identityOffset()).toBe(0);
    expect(identity.hasAttribute('inert')).toBeFalse();
    const seeds = host.querySelector<HTMLElement>('.seeds')!;
    seeds.style.overflow = 'auto';
    spyOn(seeds, 'getBoundingClientRect').and.returnValue(DOMRect.fromRect({ y: 25 }));
    timelineTop = 425 - distance / 2;
    seeds.dispatchEvent(new Event('scroll'));
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    fixture.detectChanges();
    expect(page.identityOffset()).toBeCloseTo(distance / 2, 1);
    fixture.destroy();
    main.remove();
  });

  it('keeps the single-level button and batch modal in Mapper mode', () => {
    const { fixture, page, host } = render(false);
    document.body.appendChild(host);
    const count = seed().rows.length;
    const single = host.querySelector<HTMLButtonElement>('.timeline-footer .ghost-button')!;
    const remove = host.querySelector<HTMLButtonElement>('.timeline-remove-level')!;
    expect(single.textContent).toContain(`+ Lv ${page.endLevelOf(page.sectionViews()[0]) + 1}`);
    expect(remove.getBoundingClientRect().right)
      .toBeCloseTo(host.querySelector('.timeline-footer')!.getBoundingClientRect().right, 0);
    single.click();
    fixture.detectChanges();
    expect(seed().rows.length).toBe(count + 1);
    expect(page.levelEntry()).toBeNull();
    Array.from(host.querySelectorAll<HTMLButtonElement>('.page-header-actions button'))
      .find((button) => button.textContent!.includes('Add levels'))!.click();
    fixture.detectChanges();
    expect(host.querySelector('app-level-entry-dialog')).not.toBeNull();
    expect(host.querySelectorAll('app-level-entry-dialog .stat-toggle').length).toBe(9);
    expect(seed().rows.length).toBe(count + 1);
    host.querySelector<HTMLButtonElement>('app-level-entry-dialog .dialog-footer .button')!.click();
    fixture.detectChanges();
    expect(page.levelEntry()).toBeNull();
    expect(seed().rows.length).toBe(count + 1);
    host.remove();
  });

  it('masks scrolling borders behind the unboxed page header and preserves the timeline outline', () => {
    const { host } = render();
    host.style.setProperty('--bg', '#0b1a1c');
    host.style.setProperty('--page-gradient', 'radial-gradient(120% 80% at 50% 0%, #133034 0%, transparent 70%)');
    const header = getComputedStyle(host.querySelector('.page-header')!);
    const bar = getComputedStyle(host.querySelector('.timeline-bar')!);
    const panel = getComputedStyle(host.querySelector('.timeline')!);
    expect(header.position).toBe('sticky');
    expect(header.borderTopWidth).toBe('0px');
    expect(header.backgroundColor).toBe('rgb(11, 26, 28)');
    expect(header.backgroundImage).toContain('radial-gradient');
    expect(header.backgroundAttachment.split(',').every((layer) => layer.trim() === 'fixed')).toBeTrue();
    expect(header.backdropFilter).toBe('none');
    expect(bar.position).toBe('sticky');
    expect(bar.borderTopLeftRadius).toBe('10px');
    expect(bar.borderBottomWidth).toBe('0px');
    expect(bar.borderBottomLeftRadius).toBe('0px');
    expect(panel.borderBottomLeftRadius).toBe('10px');
  });

  it('joins sticky stat headers to the toolbar without a peek-through gap and masks the outer corner seams', () => {
    const { fixture, host } = render();
    const timeline = fixture.debugElement.query(By.directive(SeedTimelineComponent)).componentInstance as SeedTimelineComponent;
    timeline.barHeight.set(100);
    fixture.detectChanges();
    const bar = host.querySelector('.timeline-bar')!;
    const head = getComputedStyle(host.querySelector('.tgrid-band--head')!);
    const growth = getComputedStyle(host.querySelector('.tgrid-band--growth')!);
    const base = parseFloat(getComputedStyle(bar).top);
    expect(head.position).toBe('sticky');
    expect(growth.position).toBe('sticky');
    expect(parseFloat(head.top)).toBeCloseTo(base + 100, 1);
    const headHeight = parseFloat(head.height);
    const shadow = getComputedStyle(host.querySelector('.tgrid-band')!).boxShadow;
    expect(parseFloat(growth.top) - parseFloat(head.top) - headHeight).toBeLessThan(4);
    expect(shadow).not.toBe('none');
    expect(getComputedStyle(bar, '::before').content).not.toBe('none');
    expect(getComputedStyle(bar, '::before').pointerEvents).toBe('none');
    expect(getComputedStyle(bar, '::after').borderTopLeftRadius).toBe('10px');
    expect(getComputedStyle(bar, '::after').borderBottomWidth).toBe('0px');
  });

  it('aligns the sticky header double borders with the toolbar frame', () => {
    const { host } = render();
    const panel = host.querySelector<HTMLElement>('.timeline')!;
    const panelRect = panel.getBoundingClientRect();
    const panelStyle = getComputedStyle(panel);
    const bar = host.querySelector<HTMLElement>('.timeline-bar')!;
    const barRect = bar.getBoundingClientRect();
    const barStyle = getComputedStyle(bar);
    const frame = getComputedStyle(bar, '::after');
    const inner = getComputedStyle(bar, '::before');
    const colorProbe = document.createElement('span');
    colorProbe.style.color = 'var(--frame-inner-line)';
    panel.appendChild(colorProbe);
    const innerColor = getComputedStyle(colorProbe).color;
    colorProbe.remove();
    const left = barRect.left + parseFloat(barStyle.borderLeftWidth) + parseFloat(frame.left);
    const right = barRect.right - parseFloat(barStyle.borderRightWidth) - parseFloat(frame.right);
    expect(Math.abs(left - panelRect.left)).toBeLessThan(1);
    expect(Math.abs(right - panelRect.right)).toBeLessThan(1);
    expect(frame.borderLeftColor).toBe(panelStyle.borderLeftColor);
    expect(inner.borderLeftColor).toBe(innerColor);
    expect(parseFloat(inner.borderTopLeftRadius)).toBeGreaterThan(0);
    expect(panelStyle.boxShadow).toContain(innerColor);

    for (const band of host.querySelectorAll<HTMLElement>('.tgrid-band')) {
      const rect = band.getBoundingClientRect();
      const edge = getComputedStyle(band, '::before');
      expect(rect.width).toBeGreaterThan(0);
      expect(Math.abs(rect.left + parseFloat(edge.left) - left)).toBeLessThan(1);
      expect(Math.abs(rect.right - parseFloat(edge.right) - right)).toBeLessThan(1);
      expect(edge.borderLeftColor).toBe(frame.borderLeftColor);
      expect(edge.borderRightColor).toBe(frame.borderRightColor);
      expect(edge.backgroundImage).toContain(innerColor);
      expect(edge.backgroundSize).toContain('1px 100%');
      expect(edge.backgroundPosition).toContain('3px');
      expect(Math.abs(rect.left + parseFloat(edge.left) + parseFloat(edge.borderLeftWidth) + 3
        - (barRect.left + parseFloat(barStyle.borderLeftWidth) + parseFloat(inner.left)))).toBeLessThan(1);
      expect(edge.pointerEvents).toBe('none');
    }
  });

  it('joins the mobile toolbar and growth frames without overlapping controls', () => {
    const { host } = render();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;height:900px;border:0;visibility:hidden';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      document.head.querySelectorAll('style').forEach((style) => doc.head.appendChild(style.cloneNode(true)));
      const timeline = host.querySelector<HTMLElement>('app-seed-timeline')!.cloneNode(true) as HTMLElement;
      doc.body.appendChild(timeline);
      const bar = timeline.querySelector<HTMLElement>('.timeline-bar')!;
      const picker = timeline.querySelector<HTMLElement>('.timeline-picker')!;
      const select = timeline.querySelector<HTMLElement>('.timeline-select')!;
      const actions = timeline.querySelector<HTMLElement>('.timeline-actions-trigger')!;
      const view = frame.contentWindow!;
      for (const width of [220, 320, 390]) {
        frame.style.width = `${width}px`;
        const barRect = bar.getBoundingClientRect();
        const barStyle = view.getComputedStyle(bar);
        const outer = view.getComputedStyle(bar, '::after');
        const left = barRect.left + parseFloat(barStyle.borderLeftWidth) + parseFloat(outer.left);
        const right = barRect.right - parseFloat(barStyle.borderRightWidth) - parseFloat(outer.right);
        for (const band of timeline.querySelectorAll<HTMLElement>('.tgrid-band')) {
          const rect = band.getBoundingClientRect();
          const edge = view.getComputedStyle(band, '::before');
          expect(Math.abs(rect.left + parseFloat(edge.left) - left)).toBeLessThan(0.25);
          expect(Math.abs(rect.right - parseFloat(edge.right) - right)).toBeLessThan(0.25);
        }
        const pickerRect = picker.getBoundingClientRect();
        const selectRect = select.getBoundingClientRect();
        const actionRect = actions.getBoundingClientRect();
        expect(selectRect.right).toBeLessThanOrEqual(pickerRect.right + 1);
        expect(pickerRect.right <= actionRect.left + 1 || pickerRect.bottom <= actionRect.top + 1).toBeTrue();
      }
    } finally {
      frame.remove();
    }
  });

  it('only shows class helper text in the growth row, not beneath each level', () => {
    const { host } = render();

    expect(host.querySelectorAll('.tgrid-level-line').length).toBeGreaterThan(0);
    for (const label of host.querySelectorAll('.tgrid-level-line')) {
      expect(label.parentElement!.querySelector('.tgrid-class')).toBeNull();
    }
    const classLabels = host.querySelectorAll('.tgrid-class');
    expect(classLabels.length).toBeGreaterThan(0);
    for (const label of classLabels) {
      expect(label.closest('.tgrid-band--growth')).not.toBeNull();
    }
  });

  it('measures a late timeline and reconnects sticky offsets when its header is recreated without refreshing', async () => {
    const { page } = render();
    const views = page.sectionViews();
    const visible = signal(false);
    spyOn(page, 'sectionViews').and.callFake(computed(() => visible() ? views : []));
    let height = 88;
    spyOn(HTMLElement.prototype, 'getBoundingClientRect').and.callFake(function (this: HTMLElement) {
      return new DOMRect(0, 0, 500, this.classList.contains('timeline-bar') ? height : 20);
    });
    const observe = spyOn(ResizeObserver.prototype, 'observe').and.callThrough();
    const disconnect = spyOn(ResizeObserver.prototype, 'disconnect').and.callThrough();
    const fixture = TestBed.createComponent(SeedTimelineComponent);
    fixture.componentRef.setInput('mapper', page);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.timeline-bar')).toBeNull();

    visible.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    const first = fixture.nativeElement.querySelector('.timeline-bar') as HTMLElement;
    expect(observe).toHaveBeenCalledWith(first);
    expect(fixture.componentInstance.barHeight()).toBe(88);

    visible.set(false);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(disconnect).toHaveBeenCalled();

    height = 132;
    visible.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    const replacement = fixture.nativeElement.querySelector('.timeline-bar') as HTMLElement;
    expect(replacement).not.toBe(first);
    expect(observe).toHaveBeenCalledWith(replacement);
    expect(fixture.componentInstance.barHeight()).toBe(132);
    fixture.detectChanges();
    const head = getComputedStyle(fixture.nativeElement.querySelector('.tgrid-band--head'));
    const bar = getComputedStyle(replacement);
    expect(parseFloat(head.top)).toBeCloseTo(parseFloat(bar.top) + 132, 1);
    fixture.destroy();
  });

  it('selects and clears a battalion for only the focused branch', () => {
    const { fixture, page, host } = render(false);
    const first = state.addBranch(seed().id, seed().rows[0].id, { classId: classId('Diviner'), chance: 100, passed: true })!;
    const latest = state.addBranch(seed().id, seed().rows[0].id, { classId: classId('Gladiator'), chance: 100, passed: true })!;
    fixture.detectChanges();
    const timeline = host.querySelector<HTMLSelectElement>('.timeline-picker select')!;
    timeline.value = String(first);
    timeline.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const battalion = page.battalions().find((candidate) => candidate.mag > 0)!;
    const assign = () => Array.from(host.querySelectorAll<HTMLButtonElement>('app-stat-increase-menu button'))
      .find((button) => button.textContent!.trim() === 'Assign')!;
    assign().click();
    fixture.detectChanges();
    page.onBattalionConfirmed(battalion);
    fixture.detectChanges();
    const branch = () => page.sectionViews().find((view) => view.section.id === first)!;
    expect(page.battalionOf(branch())?.id).toBe(battalion.id);
    expect(state.seedMap().sections.find((section) => section.id === latest)!.battalionId ?? null).toBeNull();
    expect(seed().battalionId ?? null).toBeNull();
    expect(page.statTotalTitle(page.endStatsOf(branch())[STAT_KEYS.indexOf('mag')])).toContain(battalion.name);
    assign().click();
    page.onBattalionConfirmed(null);
    fixture.detectChanges();
    expect(page.battalionOf(branch())).toBeNull();
  });

  it('retains a battalion but does not count it while mounted, including after an inline reclass', () => {
    const { fixture, page, host } = render();
    const view = () => page.sectionViews()[0];
    const battalion = page.battalions()[0];
    state.setBattalion(seed().id, battalion.id);
    state.addAvailableClass(classId('Ornius Rider'));
    state.setReclass(seed().id, seed().rows[1].id, classId('Ornius Rider'));
    fixture.detectChanges();
    const withBattalion = page.endStatsOf(view());
    expect(page.battalionHint(view())).toContain('Not counted');
    expect(page.battalionOf(view())?.id).toBe(battalion.id);
    const companion = () => host.querySelector<HTMLImageElement>('.summary-identity .summary-companion-icon');
    expect(companion()?.alt).toBe('Mount');
    state.addAvailableClass(classId('Gladiator'));
    state.setReclass(seed().id, seed().rows[2].id, classId('Gladiator'));
    fixture.detectChanges();
    expect(companion()?.alt).toBe('Battalion');
    expect(companion()?.title).toContain(battalion.name);
    state.setReclass(seed().id, seed().rows[2].id, classId('Ornius Rider'));
    state.setBattalion(seed().id, null);
    expect(page.endStatsOf(view()).map((stat) => stat.value)).toEqual(withBattalion.map((stat) => stat.value));
  });

  it('preserves different battalions on end branches when restoring saves', () => {
    const { page } = render();
    const first = page.battalions()[0];
    const second = page.battalions()[1];
    state.setBattalion(seed().id, first.id);
    const branch = state.addBranch(seed().id, seed().rows.at(-1)!.id, {
      classId: classId('Diviner'), chance: 100, passed: true,
    })!;
    state.setBattalion(branch, second.id);
    const snapshot = state.snapshot();
    state.restore(snapshot, null);
    expect(state.seedMap().sections.map((section) => section.battalionId)).toEqual([first.id, second.id]);
  });

  it('opens equipment for the focused timeline', () => {
    const { fixture, page, host } = render();
    page.summaryTab.set('inventory');
    fixture.detectChanges();
    const equipmentButton = () => host.querySelector<HTMLButtonElement>(
      page.sheetExpanded() ? '.inventory-column .sheet-heading .heading-action' : '[data-panel="inventory"] .heading-action',
    )!;
    equipmentButton().click();
    fixture.detectChanges();
    expect(page.equipmentSectionId()).toBe(seed().id);
    expect(host.querySelector('app-equipment-dialog')).not.toBeNull();
    page.onEquipmentConfirmed(['Wooden Sword']);
    fixture.detectChanges();
    expect(state.seedMap().loadout?.equipment).toContain('Wooden Sword');
    host.querySelector<HTMLButtonElement>('.summary-expand')!.click();
    fixture.detectChanges();
    expect(host.querySelector('#mapper-character-sheet')!.textContent).toContain('Wooden Sword');
    equipmentButton().click();
    fixture.detectChanges();
    expect(host.querySelector('app-equipment-dialog')).not.toBeNull();
  });

  it('labels each timeline with only its final branch action', () => {
    const { fixture, page, host } = render();
    const first = state.addBranch(seed().id, seed().rows[0].id, { classId: classId('Diviner'), chance: 40, passed: true })!;
    const firstSection = state.seedMap().sections.find((section) => section.id === first)!;
    const second = state.addBranch(first, firstSection.rows[0].id, { classId: classId('Gladiator'), chance: 40, passed: false })!;
    state.addBranch(seed().id, seed().rows[0].id, { classId: classId('Hunter'), chance: 0, passed: true, reclass: true });
    fixture.detectChanges();

    const options = Array.from(host.querySelectorAll<HTMLOptionElement>('.timeline-select option')).map((option) => option.textContent!.trim());
    const secondView = page.sectionViews().find((view) => view.section.id === second)!;
    expect(options[0]).toBe('Current');
    expect(options[1]).toBe('Seed');
    expect(options[2]).toContain('Diviner ✓ Lv');
    expect(options[3]).toBe(`→ Gladiator ✗ Lv ${secondView.firstLevel - 1}`);
    expect(options[4]).toContain('↻ Hunter Lv');
  });

  it('defaults to the latest timeline and lets Current follow new branches', () => {
    const { fixture, host } = render();
    const first = state.addBranch(seed().id, seed().rows[0].id, { classId: classId('Diviner'), chance: 40, passed: true })!;
    fixture.detectChanges();

    const timeline = fixture.debugElement.query(By.directive(SeedTimelineComponent)).componentInstance as SeedTimelineComponent;
    const select = host.querySelector<HTMLSelectElement>('.timeline-select')!;
    expect(select.value).toBe('current');
    expect(timeline.focused()!.section.id).toBe(first);

    select.value = String(seed().id);
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(timeline.focused()!.section.id).toBe(seed().id);

    select.value = 'current';
    select.dispatchEvent(new Event('change'));
    const second = state.addBranch(seed().id, seed().rows[0].id, { classId: classId('Gladiator'), chance: 40, passed: false })!;
    fixture.detectChanges();
    expect(select.value).toBe('current');
    expect(timeline.focused()!.section.id).toBe(second);

  });

  for (const reclass of [false, true]) {
    for (const selected of [false, true]) {
      it(`appends a ${reclass ? 'reclass' : 'exam'} to ${selected ? 'the selected branch' : 'Current'} from the header`, () => {
        const { fixture, page, host } = render();
        const first = state.addBranch(seed().id, seed().rows[0].id, { classId: classId('Diviner'), chance: 40, passed: false })!;
        const latest = state.addBranch(seed().id, seed().rows[0].id, { classId: classId('Gladiator'), chance: 40, passed: false })!;
        state.addAvailableClass(classId('Hunter'));
        fixture.detectChanges();

        const select = host.querySelector<HTMLSelectElement>('.timeline-select')!;
        select.value = selected ? String(first) : 'current';
        select.dispatchEvent(new Event('change'));
        fixture.detectChanges();

        const targetId = selected ? first : latest;
        const target = () => page.sectionViews().find((view) => view.section.id === targetId)!;
        const counts = new Map(state.seedMap().sections.map((section) => [section.id, section.rows.length]));
        const button = toggleButton(host, 'Exam / Reclass')!;
        expect(button.disabled).toBeFalse();
        expect(button.title).toContain(target().title);
        button.click();
        fixture.detectChanges();

        expect(page.examDialog()!.parentId).toBe(targetId);
        expect(page.examDialog()!.inline).toBeTrue();
        page.onExamConfirmed({ classId: classId('Hunter'), chance: 40, passed: true, reclass });
        fixture.detectChanges();

        for (const section of state.seedMap().sections) {
          expect(section.rows.length).toBe(counts.get(section.id)! + (section.id === targetId ? 1 : 0));
        }
        const row = target().section.rows.at(-1)!;
        if (reclass) {
          expect(row.reclassTo).toBe(classId('Hunter'));
        } else {
          expect(row.exam!.classId).toBe(classId('Hunter'));
        }
      });
    }
  }

  it('uses the selected timeline level limit for the header action and hint', () => {
    const { fixture, page, host } = render();
    const branchId = state.addBranch(seed().id, seed().rows[0].id, { classId: classId('Diviner'), chance: 40, passed: false })!;
    const branch = () => page.sectionViews().find((view) => view.section.id === branchId)!;
    while (page.endLevelOf(branch()) < MAX_LEVEL) {
      state.addLevel(branchId);
    }
    fixture.detectChanges();

    const button = toggleButton(host, 'Exam / Reclass')!;
    expect(button.disabled).toBeFalse();
    expect(button.title).toBe('Choose a level on this timeline for an exam or reclass');

    const select = host.querySelector<HTMLSelectElement>('.timeline-select')!;
    select.value = String(seed().id);
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(button.disabled).toBeFalse();
    expect(button.title).toContain('Seed');
    button.click();
    expect(page.examDialog()!.parentId).toBe(seed().id);
  });

  it('returns to Current when a map is loaded', () => {
    const { fixture, page, host } = render();
    const branch = state.addBranch(seed().id, seed().rows[0].id, { classId: classId('Diviner'), chance: 40, passed: true })!;
    fixture.detectChanges();
    const timeline = fixture.debugElement.query(By.directive(SeedTimelineComponent)).componentInstance as SeedTimelineComponent;
    timeline.focusBranch(seed().id);
    fixture.detectChanges();

    page.timelineResetVersion.update((version) => version + 1);
    fixture.detectChanges();
    expect(timeline.focused()!.section.id).toBe(branch);
    expect(host.querySelector<HTMLSelectElement>('.timeline-select')!.value).toBe('current');
  });

  it('focuses a newly confirmed branch when a timeline is explicitly selected', () => {
    const { fixture, page } = render();
    const timeline = fixture.debugElement.query(By.directive(SeedTimelineComponent)).componentInstance as SeedTimelineComponent;
    timeline.focusBranch(seed().id);
    fixture.detectChanges();

    page.openBranchAt(page.sectionViews()[0], 0);
    page.onExamConfirmed({ classId: classId('Diviner'), chance: 40, passed: true });
    fixture.detectChanges();

    expect(timeline.focused()!.section.id).toBe(state.seedMap().sections.at(-1)!.id);
    expect(timeline.focused()!.section.id).not.toBe(seed().id);
  });

  it('shows one timeline with a switcher where exams branch off, locking rows the branch shares', () => {
    const { fixture, page, host } = render();
    const afterRow = seed().rows[0].id;
    state.addBranch(seed().id, afterRow, { classId: classId('Diviner'), chance: 40, passed: true });
    state.addBranch(seed().id, afterRow, { classId: classId('Gladiator'), chance: 40, passed: true });

    fixture.detectChanges();

    expect(host.querySelector('app-seed-timeline')).not.toBeNull();
    expect(host.querySelector('.seed-group')).toBeNull();

    const chips = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.tgrid-fork .chip'));
    expect(chips().map((chip) => chip.firstChild!.textContent!.trim())).toEqual(['No branch', 'Diviner ✓', 'Gladiator ✓']);

    chips()[1].click();
    fixture.detectChanges();
    const timeline = fixture.debugElement.query(By.directive(SeedTimelineComponent)).componentInstance as SeedTimelineComponent;
    expect(timeline.focused()!.title).toBe('Exam 1');
    chips()[2].click();
    fixture.detectChanges();
    chips()[2].click();
    fixture.detectChanges();

    const levels = timeline.items().flatMap((item) => (item.kind === 'level' ? [item] : []));

    expect(timeline.focused()!.title).toBe('Exam 2');
    expect(levels.map((level) => [level.level, level.editable])).toEqual([
      [2, false],
      [3, true],
    ]);
    const info = host.querySelector<HTMLButtonElement>('.tgrid-fork .chip--event')!;
    const tooltip = info.querySelector<HTMLElement>('app-stat-tooltip')!;
    expect(tooltip.textContent).toContain('Gladiator exam passed');
    expect(tooltip.textContent).toContain('uses the Lv 3 roll');
    expect(tooltip.textContent).not.toContain('Predicted');
    expect(host.querySelector('.tgrid-fork .tgrid-event')).toBeNull();
    expect(host.querySelector('.rng-exam')).toBeNull();
    expect(info.getAttribute('aria-expanded')).toBe('true');
    expect(getComputedStyle(tooltip).visibility).toBe('visible');
    info.click();
    fixture.detectChanges();
    expect(getComputedStyle(tooltip).visibility).toBe('hidden');
    info.click();
    fixture.detectChanges();
    info.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(info.getAttribute('aria-expanded')).toBe('false');

    const strCells = Array.from(host.querySelectorAll<HTMLButtonElement>('.tgrid .cell')).filter((cell) =>
      cell.getAttribute('aria-label')!.startsWith('Str'),
    );
    expect(strCells[0].disabled).toBeTrue();
    strCells[1].click();
    fixture.detectChanges();

    expect(page.sectionViews()[2].section.rows[0].marks.str).toBe(1);
  });

  it('shows growth rates at the start and again where a branch changes class', () => {
    const { fixture, host } = render();
    state.addBranch(seed().id, seed().rows[0].id, { classId: classId('Gladiator'), chance: 40, passed: true });
    fixture.detectChanges();

    const timeline = fixture.debugElement.query(By.directive(SeedTimelineComponent)).componentInstance as SeedTimelineComponent;
    timeline.focusBranch(state.seedMap().sections[1].id);
    fixture.detectChanges();

    const labels = Array.from(host.querySelectorAll('.tgrid-label')).map((label) =>
      Array.from(label.children).map((part) => part.textContent!.trim()).join(' '),
    );
    expect(labels.filter((label) => label.startsWith('Growth'))).toEqual(['Growth Noble/Commoner', 'Growth Gladiator']);
    expect(host.querySelectorAll('.tgrid-growth').length).toBe(2 * STAT_KEYS.length);
  });

  it('keeps exam buttons aligned and clear of the following growth band', () => {
    const { fixture, page, host } = render();
    state.addAvailableClass(classId('Ornius Rider'));
    page.onClassChange(page.sectionViews()[0], classId('Ornius Rider'));
    fixture.detectChanges();
    const mount = page.mountsForClass(classId('Ornius Rider')).find((entry) => entry.name === 'Wild Ornius')!;
    page.onRowMountChange(page.sectionViews()[0], 1, mount.id);
    fixture.detectChanges();

    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;height:900px;border:0;visibility:hidden;pointer-events:none';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      const styles = doc.createElement('style');
      styles.textContent = Array.from(document.styleSheets, (sheet) =>
        Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n')).join('\n');
      doc.head.appendChild(styles);
      doc.body.replaceChildren(host.querySelector('app-seed-timeline')!.cloneNode(true));
      const bands = doc.querySelectorAll<HTMLElement>('.tgrid-band--growth');
      expect(bands.length).toBe(2);
      const button = bands[1].previousElementSibling as HTMLElement;
      const cell = button.previousElementSibling as HTMLElement;
      expect(button.classList.contains('tgrid-add')).toBeTrue();
      expect(cell.classList.contains('cell')).toBeTrue();
      for (const width of [320, 390, 1280]) {
        frame.style.width = `${width}px`;
        const bounds = button.getBoundingClientRect();
        const row = cell.getBoundingClientRect();
        const band = bands[1].getBoundingClientRect();
        const bandInset = parseFloat(frame.contentWindow!.getComputedStyle(bands[1], '::before').top);
        expect(bounds.top - row.top).withContext(`${width}px offset`).toBeCloseTo(-2, 0);
        expect(bounds.height).withContext(`${width}px height`).toBeCloseTo(row.height, 0);
        expect(bounds.bottom).withContext(`${width}px growth band`).toBeLessThanOrEqual(band.top + bandInset + 0.1);
      }
    } finally {
      frame.remove();
    }
  });

  it('highlights Mu’s personal growth bonuses but not class growth alone', () => {
    const { fixture, host } = render();
    state.setUnit(unitId('Mu'));
    fixture.detectChanges();
    const cells = host.querySelectorAll<HTMLElement>('.tgrid-growth');
    expect(cells.length).toBe(STAT_KEYS.length);
    for (const cell of Array.from(cells)) {
      expect(cell.querySelector('.stat-bonus')).not.toBeNull();
      expect(cell.querySelector('app-stat-tooltip')!.textContent).toContain('Modifier +20%');
    }
    state.setUnit(unitId('Cai'));
    state.setClass(seed().id, classId('Gladiator'));
    fixture.detectChanges();
    expect(host.querySelector('.tgrid-growth .stat-bonus')).toBeNull();
  });

  it('highlights mount growth contributions and updates them when changing class', () => {
    const { fixture, page, host } = render();
    state.addAvailableClass(classId('Ornius Rider'));
    page.onClassChange(page.sectionViews()[0], classId('Ornius Rider'));
    fixture.detectChanges();
    const mount = page.mountsForClass(classId('Ornius Rider')).find((mount) => mount.name === 'Wild Ornius')!;
    page.onMountChange(page.sectionViews()[0], mount.id);
    fixture.detectChanges();
    const view = page.sectionViews()[0];
    expect(view.mount).not.toBeNull();
    const mountGrowth = mountGrowthAt(view.mount, view.mountLevel);
    expect(STAT_KEYS.some((stat) => mountGrowth[stat] > 0)).toBeTrue();
    const cells = host.querySelectorAll<HTMLElement>('.tgrid-growth');
    STAT_KEYS.forEach((stat, index) => {
      expect(cells[index].querySelector('.stat-bonus') !== null).toBe(mountGrowth[stat] > 0);
      if (mountGrowth[stat] !== 0) {
        expect(cells[index].querySelector('app-stat-tooltip')!.textContent).toContain(`Assigned ${mountGrowth[stat] > 0 ? '+' : ''}${mountGrowth[stat]}%`);
      }
    });

    state.setClass(seed().id, classId('Gladiator'));
    fixture.detectChanges();
    expect(host.querySelector('.tgrid-growth .stat-bonus')).toBeNull();
  });

  for (const [name, planner] of [
    ['Charioteer', true], ['Charioteer', false], ['Elephant Rider', true], ['Elephant Rider', false],
  ] as const) {
    it(`applies ${name} gates at levels 35 and 45 in ${planner ? 'Planner' : 'Mapper'}, including timeline breakdowns`, () => {
      const { fixture, page, host } = render(planner);
      const id = classId(name);
      state.addAvailableClass(id);
      state.setStatsLevel(33);
      page.onClassChange(page.sectionViews()[0], id);
      while (seed().rows.length < 13) {
        state.addLevel(seed().id);
      }

      fixture.detectChanges();

      const view = page.sectionViews()[0];
      const at = (level: number) => page.rowGrowth(view, level - view.firstLevel)!;
      const config = CLASS_LEVEL_CONFIGS[name];
      const base = at(34);
      for (const level of [34, 35, 36, 44, 45, 46]) {
        const bonus = toGrowth(config.bonuses[level >= 45 ? 45 : level >= 35 ? 35 : config.levels[0]]);
        expect(at(level)).withContext(`Lv ${level}`).toEqual(sumGrowth(base, bonus));
        const details = page.rowGrowthDetails(view, level - view.firstLevel);
        const unitClass = classes.find((candidate) => candidate.id === id)!;
        expect(details.hp.title).toContain(`Class +${unitClass.hp + bonus.hp}%`);
        expect(details.hp.boosted).toBeFalse();
      }
      const timeline = fixture.debugElement.query(By.directive(SeedTimelineComponent)).componentInstance as SeedTimelineComponent;
      const growthRows = timeline.items().filter((item) => item.kind === 'growth');
      expect(growthRows.length).toBe(name === 'Charioteer' ? 3 : 2);
      const items = timeline.items();
      expect(growthRows.slice(1).map((growth) => {
        const next = items[items.indexOf(growth) + 1];
        return next.kind === 'level' ? next.level : null;
      })).toEqual(name === 'Charioteer' ? [35, 45] : [45]);
      expect(host.querySelectorAll('.tgrid-band--growth').length).toBe(growthRows.length);
    });
  }

  it('shows current-level growth and matching tooltip after a gate', () => {
    const { fixture, page, host } = render();
    state.addAvailableClass(classId('Charioteer'));
    state.setStatsLevel(32);
    page.onClassChange(page.sectionViews()[0], classId('Charioteer'));
    fixture.detectChanges();
    const view = page.sectionViews()[0];
    expect(page.endLevelOf(view)).toBe(35);
    const expected = page.rowGrowth(view, view.section.rows.length - 1)!;
    expect(expected).toEqual(page.endGrowth(view)!);
    const values = host.querySelectorAll<HTMLElement>('.summary-table tbody tr:first-child td');
    STAT_KEYS.forEach((stat, index) => expect(values[index].firstChild!.textContent!.trim()).toBe(String(expected[stat])));
    const classGrowth = classes.find((candidate) => candidate.id === classId('Charioteer'))!.hp;
    const levelBonus = toGrowth(CLASS_LEVEL_CONFIGS['Charioteer'].bonuses[35]);
    expect(values[0].querySelector('app-stat-tooltip')!.textContent).toContain(`Class +${classGrowth + levelBonus.hp}%`);
    expect(host.querySelector('.tgrid-band--growth')).not.toBeNull();
  });

  it('updates current growth for the focused branch without deterministic stats', () => {
    const { fixture, page, host } = render();
    const branchId = state.addBranch(seed().id, seed().rows[0].id,
      { classId: classId('Diviner'), chance: 100, passed: true })!;
    const readGrowth = () => Array.from(host.querySelectorAll<HTMLElement>('.summary-growth td'))
      .map((cell) => cell.firstChild!.textContent!.trim());
    const expected = (id: number) => {
      const view = page.sectionViews().find((candidate) => candidate.section.id === id)!;
      const growth = page.rowGrowth(view, view.section.rows.length - 1)!;
      return STAT_KEYS.map((stat) => String(growth[stat]));
    };
    page.timelineFocusId.set(seed().id);
    fixture.detectChanges();
    expect(readGrowth()).toEqual(expected(seed().id));
    page.timelineFocusId.set(branchId);
    fixture.detectChanges();
    expect(readGrowth()).toEqual(expected(branchId));
    expect(readGrowth()).not.toEqual(expected(seed().id));
  });

  it('integrates the expanded stat breakdown below the timeline with level gains shown separately', () => {
    const { fixture, page, host } = render();
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 20));
    state.toggleStat(seed().id, seed().rows[0].id, 'str');
    expect(state.setBoosters(seed().id, [{ rowId: null, counts: { str: 1 } }])).toBeNull();
    fixture.detectChanges();
    expect(host.querySelector('.tgrid-stats--open .tgrid-stat')).toBeNull();
    expect(host.querySelector('.summary-table')).not.toBeNull();

    page.sheetExpanded.set(true);
    fixture.detectChanges();
    const cell = (row: string, stat: string) =>
      host.querySelector<HTMLElement>(`[aria-describedby="timeline-${row}-${stat}"] > span`)!.textContent!.trim();
    expect(Array.from(host.querySelectorAll('.tgrid-stats--open .tgrid-stat-label')).map((label) => label.textContent!.trim()))
      .toEqual(['Base', 'Class', 'Bonus', 'Level', 'Current']);
    expect(host.querySelectorAll('.tgrid-stats--open .tgrid-stat').length).toBe(5 * STAT_KEYS.length);
    expect(toggleButton(host, 'Add levels')).toBeUndefined();
    expect(toggleButton(host, 'Seed RNG')).toBeDefined();
    expect(toggleButton(host, 'Exam / Reclass')).toBeDefined();
    expect(host.querySelector('.tgrid-caption')!.textContent!.trim()).toBe('Stats');
    expect(host.textContent).not.toContain('Total Level-Up Stats');
    expect([cell('base', 'str'), cell('class', 'str'), cell('bonus', 'str'), cell('level', 'str'), cell('current', 'str')])
      .toEqual(['20', '0', '0', '+3', '23']);
    expect(cell('bonus', 'mag')).toBe('+3');
    expect(host.querySelector('.mobile-sticky-summary .summary-table')).toBeNull();
    expect(host.querySelector('.tgrid-band--growth')).not.toBeNull();

    state.setStartStat('str', 98);
    fixture.detectChanges();
    expect([cell('base', 'str'), cell('level', 'str'), cell('current', 'str')]).toEqual(['98', '+1', '99']);
    page.sheetExpanded.set(false);
    fixture.detectChanges();
    expect(host.querySelector('.tgrid-stats--open .tgrid-stat')).toBeNull();
    expect(host.querySelector('.summary-table')).not.toBeNull();
  });

  it('opens mobile stat tooltips below their field without clipping or horizontal overflow', () => {
    const mobileQuery = window.matchMedia('(min-width: 0px)');
    spyOn(window, 'matchMedia').and.returnValue(mobileQuery);
    const { fixture, page, host } = render();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:900px;border:0;visibility:hidden';
    document.body.appendChild(frame);
    const doc = frame.contentDocument!;
    const styles = doc.createElement('style');
    styles.textContent = Array.from(document.styleSheets, (sheet) =>
      Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n')).join('\n');
    doc.head.appendChild(styles);
    doc.body.appendChild(host);
    fixture.detectChanges();
    const uninstall = installTooltipDismissal(doc);
    try {
      for (const width of [320, 390]) {
        frame.style.width = `${width}px`;
        for (const selector of ['.summary-hp', '.summary-mov', '.summary-bld', '.summary-growth .summary-stat:last-child', '.tgrid-growth.stat-with-popover--right']) {
          const trigger = host.querySelector<HTMLElement>(selector)!;
          const tooltip = trigger.querySelector<HTMLElement>('app-stat-tooltip')!;
          trigger.focus();
          const box = trigger.getBoundingClientRect();
          const popup = tooltip.getBoundingClientRect();
          expect(tooltip.matches(':popover-open')).withContext(selector).toBeTrue();
          expect(doc.defaultView!.getComputedStyle(tooltip).position).withContext(selector).toBe('fixed');
          expect(trigger.classList.contains('tooltip-active')).withContext(selector).toBeTrue();
          expect(doc.defaultView!.getComputedStyle(tooltip).borderRadius).toBe('0px');
          expect(doc.defaultView!.getComputedStyle(tooltip).backgroundImage).toContain('gradient');
          expect(doc.defaultView!.getComputedStyle(tooltip, '::before').content).not.toBe('none');
          const highlight = tooltip.getAnimations({ subtree: true }).find(
            (animation) => animation instanceof CSSAnimation && animation.animationName === 'tooltip-highlight',
          )!;
          highlight.pause();
          highlight.currentTime = 0;
          const baseColor = doc.defaultView!.getComputedStyle(tooltip, '::after').borderTopColor;
          highlight.currentTime = 400;
          const halfwayColor = doc.defaultView!.getComputedStyle(tooltip, '::after').borderTopColor;
          expect(halfwayColor).withContext(selector).not.toBe(baseColor);
          highlight.currentTime = 800;
          expect(doc.defaultView!.getComputedStyle(tooltip, '::after').borderTopColor).withContext(selector).not.toBe(halfwayColor);
          highlight.currentTime = 1200;
          expect(doc.defaultView!.getComputedStyle(tooltip, '::after').borderTopColor).withContext(selector).toBe(halfwayColor);
          highlight.currentTime = 1600;
          expect(doc.defaultView!.getComputedStyle(tooltip, '::after').borderTopColor).withContext(selector).toBe(baseColor);
          expect(popup.top).withContext(selector).toBeCloseTo(box.bottom + 6, 0);
          expect(popup.left).withContext(selector).toBeGreaterThanOrEqual(0);
          expect(popup.right).withContext(selector).toBeLessThanOrEqual(width);
          if (selector === '.summary-hp') expect(popup.left).toBeCloseTo(box.left, 0);
          expect(doc.documentElement.scrollWidth).withContext(selector).toBeLessThanOrEqual(width);
          trigger.blur();
          expect(tooltip.matches(':popover-open')).withContext(selector).toBeFalse();
        }
      }

      page.summaryTab.set('blaze');
      fixture.detectChanges();
      for (const width of [320, 390]) {
        frame.style.width = `${width}px`;
        const cards = host.querySelectorAll<HTMLElement>('[data-panel="blaze"] app-ability-card');
        for (const card of Array.from(cards)) {
          const name = card.querySelector('.ability-heading-name')!.getBoundingClientRect();
          const arrow = card.querySelector('.ability-card-chevron')!.getBoundingClientRect();
          expect(name.width).toBeGreaterThan(0);
          expect(arrow.left).toBeGreaterThanOrEqual(name.right);
          expect(arrow.right).toBeLessThanOrEqual(card.getBoundingClientRect().right);
          const text = card.querySelector<HTMLElement>('.ability-heading-name > span')!;
          expect(doc.defaultView!.getComputedStyle(text).textOverflow).toBe('ellipsis');
          expect(doc.defaultView!.getComputedStyle(text).whiteSpace).toBe('nowrap');
          if (card.querySelector('.ability-heading-name')!.textContent!.includes('Underworld')) {
            expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
          }
        }
      }

      frame.style.width = '320px';
      page.summaryTab.set('abilities');
      fixture.detectChanges();
      const details = host.querySelector<HTMLDetailsElement>('[data-panel="abilities"] details.sheet-detail')!;
      const summary = details.querySelector<HTMLElement>('summary')!;
      const content = details.querySelector<HTMLElement>('.sheet-popover')!;
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
      expect(content.matches(':popover-open')).toBeTrue();
      expect(summary.classList.contains('tooltip-active')).toBeTrue();
      expect(content.getBoundingClientRect().top).toBeCloseTo(summary.getBoundingClientRect().bottom + 6, 0);
      expect(content.getBoundingClientRect().right).toBeLessThanOrEqual(320);
      summary.focus();
      content.tabIndex = 0;
      content.focus();
      expect(content.matches(':popover-open')).toBeTrue();
      content.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
      expect(details.open).toBeTrue();
      expect(content.matches(':popover-open')).toBeTrue();
      doc.dispatchEvent(new Event('scroll'));
      expect(details.open).toBeFalse();
      expect(content.matches(':popover-open')).toBeFalse();
      expect(summary.classList.contains('tooltip-active')).toBeFalse();
    } finally {
      uninstall();
      frame.remove();
    }
  });

  it('keeps timeline and summary tooltips within narrow mobile viewports without table overflow', () => {
    const { fixture, page, host } = render();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;height:900px;border:0;visibility:hidden;pointer-events:none';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      document.head.querySelectorAll('style').forEach((style) => doc.head.appendChild(style.cloneNode(true)));
      for (const [beta, expanded] of [[true, true], [true, false], [false, false]]) {
        page.betaView.set(beta);
        page.sheetExpanded.set(expanded);
        fixture.detectChanges();
        doc.body.replaceChildren(host.cloneNode(true));
        for (const width of [320, 390]) {
          frame.style.width = `${width}px`;
          const tooltips = Array.from(doc.querySelectorAll<HTMLElement>('.tgrid app-stat-tooltip, .summary-stat app-stat-tooltip, .summary-bloodmark app-stat-tooltip, .summary-table-combat app-stat-tooltip'));
          expect(tooltips.length).toBeGreaterThan(0);
          for (const tooltip of tooltips) {
            const rect = tooltip.getBoundingClientRect();
            expect(rect.width).toBeGreaterThan(0);
            expect(rect.left).toBeGreaterThanOrEqual(-1);
            expect(rect.right).toBeLessThanOrEqual(width + 1);
          }
          const summary = doc.querySelector<HTMLElement>('.summary-table-wrap');
          if (summary) {
            expect(summary.scrollWidth).toBeLessThanOrEqual(summary.clientWidth + 1);
          }
        }
      }
    } finally {
      frame.remove();
    }
  });

  it('keeps exam floor increases in Base rather than counting them as level gains', () => {
    const { fixture, page, host } = render();
    state.setStartStat('str', 0);
    state.toggleStat(seed().id, seed().rows[0].id, 'str');
    state.addBranch(seed().id, seed().rows[0].id, { classId: classId('Gladiator'), chance: 100, passed: true });
    page.sheetExpanded.set(true);
    fixture.detectChanges();
    const cell = (row: string) =>
      host.querySelector<HTMLElement>(`[aria-describedby="timeline-${row}-str"] > span`)!.textContent!.trim();
    expect([cell('base'), cell('class'), cell('bonus'), cell('level'), cell('current')])
      .toEqual(['7', '+1', '0', '+1', '9']);
  });

  it('shows a stat-sheet summary with seed selectors back in Seed setup and aligned stat columns', () => {
    const { fixture, page, host } = render();
    STAT_KEYS.forEach((stat, index) => state.setStartStat(stat, 20 + index));
    fixture.detectChanges();
    const view = page.sectionViews()[0];
    const noble = classes.find((unitClass) => unitClass.name === 'Noble/Commoner')!;
    const totals = page.endStatsOf(view);
    const setup = host.querySelector('[aria-label="Seed setup"]')!;
    const unit = setup.querySelector<HTMLInputElement>('input[aria-label="Unit"]')!;
    const startingClass = setup.querySelector<HTMLInputElement>('input[aria-label="Starting Class"]')!;
    expect(unit).not.toBeNull();
    expect(startingClass).not.toBeNull();
    expect(host.querySelector('.page-header input[aria-label="Preview character level"]')).not.toBeNull();

    const identity = host.querySelector<HTMLElement>('.summary-identity')!;
    expect(identity.getAttribute('aria-label')).toBe('Cai');
    expect(identity.querySelector('.summary-class-name')!.textContent!.trim()).toBe(page.summaryProfile(view).className);
    expect(identity.querySelector('.summary-class-icon')).not.toBeNull();
    expect(identity.querySelector('.summary-portrait')).not.toBeNull();
    const fact = (selector: string) => Array.from(identity.querySelector(selector)!.querySelectorAll(':scope > .summary-fact-label, :scope > b'))
      .map((part) => part.textContent!.replace(/\s+/g, ' ').trim()).join(' ');
    const strength = totals[STAT_KEYS.indexOf('str')].value!;
    expect(totals[0].value).not.toBeNull();
    expect(fact('.summary-hp')).toBe(`HP ${totals[0].value} / ${totals[0].value}`);
    expect(identity.querySelector<HTMLInputElement>('.summary-level-input')!.value).toBe(String(page.endLevelOf(view)));
    expect(fact('.summary-mov')).toBe(`Mov ${5 + noble.bonusStats.mov}`);
    expect(fact('.summary-bld')).toBe(`Bld ${Math.max(1, Math.floor(strength / 5))}`);
    expect(identity.querySelector('.summary-companion-name')!.textContent!.trim()).toBe('No Battalion');
    const tableRows = Array.from(host.querySelectorAll<HTMLTableRowElement>('.summary-table tbody tr'));
    expect(tableRows.map((row) => row.querySelector('th')!.textContent!.trim()))
      .toEqual(['Growth', 'Base', 'Class', 'Bonus', 'Current']);
    const summary = page.summaryTotals(view);
    for (let index = 0; index < STAT_KEYS.length; index++) {
      expect(Number(tableRows[1].cells[index + 1].textContent) + Number(tableRows[2].cells[index + 1].textContent)
        + Number(tableRows[3].cells[index + 1].firstChild!.textContent)).toBe(summary[index].value!);
      expect(tableRows[4].cells[index + 1].querySelector('span')!.textContent!.trim()).toBe(String(summary[index].value));
    }
    expect(host.querySelector('.summary-equipment')).toBeNull();
    expect(host.querySelector('.summary-abilities')).toBeNull();

    unit.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    Array.from(setup.querySelectorAll<HTMLButtonElement>('.option'))
      .find((button) => button.textContent!.trim() === 'Mu')!.click();
    page.confirmPending();
    fixture.detectChanges();
    expect(state.seedMap().unitId).toBe(unitId('Mu'));
    expect(identity.getAttribute('aria-label')).toBe('Mu');
    state.addAvailableClass(classId('Gladiator'));
    fixture.detectChanges();
    startingClass.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    Array.from(setup.querySelectorAll<HTMLButtonElement>('.option'))
      .find((button) => button.textContent!.trim() === 'Gladiator')!.click();
    fixture.detectChanges();
    expect(seed().classId).toBe(classId('Gladiator'));
    expect(identity.querySelector('.summary-class-name')!.textContent!.trim()).toBe('Gladiator');
  });

  it('keeps the dropdown open through option focus without changing mapper layout', () => {
    const { fixture, page: mapper, host: page } = render();
    const unit = page.querySelector<HTMLInputElement>('[aria-label="Seed setup"] input[aria-label="Unit"]')!;
    const select = unit.closest('app-searchable-select')!;
    unit.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(page.classList.contains('keyboard-adjusting')).toBeTrue();
    expect(select.querySelector('.panel')).not.toBeNull();

    const option = Array.from(select.querySelectorAll<HTMLButtonElement>('.option'))
      .find((button) => button.textContent!.trim() === 'Mu')!;
    option.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    unit.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: option }));
    option.dispatchEvent(new FocusEvent('focusin', { bubbles: true, relatedTarget: unit }));
    fixture.detectChanges();
    expect(select.querySelector('.panel')).not.toBeNull();
    expect(state.seedMap().unitId).toBe(unitId('Cai'));

    option.click();
    mapper.confirmPending();
    fixture.detectChanges();
    expect(state.seedMap().unitId).toBe(unitId('Mu'));
    expect(select.querySelector('.panel')).toBeNull();
    expect(page.classList.contains('keyboard-adjusting')).toBeFalse();

    unit.dispatchEvent(new Event('focus'));
    fixture.detectChanges();
    expect(select.querySelector('.panel')).not.toBeNull();
    expect(page.classList.contains('keyboard-adjusting')).toBeTrue();
    unit.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(select.querySelector('.panel')).toBeNull();
    expect(page.classList.contains('keyboard-adjusting')).toBeFalse();
  });

  it('shows current-level growth and passive stat bonuses at the level cap', () => {
    const { fixture, page, host } = render();
    state.setStartStat('mag', 20);
    fixture.detectChanges();
    expect(page.summaryTotals(page.sectionViews()[0])[STAT_KEYS.indexOf('mag')].nonClassBonus).toBe(3);
    state.setStatsLevel(96);
    fixture.detectChanges();
    expect(page.endLevelOf(page.sectionViews()[0])).toBe(99);
    expect(page.endGrowth(page.sectionViews()[0])).toBeNull();
    const view = page.sectionViews()[0];
    const expected = page.rowGrowth(view, view.section.rows.length - 1)!;
    const values = host.querySelectorAll<HTMLElement>('.summary-growth td');
    STAT_KEYS.forEach((stat, index) => expect(values[index].firstChild!.textContent!.trim()).toBe(String(expected[stat])));
  });

  it('updates the sticky summary when changing timelines and shows conditional ability use', () => {
    const { fixture, page, host } = render();
    state.setUnit(unitId('Mu'));
    state.setStatsLevel(32);
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 20));
    state.setAbilities(seed().id, ["Warrior's Blood"]);
    state.setEquipment(seed().id, ['Wooden Sword']);
    const branch = state.addBranch(seed().id, seed().rows[0].id, {
      classId: classId('Diviner'), chance: 100, passed: true,
    })!;
    state.setEquipment(branch, []);
    fixture.detectChanges();
    page.timelineFocusId.set(seed().id);
    page.sheetExpanded.set(true);
    fixture.detectChanges();
    expect(host.querySelector('.frame-name')!.textContent).toContain('Mu');
    const sheetHost = host.querySelector<HTMLElement>('#mapper-character-sheet')!;
    expect(sheetHost.textContent).toContain("Warrior's Blood");
    expect(sheetHost.textContent).toContain('Wooden Sword');
    const headings = Array.from(sheetHost.querySelectorAll('.sheet-heading h4')).map((heading) => heading.textContent!.trim());
    expect(headings).toEqual(jasmine.arrayContaining(['Combat Stats', 'Basic Stats', 'Equipped', 'Items',
      'Skill Lv', 'Personal Ability', 'Class Abilities', 'Equipped Abilities', 'Mounted Ability']));
    expect(sheetHost.querySelector('app-skill-grid')).not.toBeNull();
    expect(Array.from(sheetHost.querySelectorAll('.basic-stats dt')).map((label) => label.textContent!.trim()))
      .toEqual(['Str', 'Def', 'Mag', 'Res', 'Spd', 'Lck', 'Dex', 'Cha']);
    expect(sheetHost.querySelectorAll('.inventory-column .sheet-row').length).toBeGreaterThanOrEqual(7);
    expect(sheetHost.querySelector('.inventory-column .equipped-mark')).not.toBeNull();
    expect(sheetHost.querySelectorAll('.sheet-pager-dot').length).toBe(page.sheetPages().length);
    sheetHost.querySelector<HTMLButtonElement>('.sheet-pager-step[aria-label="Next page"]')!.click();
    fixture.detectChanges();
    expect(host.querySelector('.sheet-pager-label')!.textContent!.trim()).toBe('C.Arts/Magic');
    expect(Array.from(host.querySelectorAll('#mapper-character-sheet .sheet-heading h4')).map((heading) => heading.textContent!.trim()))
      .toEqual(jasmine.arrayContaining(['Combat Arts', 'Attack Magic', 'Assist Magic']));
    page.sheetPage.set('stats');
    page.timelineFocusId.set(branch);
    fixture.detectChanges();
    expect(host.querySelector('#mapper-character-sheet')!.textContent).not.toContain('Wooden Sword');
    expect(getComputedStyle(host.querySelector('.page-header')!).position).toBe('relative');
  });

  it('uses the reached level for class gates on branches and inline class changes', () => {
    const { fixture, page } = render();
    state.setStatsLevel(33);
    const id = state.addBranch(seed().id, seed().rows[0].id, {
      classId: classId('Charioteer'), chance: 100, passed: true,
    })!;
    const view = () => page.sectionViews().find((candidate) => candidate.section.id === id)!;
    while (view().section.rows.length < 12) {
      state.addLevel(id);
    }
    state.addAvailableClass(classId('Elephant Rider'));
    const classGrowth = (name: string) => {
      const unit = unitData.find((candidate) => candidate.id === unitId('Cai'))!;
      return sumGrowth(toGrowth(unit), toGrowth(classes.find((candidate) => candidate.name === name)));
    };
    fixture.detectChanges();
    expect(view().firstLevel).toBe(35);
    expect(page.rowGrowth(view(), 0)).toEqual(sumGrowth(classGrowth('Charioteer'), toGrowth(CLASS_LEVEL_CONFIGS['Charioteer'].bonuses[35])));
    expect(page.rowGrowth(view(), 1)).toEqual(sumGrowth(classGrowth('Charioteer'), toGrowth(CLASS_LEVEL_CONFIGS['Charioteer'].bonuses[35])));
    state.setReclass(id, view().section.rows[10].id, classId('Elephant Rider'));
    fixture.detectChanges();
    expect(page.levelOf(view(), 10)).toBe(45);
    expect(page.rowGrowth(view(), 10)).toEqual(sumGrowth(classGrowth('Elephant Rider'), toGrowth(CLASS_LEVEL_CONFIGS['Elephant Rider'].bonuses[45])));
    expect(page.rowGrowth(view(), 11)).toEqual(sumGrowth(classGrowth('Elephant Rider'), toGrowth(CLASS_LEVEL_CONFIGS['Elephant Rider'].bonuses[45])));
  });

  it('doubles selected Charioteer mount growth through bond changes and class gates', () => {
    const { fixture, page } = render();
    const id = classId('Charioteer');
    state.addAvailableClass(id);
    state.setStatsLevel(43);
    page.onClassChange(page.sectionViews()[0], id);
    fixture.detectChanges();
    const view = () => page.sectionViews()[0];
    const mount = page.mountsForClass(id).find((candidate) => candidate.name === 'Wild Horse')!;
    expect(mount).toBeDefined();
    const base = page.rowGrowth(view(), 0)!;
    const previous = page.rowMount(view(), 0);
    const level = mount.bondLevels.at(-1)?.level ?? null;
    page.onRowMountChange(view(), 1, mount.id);
    if (level !== null) {
      page.onRowMountLevelChange(view(), 1, String(level));
    }
    fixture.detectChanges();

    const config = CLASS_LEVEL_CONFIGS['Charioteer'];
    const mountOnly = sumGrowth(
      base,
      scaleGrowth(mountGrowthAt(previous.mount, previous.level), -2),
      scaleGrowth(mountGrowthAt(mount, level), 2),
    );
    const expected = sumGrowth(
      mountOnly,
      scaleGrowth(toGrowth(config.bonuses[35]), -1),
      toGrowth(config.bonuses[45]),
    );
    expect(page.rowGrowth(view(), 0)).toEqual(base);
    expect(page.rowGrowth(view(), 1)).toEqual(expected);
    expect(page.rowGrowth(view(), 2)).toEqual(expected);
    for (const stat of STAT_KEYS) {
      const modifier = mountGrowthAt(mount, level)[stat] * 2;
      expect(page.rowGrowthDetails(view(), 1)[stat].title).toContain(`Assigned +${modifier}%`);
    }
    const dex = page.endStatsOf(view())[STAT_KEYS.indexOf('dex')];
    expect(dex.assignedBonus).toBe(2 * mountBonusAt(mount, level).dex);
    expect(page.statTotalTitle(dex)).toContain(`Assigned +${dex.assignedBonus}; Modifier +${dex.modifierBonus}`);
  });

  it('lets the focused branch change mounts and bond levels without changing the seed', () => {
    const { fixture, page, host } = render();
    const branch = state.addBranch(seed().id, seed().rows[0].id, {
      classId: classId('Ornius Rider'), chance: 100, passed: true,
    })!;
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('.mount-button')!.click();
    fixture.detectChanges();
    const mount = page.mountsForClass(classId('Ornius Rider')).find((mount) => mount.name === 'Wild Ornius')!;
    const picker = fixture.debugElement.queryAll(By.directive(SearchableSelectComponent))
      .map((element) => element.componentInstance as SearchableSelectComponent)
      .find((select) => select.label() === 'Mount')!;
    picker.valueChange.emit(mount.id);
    fixture.detectChanges();
    const view = page.sectionViews().find((view) => view.section.id === branch)!;
    expect(page.rowMount(view, 0).mount?.id).toBe(mount.id);
    expect(seed().mountId).toBeNull();
    const bond = host.querySelector<HTMLSelectElement>('app-mount-dialog select[aria-label="Bond Level"]')!;
    expect(bond).not.toBeNull();
    bond.value = bond.options[bond.options.length - 1].value;
    bond.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(state.seedMap().sections.find((section) => section.id === branch)!.rows[0].mount?.mountLevel).toBe(Number(bond.value));
  });

  it('updates mounts and bonds from a chosen level onward, leaving earlier levels unchanged', () => {
    const { fixture, page, host } = render();
    state.addAvailableClass(classId('Ornius Rider'));
    page.onClassChange(page.sectionViews()[0], classId('Ornius Rider'));
    state.addLevel(seed().id);
    fixture.detectChanges();
    const currentView = () => page.sectionViews()[0];
    const original = page.rowMount(currentView(), 0).mount!;
    const originalGrowth = page.rowGrowth(currentView(), 0)!;
    const wild = page.mountsForClass(classId('Ornius Rider')).find((mount) => mount.name === 'Wild Ornius')!;
    const white = page.mountsForClass(classId('Ornius Rider')).find((mount) => mount.name === 'White Ornius')!;
    const buttons = () => host.querySelectorAll<HTMLButtonElement>('.mount-button');
    const icons = () => Array.from(buttons()).map((button) => button.querySelector('img')!.getAttribute('src'));
    expect(buttons().length).toBe(4);
    expect(icons()).toEqual(Array(4).fill('icons/mounts/ornius_inactive.png'));
    buttons()[1].click();
    fixture.detectChanges();
    expect(icons()[1]).toBe('icons/mounts/ornius_inactive.png');
    expect(buttons()[1].classList.contains('mount-button--selected')).toBeTrue();
    expect(getComputedStyle(buttons()[1]).borderTopColor).toBe('rgb(240, 192, 74)');
    const picker = fixture.debugElement.queryAll(By.directive(SearchableSelectComponent))
      .find((element) => element.nativeElement.closest('app-mount-dialog'))!
      .componentInstance as SearchableSelectComponent;
    picker.valueChange.emit(wild.id);
    fixture.detectChanges();
    let bond = host.querySelector<HTMLSelectElement>('app-mount-dialog select')!;
    bond.value = '5';
    bond.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(page.rowMount(currentView(), 0).mount?.id).toBe(original.id);
    expect(page.rowGrowth(currentView(), 0)).toEqual(originalGrowth);
    expect(page.rowMount(currentView(), 1)).toEqual({ mount: wild, level: 5 });
    expect(page.rowMount(currentView(), 3)).toEqual({ mount: wild, level: 5 });
    expect(page.rowGrowth(currentView(), 1)!.spd - originalGrowth.spd).toBe(10);
    expect(page.rowGrowth(currentView(), 1)!.dex - originalGrowth.dex).toBe(15);
    expect(host.querySelectorAll('.tgrid-growth').length).toBe(2 * STAT_KEYS.length);
    expect(icons()).toEqual([
      'icons/mounts/ornius_inactive.png',
      'icons/mounts/ornius_active.png',
      'icons/mounts/ornius_active.png',
      'icons/mounts/ornius_active.png',
    ]);

    buttons()[2].click();
    fixture.detectChanges();
    expect(icons()[1]).toBe('icons/mounts/ornius_active.png');
    expect(buttons()[1].classList.contains('mount-button--selected')).toBeFalse();
    expect(icons()[2]).toBe('icons/mounts/ornius_active.png');
    bond = host.querySelector<HTMLSelectElement>('app-mount-dialog select')!;
    expect(bond.value).toBe('5');
    page.onRowMountChange(currentView(), 2, white.id);
    page.onRowMountLevelChange(currentView(), 2, '2');
    fixture.detectChanges();
    expect(page.rowMount(currentView(), 1)).toEqual({ mount: wild, level: 5 });
    expect(page.rowMount(currentView(), 2)).toEqual({ mount: white, level: 2 });
    expect(page.rowMount(currentView(), 3)).toEqual({ mount: white, level: 2 });
    expect(page.rowGrowth(currentView(), 2)!.res - originalGrowth.res).toBe(5);
    const reset = Array.from(host.querySelectorAll<HTMLButtonElement>('app-mount-dialog button'))
      .find((button) => button.textContent!.includes('Use previous mount'))!;
    reset.click();
    fixture.detectChanges();
    expect(seed().rows[2].mount).toBeUndefined();
    expect(page.rowMount(currentView(), 3)).toEqual({ mount: wild, level: 5 });
    buttons()[2].click();
    fixture.detectChanges();
    expect(icons()[2]).toBe('icons/mounts/ornius_active.png');
    page.onRowMountChange(currentView(), 2, original.id);
    fixture.detectChanges();
    expect(icons()[1]).toBe('icons/mounts/ornius_active.png');
    expect(icons()[2]).toBe('icons/mounts/ornius_inactive.png');
    expect(icons()[3]).toBe('icons/mounts/ornius_inactive.png');
  });

  it('updates both mapper cards and timeline icons for each mount type and equipped state', () => {
    const { fixture, page, host } = render();
    const cases = [
      ['Light Cavalry', 'horse'],
      ['Ornius Rider', 'ornius'],
      ['Wing Soldier', 'pegasus'],
      ['Dragoon', 'bau'],
      ['Elephant Rider', 'elephant'],
    ];
    for (const [className, type] of cases) {
      state.addAvailableClass(classId(className));
      page.onClassChange(page.sectionViews()[0], classId(className));
      fixture.detectChanges();
      const current = () => page.sectionViews()[0];
      const generic = page.mountsForClass(classId(className)).find((mount) => mount.name === mount.type)!;
      const equipped = page.mountsForClass(classId(className)).find((mount) => mount.name !== mount.type)!;
      page.onRowMountChange(current(), 0, generic.id);
      fixture.detectChanges();
      expect(host.querySelector<HTMLImageElement>('.summary-companion-icon')?.getAttribute('src'))
        .toBe(`icons/mounts/${type}_inactive.png`);
      expect(host.querySelector<HTMLImageElement>('.mount-button img')?.getAttribute('src'))
        .toBe(`icons/mounts/${type}_inactive.png`);
      page.sheetExpanded.set(true);
      fixture.detectChanges();
      const expandedIcon = () => host.querySelector<HTMLImageElement>('.mapper-character-sheet .companion-button img');
      expect(expandedIcon()?.getAttribute('src')).toBe(`icons/mounts/${type}_inactive.png`);
      page.onRowMountChange(current(), 0, equipped.id);
      fixture.detectChanges();
      expect(expandedIcon()?.getAttribute('src')).toBe(`icons/mounts/${type}_active.png`);
      expect(host.querySelector<HTMLImageElement>('.mount-button img')?.getAttribute('src'))
        .toBe(`icons/mounts/${type}_active.png`);
      page.sheetExpanded.set(false);
      fixture.detectChanges();
      expect(host.querySelector<HTMLImageElement>('.summary-companion-icon')?.getAttribute('src'))
        .toBe(`icons/mounts/${type}_active.png`);
    }
  });

  it('opens the focused timeline companion editor from the collapsed card', () => {
    const { fixture, page, host } = render();
    const companion = () => host.querySelector<HTMLButtonElement>('.summary-identity .companion-button')!;
    companion().click();
    fixture.detectChanges();
    expect(host.querySelector('app-battalion-dialog')).not.toBeNull();
    page.battalionSectionId.set(null);
    state.addAvailableClass(classId('Ornius Rider'));
    page.onClassChange(page.sectionViews()[0], classId('Ornius Rider'));
    fixture.detectChanges();
    expect(companion().getAttribute('aria-label')).toBe('Mount: None');
    companion().click();
    fixture.detectChanges();
    expect(page.sheetExpanded()).toBeFalse();
    expect(host.querySelector('app-mount-dialog')).not.toBeNull();
    const mount = page.mountsForClass(classId('Ornius Rider')).find((candidate) => candidate.name === 'Wild Ornius')!;
    const picker = fixture.debugElement.queryAll(By.directive(SearchableSelectComponent))
      .find((element) => element.nativeElement.closest('app-mount-dialog'))!
      .componentInstance as SearchableSelectComponent;
    picker.valueChange.emit(mount.id);
    fixture.detectChanges();
    expect(companion().getAttribute('aria-label')).toContain('Wild Ornius');
    expect(companion().querySelector('img')?.getAttribute('src')).toBe('icons/mounts/ornius_active.png');
  });

  it('aligns the expanded card HP value and companion with the other facts without wrapping or overlapping', () => {
    const { fixture, page, host } = render();
    state.setStartStat('hp', 60);
    state.addAvailableClass(classId('Ornius Rider'));
    page.onClassChange(page.sectionViews()[0], classId('Ornius Rider'));
    page.sheetExpanded.set(true);
    fixture.detectChanges();
    const card = host.querySelector<HTMLElement>('.mapper-character-sheet .identity-block')!;
    const hpValue = card.querySelector<HTMLElement>('.fact-hp b')!;
    const movValue = card.querySelector<HTMLElement>('[aria-describedby="identity-tooltip-mov"] b')!;
    const buildValue = card.querySelector<HTMLElement>('[aria-describedby="identity-tooltip-bld"] b')!;
    hpValue.textContent = '105/ 105';
    buildValue.textContent = '11';
    [hpValue, movValue, buildValue].forEach((value) => value.classList.add('stat-bonus'));
    const arrowRight = (element: HTMLElement) => {
      const arrow = getComputedStyle(element, '::after');
      return element.getBoundingClientRect().left + parseFloat(arrow.left) + parseFloat(arrow.width);
    };
    for (const width of [229, 260, 320, 400]) {
      card.style.width = `${width}px`;
      const hp = card.querySelector<HTMLElement>('.fact-hp')!;
      const value = hp.querySelector('b')!.getBoundingClientRect();
      const level = card.querySelector('.fact-level-value b')!.getBoundingClientRect();
      const companion = card.querySelector('.companion-button')!.getBoundingClientRect();
      const build = card.querySelectorAll('.fact-pair')[2].querySelector('.fact:last-child')!.getBoundingClientRect();
      const buildLabel = card.querySelector('[aria-describedby="identity-tooltip-bld"] > span')!.getBoundingClientRect();
      const portrait = card.querySelector('.sheet-portrait')!.getBoundingClientRect();
      expect(Math.abs(value.right - level.right)).toBeLessThan(1);
      expect(Math.abs(companion.left - build.left)).toBeLessThan(1);
      expect(companion.left - arrowRight(hpValue)).withContext(`${width}px HP`).toBeGreaterThan(4);
      expect(buildLabel.left - arrowRight(movValue)).withContext(`${width}px Mov`).toBeGreaterThan(4);
      expect(portrait.left - arrowRight(buildValue)).withContext(`${width}px Bld`).toBeGreaterThan(4);
      expect(buildValue.getBoundingClientRect().left - buildLabel.right).withContext(`${width}px Bld label`).toBeGreaterThan(4);
      expect(companion.right).toBeLessThanOrEqual(portrait.left + 1);
      expect(portrait.right).toBeLessThanOrEqual(card.getBoundingClientRect().right + 1);
      expect(getComputedStyle(hp).whiteSpace).toBe('nowrap');
    }
  });

  it('lays out the collapsed card like the in-game status screen on PC and mobile', () => {
    const { fixture, page, host } = render();
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 30));
    state.setBattalion(seed().id, page.battalions()[0].id);
    fixture.detectChanges();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;height:900px;border:0;visibility:hidden;pointer-events:none';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      document.head.querySelectorAll('style').forEach((style) => doc.head.appendChild(style.cloneNode(true)));
      doc.body.replaceChildren(host.cloneNode(true));
      for (const width of [1280, 390, 320]) {
        frame.style.width = `${width}px`;
        const card = doc.querySelector<HTMLElement>('.summary-identity')!;
        const rect = (selector: string) => card.querySelector(selector)!.getBoundingClientRect();
        const [name, classRow, hp, band, level, mov, bld, portrait, companion] = ['.summary-name-row', '.summary-class-row',
          '.summary-hp', '.summary-companion-name', '.summary-level', '.summary-mov', '.summary-bld', '.summary-portrait-frame',
          '.companion-button'].map(rect);
        const context = `${width}px`;
        // Name and Bloodmarks, then class and companion, above the stat block.
        expect(card.querySelector('.summary-name-row .summary-bloodmark')).not.toBeNull();
        expect(classRow.top).withContext(context).toBeGreaterThanOrEqual(name.bottom - 1);
        expect(hp.top).withContext(context).toBeGreaterThanOrEqual(classRow.bottom - 1);
        expect(Math.abs(companion.right - level.right)).withContext(context).toBeLessThan(1);
        // Large HP spans the Lv and Mov rows; the battalion sits beneath it beside Bld.
        expect(hp.right).withContext(context).toBeLessThanOrEqual(level.left);
        expect(Math.abs(hp.top - level.top)).withContext(context).toBeLessThan(1);
        expect(Math.abs(hp.bottom - mov.bottom)).withContext(context).toBeLessThan(1);
        expect(level.bottom).withContext(context).toBeLessThanOrEqual(mov.top + 1);
        expect(mov.bottom).withContext(context).toBeLessThanOrEqual(bld.top + 1);
        expect(Math.abs(band.left - hp.left)).withContext(context).toBeLessThan(1);
        expect(Math.abs(band.bottom - bld.bottom)).withContext(context).toBeLessThan(1);
        expect(card.querySelector('.summary-companion-name')!.textContent!.trim()).toBe(page.battalions()[0].name);
        // The portrait fills the right of the card, and Phys/Hit/Prt/Rsl run beneath the whole card.
        expect(portrait.left).withContext(context).toBeGreaterThanOrEqual(level.right);
        expect(Math.abs(portrait.top - name.top)).withContext(context).toBeLessThan(1);
        expect(Math.abs(portrait.bottom - bld.bottom)).withContext(context).toBeLessThan(1);
        expect(portrait.right).withContext(context).toBeLessThanOrEqual(card.getBoundingClientRect().right + 1);
        const combat = doc.querySelector('.summary-identity-combat')!.getBoundingClientRect();
        expect(combat.top).withContext(context).toBeGreaterThanOrEqual(card.getBoundingClientRect().bottom - 1);
        const cardRight = card.getBoundingClientRect().right;
        for (const part of ['.summary-unit-name', '.summary-bloodmarks', '.companion-button', '.summary-hp-value', '.summary-bld b']) {
          expect(card.querySelector(part)!.getBoundingClientRect().right).withContext(`${context} ${part}`).toBeLessThanOrEqual(cardRight + 1);
        }
        expect(card.querySelector('.summary-hp-value')!.getBoundingClientRect().right).withContext(context).toBeLessThanOrEqual(level.left);
        // PC puts the tabs beside the card; mobile stacks them below it.
        const statCells = Array.from(doc.querySelectorAll<HTMLElement>('.summary-table-combat > div'));
        const panelRight = doc.querySelector('.summary-table-panel')!.getBoundingClientRect().right;
        expect(statCells.length).toBe(6);
        for (const cell of statCells) {
          const box = cell.getBoundingClientRect();
          expect(Math.abs(box.top - statCells[0].getBoundingClientRect().top)).withContext(`${context} one stat row`).toBeLessThan(1);
          expect(cell.querySelector('dd')!.getBoundingClientRect().right).withContext(context).toBeLessThanOrEqual(box.right + 1);
          expect(box.right).withContext(context).toBeLessThanOrEqual(panelRight + 1);
        }
        const tabs = doc.querySelector('.summary-table-reveal')!.getBoundingClientRect();
        const column = doc.querySelector('.summary-identity-column')!.getBoundingClientRect();
        if (width > 900) {
          expect(tabs.left).withContext(context).toBeGreaterThanOrEqual(column.right);
          expect(Math.abs(tabs.top - column.top)).withContext(context).toBeLessThan(1);
        } else {
          expect(tabs.top).withContext(context).toBeGreaterThanOrEqual(column.bottom);
        }
      }
    } finally {
      frame.remove();
    }
    // Each tab is titled in its panel, so the pager shows only the cycler and dots, and Change is the action pill.
    const label = host.querySelector<HTMLElement>('.summary-pager .sheet-pager-label')!;
    expect(label.classList.contains('visually-hidden')).toBeTrue();
    const arts = host.querySelector<HTMLElement>('[data-panel="combatArts"] .summary-tab-head')!;
    expect(arts.querySelector('h4')!.textContent!.trim()).toBe('Combat Arts');
    expect(arts.querySelector('.heading-action')!.textContent!.trim()).toBe('Change');
    expect(arts.querySelector('.column-label')).toBeNull();
  });

  it('keeps combat labels, three-digit values and bonus arrows aligned within their four cells', () => {
    const { fixture, host } = render();
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 30));
    fixture.detectChanges();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;height:900px;border:0;visibility:hidden;pointer-events:none';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      const styles = doc.createElement('style');
      styles.textContent = Array.from(document.styleSheets, (sheet) =>
        Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n')).join('\n');
      doc.head.appendChild(styles);
      doc.body.replaceChildren(host.cloneNode(true));
      const row = doc.querySelector<HTMLElement>('.summary-identity-combat')!;
      const cells = Array.from(row.querySelectorAll<HTMLElement>(':scope > div'));
      expect(cells.length).toBe(4);
      cells[0].querySelector('dt')!.textContent = 'Phys';
      for (const cell of cells) {
        const value = cell.querySelector('dd')!;
        value.textContent = '123';
        value.classList.add('stat-bonus');
      }
      const view = frame.contentWindow!;
      for (const width of [320, 390, 901, 1024, 1280]) {
        frame.style.width = `${width}px`;
        const card = doc.querySelector('.summary-identity')!.getBoundingClientRect();
        const bounds = row.getBoundingClientRect();
        expect(Math.abs(bounds.left - card.left)).withContext(`${width}px left edge`).toBeLessThan(1);
        expect(Math.abs(bounds.right - card.right)).withContext(`${width}px right edge`).toBeLessThan(1);
        const first = cells[0].getBoundingClientRect();
        for (const cell of cells) {
          const box = cell.getBoundingClientRect();
          const label = cell.querySelector('dt')!.getBoundingClientRect();
          const value = cell.querySelector('dd')!;
          const number = value.getBoundingClientRect();
          const arrow = view.getComputedStyle(value, '::after');
          const arrowRight = number.left + parseFloat(arrow.left) + parseFloat(arrow.width);
          const context = `${width}px ${cell.querySelector('dt')!.textContent}`;
          expect(Math.abs(box.width - first.width)).withContext(context).toBeLessThan(1);
          expect(Math.abs(box.top - first.top)).withContext(context).toBeLessThan(1);
          if (width <= 720) {
            expect(number.top).withContext(context).toBeGreaterThanOrEqual(label.bottom - 1);
            expect(label.left).withContext(context).toBeGreaterThanOrEqual(box.left - 1);
            expect(label.right).withContext(context).toBeLessThanOrEqual(box.right + 1);
          } else {
            expect(label.right).withContext(context).toBeLessThanOrEqual(number.left + 1);
            expect(number.top).withContext(context).toBeLessThan(label.bottom);
          }
          expect(arrowRight).withContext(context).toBeLessThanOrEqual(box.right + 1);
        }
      }
      const statsRow = doc.querySelector<HTMLElement>('.summary-table-combat')!;
      const statsCells = Array.from(statsRow.querySelectorAll<HTMLElement>(':scope > div'));
      expect(statsCells.length).toBe(6);
      for (const cell of statsCells) {
        const value = cell.querySelector('dd')!;
        value.textContent = '123';
        value.classList.add('stat-bonus');
      }
      for (const width of [320, 390, 901, 1024, 1280, 1440]) {
        frame.style.width = `${width}px`;
        if (width > 900) {
          expect(view.getComputedStyle(statsRow).columnGap).toBe(view.getComputedStyle(row).columnGap);
        }
        const first = statsCells[0].getBoundingClientRect();
        for (const cell of statsCells) {
          const box = cell.getBoundingClientRect();
          const label = cell.querySelector('dt')!.getBoundingClientRect();
          const value = cell.querySelector('dd')!;
          const number = value.getBoundingClientRect();
          const arrow = view.getComputedStyle(value, '::after');
          const arrowRight = number.left + parseFloat(arrow.left) + parseFloat(arrow.width);
          const context = `${width}px Stats ${cell.querySelector('dt')!.textContent}`;
          expect(Math.abs(box.width - first.width)).withContext(context).toBeLessThan(1);
          expect(Math.abs(box.top - first.top)).withContext(context).toBeLessThan(1);
          expect(label.right).withContext(context).toBeLessThanOrEqual(box.right + 1);
          expect(arrowRight).withContext(context).toBeLessThanOrEqual(box.right + 1);
          if (width > 720) {
            expect(label.right).withContext(context).toBeLessThanOrEqual(number.left + 1);
          }
        }
      }
    } finally {
      frame.remove();
    }
  });

  it('uses per-level mounts in ending stat bonuses and projected history, and excludes them for foot classes', () => {
    const { fixture, page, host } = render();
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 20));
    state.addAvailableClass(classId('Ornius Rider'));
    page.onClassChange(page.sectionViews()[0], classId('Ornius Rider'));
    state.addLevel(seed().id);
    fixture.detectChanges();
    const currentView = () => page.sectionViews()[0];
    const wild = page.mountsForClass(classId('Ornius Rider')).find((mount) => mount.name === 'Wild Ornius')!;
    const before = page.endStatsOf(currentView());
    page.onRowMountChange(currentView(), 1, wild.id);
    page.onRowMountLevelChange(currentView(), 1, '5');
    fixture.detectChanges();
    const after = page.endStatsOf(currentView());
    expect(after[STAT_KEYS.indexOf('spd')].value! - before[STAT_KEYS.indexOf('spd')].value!).toBe(2);
    expect(after[STAT_KEYS.indexOf('dex')].value! - before[STAT_KEYS.indexOf('dex')].value!).toBe(3);
    page.openProjection(currentView());
    const steps = page.projection()!.history.steps;
    expect(steps[0].mount?.name).toBe('Ornius');
    expect(steps[1].mount?.id).toBe(wild.id);
    expect(steps[1].bondLevel).toBe(5);
    page.projection.set(null);

    page.onMountChange(currentView(), wild.id);
    state.addAvailableClass(classId('Gladiator'));
    state.addReclassLevel(seed().id, classId('Gladiator'));
    fixture.detectChanges();
    const footRowIndex = seed().rows.length - 1;
    expect(page.rowMount(currentView(), footRowIndex).mount).toBeNull();
    expect(host.querySelectorAll('.mount-button').length).toBe(4);
    expect(page.rowGrowthDetails(currentView(), footRowIndex).spd.boosted).toBeFalse();
    expect(page.endStatsOf(currentView()).every((total) => total.mountBonus === 0)).toBeTrue();
  });

  it('preserves level mount changes through saves and inherits the mount at a branch point', () => {
    const { fixture, page, host } = render();
    state.addAvailableClass(classId('Ornius Rider'));
    page.onClassChange(page.sectionViews()[0], classId('Ornius Rider'));
    state.addLevel(seed().id);
    state.addLevel(seed().id);
    fixture.detectChanges();
    const wild = page.mountsForClass(classId('Ornius Rider')).find((mount) => mount.name === 'Wild Ornius')!;
    page.onRowMountChange(page.sectionViews()[0], 1, wild.id);
    page.onRowMountLevelChange(page.sectionViews()[0], 1, '4');
    const branchId = state.addBranch(seed().id, seed().rows[1].id, {
      classId: classId('Diviner'), chance: 20, passed: false,
    })!;
    fixture.detectChanges();
    let branch = page.sectionViews().find((view) => view.section.id === branchId)!;
    expect(page.rowMount(branch, 0)).toEqual({ mount: wild, level: 4 });
    const ancestorButtons = host.querySelectorAll<HTMLButtonElement>('.mount-button');
    expect(ancestorButtons[0].disabled).toBeTrue();
    expect(ancestorButtons[1].disabled).toBeTrue();
    expect(ancestorButtons[2].disabled).toBeFalse();
    page.onRowMountLevelChange(branch, 0, '5');
    expect(page.rowMount(page.sectionViews()[0], 2).level).toBe(4);

    const serializer = TestBed.inject(SeedSerializerService);
    const dto = serializer.toDto(state.snapshot());
    expect(dto.sections[0].mountChanges).toEqual([{ row: 1, mount: 'Wild Ornius', mountLevel: 4 }]);
    expect(serializer.missingNames(dto)).toEqual([]);
    const loaded = migrateSave(JSON.parse(JSON.stringify({ version: 2, seed: dto })));
    state.restore(serializer.fromDto(loaded.seed), null);
    fixture.detectChanges();
    expect(page.rowMount(page.sectionViews()[0], 0).mount?.name).toBe('Ornius');
    expect(page.rowMount(page.sectionViews()[0], 2)).toEqual({ mount: wild, level: 4 });
    branch = page.sectionViews()[1];
    expect(page.rowMount(branch, 0)).toEqual({ mount: wild, level: 5 });
    dto.sections[0].mountChanges![0].mount = 'Missing mount';
    expect(serializer.missingNames(dto)).toContain('Missing mount');
  });

  it('rejects invalid level mount changes when importing saves and accepts older saves', () => {
    const { page } = render();
    const serializer = TestBed.inject(SeedSerializerService);
    const dto = serializer.toDto(state.snapshot());
    expect(migrateSave({ version: 2, seed: dto }).seed.sections[0].mountChanges).toBeUndefined();
    for (const change of [
      { row: -1, mount: 'Wild Ornius', mountLevel: 1 },
      { row: 99, mount: 'Wild Ornius', mountLevel: 1 },
      { row: 0, mount: 'Wild Ornius', mountLevel: 0 },
      { row: 0, mount: 42, mountLevel: 1 },
    ]) {
      const invalid = { ...dto, sections: [{ ...dto.sections[0], mountChanges: [change] }] };
      expect(() => migrateSave({ version: 2, seed: invalid })).toThrowError();
    }
    dto.sections[0].mountChanges = [
      { row: 0, mount: 'Wild Ornius', mountLevel: 1 },
      { row: 0, mount: 'Wild Ornius', mountLevel: 2 },
    ];
    expect(() => migrateSave({ version: 2, seed: dto })).toThrowError();
  });

  it('keeps mount overrides when restoring and folding a single end-of-timeline exam', () => {
    const { fixture, page } = render();
    state.addAvailableClass(classId('Ornius Rider'));
    page.onClassChange(page.sectionViews()[0], classId('Ornius Rider'));
    fixture.detectChanges();
    const wild = page.mountsForClass(classId('Ornius Rider')).find((mount) => mount.name === 'Wild Ornius')!;
    page.onRowMountChange(page.sectionViews()[0], 2, wild.id);
    page.onRowMountLevelChange(page.sectionViews()[0], 2, '4');
    const branchId = state.addExam(seed().id, seed().rows[2].id, {
      classId: classId('Diviner'), chance: 20, passed: false,
    })!;
    fixture.detectChanges();
    const branch = page.sectionViews().find((view) => view.section.id === branchId)!;
    page.onRowMountLevelChange(branch, 0, '5');
    state.restore(state.snapshot(), null);
    fixture.detectChanges();
    expect(page.sectionViews().length).toBe(1);
    expect(seed().rows[3].exam?.passed).toBeFalse();
    expect(page.rowMount(page.sectionViews()[0], 2)).toEqual({ mount: wild, level: 4 });
    expect(page.rowMount(page.sectionViews()[0], 3)).toEqual({ mount: wild, level: 5 });
  });

  it('keeps the expanded sheet the same height across tabs and disables hidden controls', () => {
    const { fixture, page, host } = render();
    host.querySelector<HTMLButtonElement>('.summary-expand')!.click();
    fixture.detectChanges();
    const sheet = host.querySelector<HTMLElement>('#mapper-character-sheet')!;
    const artsPanel = sheet.querySelectorAll<HTMLElement>('.identity-column .sheet-tab-panel')[1];
    artsPanel.style.minHeight = '1500px';
    const height = sheet.getBoundingClientRect().height;
    expect(height).toBeGreaterThan(1500);
    for (const tab of ['arts', 'classes', 'unique', 'stats'] as const) {
      page.sheetPage.set(tab);
      fixture.detectChanges();
      expect(sheet.getBoundingClientRect().height).withContext(tab).toBeCloseTo(height, 0);
      const hidden = Array.from(sheet.querySelectorAll<HTMLElement>('.sheet-tab-panel--hidden'));
      expect(hidden.length).toBeGreaterThan(0);
      expect(hidden.every((panel) => panel.inert && panel.getAttribute('aria-hidden') === 'true')).toBeTrue();
      expect(Array.from(sheet.querySelectorAll<HTMLElement>('.sheet-tab-panel:not(.sheet-tab-panel--hidden)'))
        .every((panel) => !panel.inert && !panel.hasAttribute('aria-hidden'))).toBeTrue();
    }
  });

  it('displays expanded growth rates in the battle simulator stat order', () => {
    const { fixture, page, host } = render();
    host.querySelector<HTMLButtonElement>('.summary-expand')!.click();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('.mapper-character-sheet .growth-toggle')!.click();
    fixture.detectChanges();

    const growth = page.endGrowth(page.focusedTimeline()!)!;
    const keys: StatKey[] = ['hp', 'str', 'def', 'mag', 'res', 'spd', 'lck', 'dex', 'cha'];
    const rows = Array.from(host.querySelectorAll<HTMLElement>('.mapper-character-sheet .growth-stats > div'));
    expect(rows.map((row) => row.querySelector('dt')!.textContent!.trim()))
      .toEqual(['HP', 'Str', 'Def', 'Mag', 'Res', 'Spd', 'Lck', 'Dex', 'Cha']);
    expect(rows.map((row) => row.querySelector('dd')!.textContent!.trim()))
      .toEqual(keys.map((key) => String(growth[key])));
    expect(rows[0].classList.contains('growth-hp')).toBeTrue();
  });

  it('shows individual stat popovers with live, nonzero bonus breakdowns', () => {
    const { fixture, page, host } = render();
    document.body.appendChild(host);
    state.setUnit(unitId('Mu'));
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 20));
    page.sheetExpanded.set(true);
    page.sheetGrowth.set(true);
    fixture.detectChanges();

    const hp = host.querySelector<HTMLElement>('.growth-stats .growth-hp')!;
    const tooltip = host.querySelector<HTMLElement>('#growth-tooltip-hp')!;
    expect(hp.getAttribute('aria-describedby')).toBe(tooltip.id);
    expect(tooltip.querySelector('.sheet-description')!.textContent!.trim()).not.toBe('');
    expect(tooltip.querySelector('.sheet-description--stats')!.textContent)
      .toMatch(/^Base Value \d+% Modifier \+20%$/);
    const modifier = tooltip.querySelector<HTMLElement>('.stat-popover-bonus')!;
    expect(getComputedStyle(tooltip.querySelector<HTMLElement>('.sheet-description')!).color).toBe('rgb(255, 255, 255)');
    expect(getComputedStyle(modifier.parentElement!).color).toBe('rgb(255, 255, 255)');
    expect(getComputedStyle(modifier).color).toBe('rgb(240, 192, 74)');
    expect(getComputedStyle(tooltip).visibility).toBe('hidden');
    expect(getComputedStyle(tooltip).pointerEvents).toBe('none');
    hp.focus();
    expect(getComputedStyle(tooltip).visibility).toBe('visible');
    hp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(getComputedStyle(tooltip).visibility).toBe('hidden');

    state.setUnit(unitId('Cai'));
    fixture.detectChanges();
    expect(tooltip.querySelector('.sheet-description--stats')!.textContent).toMatch(/^Base Value \d+%$/);

    const basic = host.querySelector<HTMLElement>('#basic-tooltip-str')!;
    expect(basic.querySelector('.sheet-description')!.textContent!.trim()).not.toBe('');
    expect(basic.querySelector('.sheet-description--stats')!.textContent).toMatch(/^Base Value \d+$/);
    page.sheetGrowth.set(false);
    fixture.detectChanges();
    const combat = host.querySelector<HTMLElement>('#combat-tooltip-prt')!;
    expect(combat.querySelector('.sheet-description')!.textContent!.trim()).not.toBe('');
    expect(combat.querySelector('.sheet-description--stats')!.textContent).toMatch(/^Base Value \d+$/);
    expect(host.querySelector('#basic-tooltip-rating .sheet-description')!.textContent!.trim()).not.toBe('');

    state.addAvailableClass(classId('Ornius Rider'));
    page.onClassChange(page.sectionViews()[0], classId('Ornius Rider'));
    const mount = page.mountsForClass(classId('Ornius Rider')).find((candidate) => candidate.name === 'Wild Ornius')!;
    page.onMountChange(page.sectionViews()[0], mount.id);
    page.sheetGrowth.set(true);
    fixture.detectChanges();
    expect(host.querySelector('#growth-tooltip-dex .sheet-description--stats')!.textContent).toContain('Assigned +5%');
    expect(host.querySelector('#basic-tooltip-dex .sheet-description--stats')!.textContent).toContain('Assigned +1');
    expect(host.querySelector('#growth-tooltip-dex .stat-popover-bonus')!.textContent).toBe('+5%');
    const classBonus = Array.from(host.querySelectorAll<HTMLElement>('#growth-tooltip-spd .sheet-description--stats span'))
      .find((element) => element.textContent === '+10%')!;
    expect(classBonus.classList.contains('stat-popover-bonus')).toBeFalse();
    expect(getComputedStyle(classBonus).color).toBe('rgb(255, 255, 255)');
    host.remove();
  });

  it('formats every stat tooltip with wrapped descriptions and a single-line stat row that sets the width', () => {
    const { fixture, page, host } = render();
    document.body.appendChild(host);
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 20));
    page.sheetExpanded.set(true);
    fixture.detectChanges();
    const tooltips = Array.from(host.querySelectorAll<HTMLElement>('app-stat-tooltip'))
      .filter((tooltip) => tooltip.querySelector('.sheet-description--stats'));
    expect(tooltips.length).toBeGreaterThan(20);
    for (const tooltip of tooltips) {
      tooltip.style.visibility = 'visible';
      const description = tooltip.querySelector<HTMLElement>('.sheet-description:not(.sheet-description--stats)')!;
      const stats = tooltip.querySelector<HTMLElement>('.sheet-description--stats')!;
      const lineHeight = parseFloat(getComputedStyle(description).lineHeight);
      const pairs = Array.from(stats.querySelectorAll<HTMLElement>('.stat-tooltip-pair'));
      const id = tooltip.id;
      expect(description.getBoundingClientRect().width).withContext(id).toBeLessThanOrEqual(13 * 16 + 1);
      expect(new Set(pairs.map((pair) => Math.round(pair.getBoundingClientRect().top))).size).withContext(id).toBe(1);
      expect(stats.getBoundingClientRect().height).withContext(id).toBeLessThan(lineHeight * 1.6);
      expect(tooltip.scrollWidth).withContext(id).toBeLessThanOrEqual(tooltip.clientWidth + 1);
      tooltip.style.visibility = '';
    }
    const attack = host.querySelector<HTMLElement>('#combat-tooltip-attack')!;
    attack.style.visibility = 'visible';
    expect(attack.querySelector<HTMLElement>('.sheet-description')!.getBoundingClientRect().height).toBeGreaterThan(30);
    host.remove();
  });

  it('swipes through planner character-info tabs while leaving the focused timeline unchanged', () => {
    const { fixture, page } = render();
    const swipe = fixture.debugElement.query(By.directive(SwipeDirective)).injector.get(SwipeDirective);
    const focused = page.focusedTimeline()!.section.id;
    expect(page.activeSummaryTab()).toBe('table');
    swipe.swiped.emit(1);
    expect(page.activeSummaryTab()).toBe('inventory');
    swipe.swiped.emit(-1);
    expect(page.activeSummaryTab()).toBe('table');
    swipe.swiped.emit(-1);
    expect(page.activeSummaryTab()).toBe(page.summaryTabs().at(-1)!.key);
    expect(page.focusedTimeline()!.section.id).toBe(focused);
  });

  it('switches the attack label and tooltip with the equipped weapon type', () => {
    const { fixture, page, host } = render();
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 20));
    page.sheetExpanded.set(true);
    page.sheetGrowth.set(false);
    const descriptions = new Map<string, string>();

    const check = (equipment: string[], label: string) => {
      state.setEquipment(seed().id, equipment);
      fixture.detectChanges();
      const row = host.querySelector<HTMLElement>('[aria-describedby="combat-tooltip-attack"]')!;
      expect(row.querySelector('dt')!.textContent!.trim()).toBe(label);
      const description = row.querySelector('.sheet-description')!.textContent!.trim();
      expect(description).not.toBe('');
      if (descriptions.has(label)) expect(description).toBe(descriptions.get(label)!);
      else descriptions.set(label, description);
      const value = row.querySelector('dd')!.textContent!.trim();
      expect(value === '--').toBe(label === 'Atk');
      if (label === 'Atk') expect(row.querySelector('.sheet-description--stats')!.textContent).toBe('Base Value 0');
    };

    check([], 'Atk');
    check(['Talisman Shield'], 'Atk');
    check(['Wooden Sword'], 'Phys');
    check(['Fire'], 'Mys');
    check(['Levin Sword'], 'Mys');
    state.setSkillRank('gauntlet', 'S+');
    for (const name of ['Breidablik', 'Breidablik+3', 'Salamander', 'Salamander+5', 'Zerberus', 'Zerberus+3']) {
      check([name], 'Mys');
    }
    check(['Iron Gauntlets'], 'Phys');
    check(['Wooden Sword'], 'Phys');
    state.setSkillRank('sword', 'E');
    check(['Levin Sword'], 'Atk');
    expect(new Set(descriptions.values()).size).toBe(3);
  });

  it('shows matching HP, movement and Build popovers in both character cards', () => {
    const { fixture, page, host } = render();
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 20));
    fixture.detectChanges();

    for (const key of ['hp', 'mov', 'bld']) {
      const summary = host.querySelector<HTMLElement>(`#summary-tooltip-${key}`)!;
      expect(summary.getAttribute('role')).toBe('tooltip');
      expect(summary.parentElement!.getAttribute('aria-describedby')).toBe(summary.id);
      expect(summary.querySelector('.sheet-description')!.textContent!.trim()).not.toBe('');
      expect(summary.querySelector('.sheet-description--stats')!.textContent).toContain('Base Value');
    }

    const summaryText = host.querySelector('#summary-tooltip-bld .sheet-description--stats')!.textContent;
    page.sheetExpanded.set(true);
    fixture.detectChanges();
    for (const key of ['hp', 'mov', 'bld']) {
      const tooltip = host.querySelector<HTMLElement>(`#identity-tooltip-${key}`)!;
      expect(tooltip.getAttribute('role')).toBe('tooltip');
      expect(tooltip.parentElement!.getAttribute('aria-describedby')).toBe(tooltip.id);
      expect(tooltip.querySelector('.sheet-description--stats')!.textContent).toContain('Base Value');
    }
    expect(host.querySelector('#identity-tooltip-bld .sheet-description--stats')!.textContent).toBe(summaryText);
  });

  it('highlights Build only when assigned Strength crosses a threshold', () => {
    const { fixture, page, host } = render();
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, stat === 'str' ? 14 : 20));
    state.addAvailableClass(classId('Gladiator'));
    page.onClassChange(page.sectionViews()[0], classId('Gladiator'));
    fixture.detectChanges();

    const value = (id: string) => host.querySelector<HTMLElement>(`[aria-describedby="${id}"] b`)!;
    expect(value('summary-tooltip-bld').textContent!.trim()).toBe('3');
    expect(value('summary-tooltip-bld').classList.contains('stat-bonus')).toBeFalse();
    state.addAvailableClass(classId('Ornius Rider'));
    page.onClassChange(page.sectionViews()[0], classId('Ornius Rider'));
    const mount = page.mountsForClass(classId('Ornius Rider')).find((candidate) => candidate.name === 'Red Meganius')!;
    page.onMountChange(page.sectionViews()[0], mount.id);
    fixture.detectChanges();

    expect(value('summary-tooltip-bld').classList.contains('stat-bonus')).toBeFalse();
    page.onMountLevelChange(page.sectionViews()[0], '2');
    fixture.detectChanges();
    expect(host.querySelector('#summary-tooltip-bld .sheet-description--stats')!.textContent).toBe('Base Value 2 Assigned +1');
    expect(value('summary-tooltip-bld').classList.contains('stat-bonus')).toBeTrue();
    expect(getComputedStyle(value('summary-tooltip-bld')).color).toBe('rgb(240, 192, 74)');
    expect(getComputedStyle(value('summary-tooltip-bld'), '::after').backgroundImage).not.toBe('none');

    page.sheetExpanded.set(true);
    fixture.detectChanges();
    expect(value('identity-tooltip-bld').classList.contains('stat-bonus')).toBeTrue();
    page.onMountLevelChange(page.sectionViews()[0], '1');
    fixture.detectChanges();
    expect(value('identity-tooltip-bld').classList.contains('stat-bonus')).toBeFalse();
  });

  it('highlights Movement modifiers but not class bonuses in both cards', () => {
    const { fixture, page, host } = render();
    state.setUnit(unitId('Talimun'));
    state.addAvailableClass(classId('Ornius Rider'));
    page.onClassChange(page.sectionViews()[0], classId('Ornius Rider'));
    fixture.detectChanges();

    const value = (id: string) => host.querySelector<HTMLElement>(`[aria-describedby="${id}"] b`)!;
    expect(value('summary-tooltip-mov').textContent!.trim()).toBe('5');
    expect(value('summary-tooltip-mov').classList.contains('stat-bonus')).toBeFalse();
    expect(state.setBoosters(seed().id, [{ rowId: null, counts: { mov: 1 } }])).toBeNull();
    fixture.detectChanges();
    expect(value('summary-tooltip-mov').textContent!.trim()).toBe('6');
    expect(host.querySelector('#summary-tooltip-mov .sheet-description--stats')!.textContent).toBe('Base Value 4 Class +1 Modifier +1');
    expect(value('summary-tooltip-mov').classList.contains('stat-bonus')).toBeTrue();
    expect(getComputedStyle(value('summary-tooltip-mov')).color).toBe('rgb(240, 192, 74)');
    expect(getComputedStyle(value('summary-tooltip-mov'), '::after').backgroundImage).not.toBe('none');

    page.sheetExpanded.set(true);
    fixture.detectChanges();
    expect(value('identity-tooltip-mov').classList.contains('stat-bonus')).toBeTrue();
    expect(state.setBoosters(seed().id, [])).toBeNull();
    fixture.detectChanges();
    expect(value('identity-tooltip-mov').classList.contains('stat-bonus')).toBeFalse();
  });

  it('includes Build and Build+ once in the Build card and combat attack speed', () => {
    const { fixture, page, host } = render();
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, stat === 'str' ? 14 : 20));
    state.setSkillRank('axe', 'D');
    state.setSkillRank('heavyArmor', 'A');
    state.setCharacterLoadout(seed().id, { inventory: ['Iron Axe'], equipment: ['Iron Axe'], abilities: ['Build'] });
    page.sheetExpanded.set(true);
    fixture.detectChanges();
    const current = () => page.sectionViews()[0];
    expect(page.activeEquipment(current()).map((item) => item.Name)).toContain('Iron Axe');
    expect(page.summaryProfile(current()).bld).toBe(7);
    expect(host.querySelector('#identity-tooltip-bld .sheet-description--stats')!.textContent).toBe('Base Value 2 Modifier +5');
    expect(host.querySelector('[aria-describedby="identity-tooltip-bld"] b')!.classList.contains('stat-bonus')).toBeTrue();
    expect(page.sheetStats(current())!.combat.find((stat) => stat.key === 'attackSpeed')!.value).toBe('17');

    state.setSkillRank('heavyArmor', 'S+');
    state.setCharacterLoadout(seed().id, { abilities: ['Build+'] });
    fixture.detectChanges();
    expect(page.summaryProfile(current()).bld).toBe(12);
    expect(host.querySelector('#identity-tooltip-bld .sheet-description--stats')!.textContent).toBe('Base Value 2 Modifier +10');
    expect(page.sheetStats(current())!.combat.find((stat) => stat.key === 'attackSpeed')!.value).toBe('20');
  });

  it('shows zero attack speed and avoid when equipment weight exceeds speed', () => {
    const { fixture, page, host } = render();
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, stat === 'str' || stat === 'spd' ? 1 : 10));
    state.setSkillRank('axe', 'D');
    state.setCharacterLoadout(seed().id, { inventory: ['Iron Axe', 'Iron Shield'], equipment: ['Iron Axe', 'Iron Shield'] });
    page.sheetExpanded.set(true);
    fixture.detectChanges();

    expect(page.activeEquipment(page.sectionViews()[0]).map((item) => item.Name)).toEqual(['Iron Axe', 'Iron Shield']);
    const stats = page.sheetStats(page.sectionViews()[0])!.combat;
    expect(stats.find((stat) => stat.key === 'attackSpeed')!.value).toBe('0');
    expect(stats.find((stat) => stat.key === 'avo')!.value).toBe('0');
    expect(host.querySelector('#combat-tooltip-attackSpeed .sheet-description--stats')!.textContent).not.toContain('-');
  });

  it('shows the zero minimum in a class-penalized stat tooltip', () => {
    const { fixture, page, host } = render();
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, stat === 'spd' ? 1 : 10));
    state.addAvailableClass(classId('Dreadnought'));
    state.setReclass(seed().id, seed().rows[0].id, classId('Dreadnought'));
    page.sheetExpanded.set(true);
    fixture.detectChanges();

    expect(page.sheetStats(page.sectionViews()[0])!.basic.find((stat) => stat.key === 'spd')!.value).toBe('0');
    expect(host.querySelector('#basic-tooltip-spd .sheet-description--stats')!.textContent)
      .toBe('Base Value 1 Class -5 Minimum 0');
  });

  it('uses a single triangle for modifiers and a double triangle for level gains', () => {
    const { fixture, page, host } = render();
    STAT_KEYS.forEach((stat) => state.setStartStat(stat, 20));
    state.addAvailableClass(classId('The Blade'));
    state.setAbilities(seed().id, ['Divine Insight']);
    page.setSharedMark(page.sectionViews()[0], 0, 'hp', 1);
    fixture.detectChanges();
    const totals = page.endStatsOf(page.sectionViews()[0]);
    const cells = host.querySelectorAll<HTMLElement>('.summary-table tbody tr:last-child td');
    const index = STAT_KEYS.indexOf('spd');
    const speedCell = cells[index];
    const speed = speedCell.querySelector<HTMLElement>('span')!;
    expect(speed.classList.contains('stat-bonus')).toBeTrue();
    expect(speedCell.querySelector('app-stat-tooltip')!.textContent).toContain('Modifier +10');
    const timelineTip = host.querySelectorAll<HTMLElement>('.tgrid-total')[index].querySelector('app-stat-tooltip')!;
    expect(timelineTip.textContent).toContain('Base Value 20 Modifier +10');
    expect(timelineTip.textContent).not.toContain('level ups');
    expect(getComputedStyle(speed).color).toBe('rgb(240, 192, 74)');
    expect(getComputedStyle(speed, '::after').backgroundImage).not.toBe('none');
    expect(getComputedStyle(speed, '::after').position).toBe('absolute');
    const iconPaths = (element: Element) => {
      const image = getComputedStyle(element, '::after').backgroundImage;
      const svg = decodeURIComponent(image.slice(image.indexOf(',') + 1).replace(/["']?\)$/, ''));
      return new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('path').length;
    };
    const gain = host.querySelector<HTMLElement>('.cell[aria-label="HP at Lv 2"] .stat-bonus--gain')!;
    expect(gain).not.toBeNull();
    expect(iconPaths(speed)).toBe(1);
    expect(iconPaths(gain)).toBe(2);
    const arrowTop = parseFloat(getComputedStyle(speed, '::after').top);
    const valueSize = parseFloat(getComputedStyle(speed).fontSize);
    expect(arrowTop / valueSize).toBeGreaterThan(0.2);
    expect(arrowTop / valueSize).toBeLessThan(0.45);
    // The arrow hugs the value inside its own boxed cell instead of spilling past the cell edge.
    const arrowEdge = speed.getBoundingClientRect().right + parseFloat(getComputedStyle(speed, '::after').fontSize);
    expect(arrowEdge).toBeLessThanOrEqual(speedCell.getBoundingClientRect().right);
    const width = speedCell.getBoundingClientRect().width;
    speed.classList.remove('stat-bonus');
    expect(speedCell.getBoundingClientRect().width).toBe(width);
    expect(cells[0].querySelector('.stat-bonus')).toBeNull();
    expect(totals[index].value).toBeGreaterThanOrEqual(30);

    page.betaView.set(false);
    fixture.detectChanges();
    const bottom = host.querySelectorAll<HTMLElement>('.tgrid-total');
    expect(bottom.length).toBe(STAT_KEYS.length);
    totals.forEach((total, statIndex) =>
      expect(bottom[statIndex].querySelector('span')!.textContent!.trim()).toBe(String(total.value ?? '—')),
    );
  });

  it('edits character-wide skill ranks and unlocks selections in the expanded sheet', () => {
    const { fixture, page, host } = render();
    host.querySelector<HTMLButtonElement>('.summary-expand')!.click();
    fixture.detectChanges();
    expect(host.querySelector('.page-header .mapper-summary')).toBeNull();
    expect(host.querySelectorAll('.page-header #mapper-character-sheet').length).toBe(1);
    const triggers = host.querySelectorAll<HTMLButtonElement>('app-skill-grid .skill-rank-trigger');
    expect(triggers.length).toBe(12);
    expect(Array.from(triggers).every((trigger) => trigger.textContent!.trim() === 'E')).toBeTrue();
    const sword = () => host.querySelector<HTMLButtonElement>('.skill-rank-trigger[aria-label^="Sword rank"]')!;
    const ironSword = page.sheetMagic();
    expect(ironSword).toEqual([]);
    page.sheetPicker.set('arts');
    expect(page.sheetArts().some((art) => art.name === 'Wrath Strike')).toBeFalse();
    sword().click();
    fixture.detectChanges();
    expect(sword().getAttribute('aria-expanded')).toBe('true');
    const options = Array.from(host.querySelectorAll<HTMLButtonElement>('.skill-rank-menu [role="menuitemradio"]'));
    expect(options.map((option) => option.textContent!.trim()))
      .toEqual(['E', 'E+', 'D', 'D+', 'C', 'C+', 'B', 'B+', 'A', 'A+', 'S', 'S+']);
    options.find((option) => option.textContent!.trim() === 'D')!.click();
    fixture.detectChanges();
    expect(host.querySelector('.skill-rank-menu')).toBeNull();
    expect(sword().textContent!.trim()).toBe('D');
    expect(state.seedMap().skillRanks?.sword).toBe('D');
    expect(page.sheetArts().some((art) => art.name === 'Wrath Strike')).toBeTrue();
    sword().click();
    fixture.detectChanges();
    document.body.click();
    fixture.detectChanges();
    expect(host.querySelector('.skill-rank-menu')).toBeNull();
    const branchId = state.addBranch(seed().id, seed().rows[0].id, {
      classId: classId('Gladiator'), chance: 100, passed: true,
    })!;
    page.timelineFocusId.set(branchId);
    fixture.detectChanges();
    expect(sword().textContent!.trim()).toBe('D');
    page.sheetPicker.set('abilities');
    state.setSkillRank('sword', 'S+');
    fixture.detectChanges();
    expect(page.sheetPickerGroups().flatMap((group) => group.items).some((item) => item.name === 'Swordfaire')).toBeTrue();
    page.confirmSheetPicker(['Swordfaire']);
    page.equipmentSectionId.set(branchId);
    page.onEquipmentConfirmed(['Wooden Sword']);
    page.sheetPicker.set('arts');
    page.confirmSheetPicker(['Wrath Strike']);
    for (const view of page.sectionViews()) {
      expect(page.equipmentNames(view)).toEqual(['Wooden Sword']);
      expect(page.abilityNames(view)).toEqual(['Swordfaire']);
    }
    expect(state.seedMap().loadout?.combatArts).toEqual(['Wrath Strike']);
    state.setSkillRank('sword', 'E');
    page.sheetPicker.set('abilities');
    fixture.detectChanges();
    expect(page.sheetPickerGroups().flatMap((group) => group.items).some((item) => item.name === 'Swordfaire')).toBeFalse();
    const masteries = (sectionId: number) => {
      page.timelineFocusId.set(sectionId);
      return page.sheetPickerGroups().find((group) => group.label === 'Class & Personal')!.items.map((item) => item.name);
    };
    const gladiatorMasteries = classes.find((unitClass) => unitClass.name === 'Gladiator')!.masterAbilities
      .map((id) => (classAbilityData as { id: number; name: string; isCombatArt: boolean }[]).find((ability) => ability.id === id)!)
      .filter((ability) => !ability.isCombatArt).map((ability) => ability.name);
    expect(gladiatorMasteries.length).toBeGreaterThan(0);
    expect(masteries(branchId)).toEqual(jasmine.arrayContaining(gladiatorMasteries));
    expect(masteries(seed().id).some((name) => gladiatorMasteries.includes(name))).toBeFalse();
    page.timelineFocusId.set(branchId);
    expect(state.seedMap().loadout?.abilities).toEqual(['Swordfaire']);
    page.sheetPicker.set(null);
    fixture.detectChanges();
    expect(host.querySelector('.frame-name')!.textContent).toContain('Exam');
    host.querySelector<HTMLButtonElement>('.frame-step[aria-label="Previous timeline"]')!.click();
    fixture.detectChanges();
    expect(page.timelineFocusId()).toBe(seed().id);
    expect(host.querySelector('.frame-name')!.textContent).toContain('Seed');
    host.querySelector<HTMLButtonElement>('.frame-step[aria-label="Next timeline"]')!.click();
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('.sheet-collapse')!.click();
    fixture.detectChanges();
    expect(host.querySelector('#mapper-character-sheet')).toBeNull();
    expect(host.querySelectorAll('.mapper-summary').length).toBe(1);
    expect(page.timelineFocusId()).toBe(branchId);
  });

  it('gives magic and ability rows a separate dropdown arrow, with attack magic names toggling equipment', () => {
    const { fixture, page, host } = render();
    state.setSkillRank('blackMagic', 'A+');
    state.setSkillRank('whiteMagic', 'A+');
    state.setCharacterLoadout(seed().id, { abilities: ['Swordfaire'] });
    page.sheetExpanded.set(true);
    page.sheetPage.set('arts');
    fixture.detectChanges();
    const view = () => page.sectionViews()[0];
    const attack = page.sheetMagic().find((spell) => spell.attack && spell.usable)!;
    const assist = page.sheetMagic().find((spell) => !spell.attack)!;
    const row = (name: string) => Array.from(host.querySelectorAll<HTMLElement>('.inventory-column .sheet-item-row'))
      .find((candidate) => candidate.querySelector('.equipment-base-name')!.textContent!.trim() === name)!;
    const attackRow = row(attack.name);
    const attackDetails = attackRow.querySelector<HTMLDetailsElement>('details')!;
    attackRow.querySelector<HTMLElement>('.equipment-toggle')!.click();
    fixture.detectChanges();
    expect(page.sheetWeapon(view())?.Name).toBe(attack.name);
    expect(attackDetails.open).toBeFalse();
    attackRow.querySelector<HTMLElement>('.picker-item-disclosure')!.click();
    fixture.detectChanges();
    expect(attackDetails.open).toBeTrue();
    expect(page.sheetWeapon(view())?.Name).toBe(attack.name);
    attackRow.querySelector<HTMLElement>('.equipment-toggle')!.click();
    fixture.detectChanges();
    expect(page.sheetWeapon(view())).toBeNull();

    const assistRow = row(assist.name);
    expect(assistRow.querySelector('.equipment-toggle')).toBeNull();
    assistRow.querySelector<HTMLElement>('summary')!.click();
    fixture.detectChanges();
    expect(assistRow.querySelector<HTMLDetailsElement>('details')!.open).toBeTrue();

    page.sheetPage.set('stats');
    fixture.detectChanges();
    const ability = Array.from(host.querySelectorAll<HTMLDetailsElement>('.ability-column .sheet-detail'))
      .find((detail) => detail.querySelector('.sheet-detail-name')!.textContent!.trim() === 'Swordfaire')!;
    expect(ability.querySelector('.sheet-detail-chevron')).not.toBeNull();
    ability.querySelector<HTMLElement>('summary')!.click();
    fixture.detectChanges();
    expect(ability.open).toBeTrue();
    expect(page.sheetPicker()).toBeNull();
  });

  it('keeps universal Black Magic picked in the inventory selector as a permanent spell outside the six slots', () => {
    const { fixture, page } = render();
    page.equipmentSectionId.set(seed().id);
    fixture.detectChanges();
    const dialog = fixture.debugElement.query(By.directive(EquipmentDialogComponent)).componentInstance as EquipmentDialogComponent;
    const items = ['Wooden Sword', 'Wooden Bow', 'Iron Sword', 'Iron Spear', 'Iron Axe', 'Iron Bow'];
    expect(dialog.selectionLimit([...items, 'Death Γ'])).toBe(7);
    expect(page.inventoryItems.some((item) => item.Name === 'Fire')).toBeFalse();
    page.onEquipmentConfirmed([...items, 'Death Γ']);
    fixture.detectChanges();
    const view = () => page.sectionViews()[0];
    expect(page.inventoryNames(seed())).toEqual(items);
    expect(page.spellNames()).toEqual(['Death Γ']);
    expect(page.sheetItems(view()).some((item) => item?.Name === 'Death Γ')).toBeFalse();
    const death = page.sheetMagic().find((spell) => spell.name === 'Death Γ')!;
    expect(death.attack && death.usable).toBeTrue();
    expect(page.itemLock(death.item)).toBeNull();
    page.toggleSheetMagic(view(), death.item);
    expect(page.sheetWeapon(view())?.Name).toBe('Death Γ');
    expect(page.inventoryPickerNames(seed())).toEqual([...items, 'Death Γ']);

    const serializer = TestBed.inject(SeedSerializerService);
    const dto = serializer.toDto(state.snapshot());
    const loaded = migrateSave(JSON.parse(JSON.stringify({ version: 2, seed: dto })));
    state.reset();
    state.restore(serializer.fromDto(loaded.seed), null);
    expect(page.spellNames()).toEqual(['Death Γ']);
    expect(() => migrateSave({ version: 2, seed: { ...dto, loadout: { ...dto.loadout!, spells: ['Fire'] } } })).toThrowError();

    page.equipmentSectionId.set(seed().id);
    page.onEquipmentConfirmed(items);
    expect(page.spellNames()).toEqual([]);
    expect(page.sheetWeapon(page.sectionViews()[0])?.Name).toBe('Wooden Sword');

    page.equipmentSectionId.set(seed().id);
    page.onEquipmentConfirmed([]);
    page.equipmentSectionId.set(seed().id);
    page.onEquipmentConfirmed(['Silver Sword', 'Wooden Bow']);
    expect(page.itemLock(ITEMS.find((item) => item.Name === 'Silver Sword')!)).toBe('Requires Sword rank B.');
    expect(page.inventoryNames(seed())).toEqual(['Silver Sword', 'Wooden Bow']);
    expect(page.sheetWeapon(page.sectionViews()[0])?.Name).toBe('Wooden Bow');
  });

  it('round-trips character ranks and loadout while retaining old saves and rejecting malformed ranks', () => {
    const { fixture, page } = render();
    state.setSkillRank('blackMagic', 'A+');
    state.setCharacterLoadout(seed().id, { equipment: ['Fire'], abilities: [], combatArts: [] });
    const serializer = TestBed.inject(SeedSerializerService);
    const dto = serializer.toDto(state.snapshot());
    const loaded = migrateSave(JSON.parse(JSON.stringify({ version: 2, seed: dto })));
    state.reset();
    state.restore(serializer.fromDto(loaded.seed), null);
    fixture.detectChanges();
    expect(page.sheetSkillRanks(page.sectionViews()[0]).find((skill) => skill.key === 'blackMagic')!.value).toBe('A+');
    expect(state.seedMap().loadout?.equipment).toEqual(['Fire']);
    const { skillRanks: _ranks, loadout: _loadout, ...old } = dto;
    expect(migrateSave({ version: 2, seed: old }).seed.skillRanks).toBeUndefined();
    for (const skillRanks of [null, [], { sword: 'SS' }, { sword: 5 }, { unknown: 'E' }]) {
      expect(() => migrateSave({ version: 2, seed: { ...dto, skillRanks } })).toThrowError();
    }
    for (const loadout of [null, [], { equipment: 'Fire', abilities: [], combatArts: [] }]) {
      expect(() => migrateSave({ version: 2, seed: { ...dto, loadout } })).toThrowError();
    }
    for (const inventory of [Array(7).fill('Wooden Sword'), 'Wooden Sword']) {
      expect(() => migrateSave({ version: 2, seed: { ...dto, loadout: { ...dto.loadout!, inventory } } })).toThrowError();
    }
  });

  it('saves duplicate inventory weapons without stacking their equipped bonuses', () => {
    const { fixture, page, host } = render();
    state.setSkillRank('sword', 'D');
    page.equipmentSectionId.set(seed().id);
    page.onEquipmentConfirmed(['Iron Sword', 'Iron Sword', 'Iron Sword+1']);
    fixture.detectChanges();
    expect(page.inventoryNames(seed())).toEqual(['Iron Sword', 'Iron Sword', 'Iron Sword+1']);
    expect(page.equipmentNames(page.sectionViews()[0])).toEqual(['Iron Sword']);
    page.summaryTab.set('inventory');
    fixture.detectChanges();
    expect(Array.from(host.querySelectorAll('.summary-tab .summary-tab-list .sheet-item-row'))
      .filter((row) => row.textContent?.includes('Iron Sword')).length).toBe(3);
    const rows = () => host.querySelectorAll<HTMLElement>('[data-panel="inventory"] .summary-tab-list .sheet-item-row');
    expect(Array.from(rows()).filter((row) => row.querySelector('.equipped-mark')).length).toBe(1);
    expect(rows()[0].querySelector('.equipped-mark')).not.toBeNull();
    expect(rows()[1].querySelector('.equipped-mark')).toBeNull();
    rows()[1].querySelector<HTMLElement>('.equipment-toggle')!.click();
    fixture.detectChanges();
    expect(rows()[0].querySelector('.equipped-mark')).toBeNull();
    expect(rows()[1].querySelector('.equipped-mark')).not.toBeNull();
    expect(page.equipmentNames(page.sectionViews()[0])).toEqual(['Iron Sword']);
    const serializer = TestBed.inject(SeedSerializerService);
    const loaded = migrateSave(JSON.parse(JSON.stringify({ version: 2, seed: serializer.toDto(state.snapshot()) })));
    for (const equippedWeaponIndex of [-1, 1.5, '1', 3]) {
      expect(() => migrateSave({ version: 2, seed: { ...loaded.seed,
        loadout: { ...loaded.seed.loadout!, equippedWeaponIndex } } })).toThrowError();
    }
    state.reset();
    state.restore(serializer.fromDto(loaded.seed), null);
    fixture.detectChanges();
    expect(page.inventoryNames(seed())).toEqual(['Iron Sword', 'Iron Sword', 'Iron Sword+1']);
    expect(rows()[0].querySelector('.equipped-mark')).toBeNull();
    expect(rows()[1].querySelector('.equipped-mark')).not.toBeNull();
    page.sheetExpanded.set(true);
    fixture.detectChanges();
    expect(host.querySelectorAll('.inventory-column .sheet-item-row .equipped-mark').length).toBe(2);
    page.equipmentSectionId.set(seed().id);
    page.onEquipmentConfirmed(['Iron Sword']);
    fixture.detectChanges();
    expect(page.equipmentNames(page.sectionViews()[0])).toEqual(['Iron Sword']);
    expect(page.sheetEquippedWeaponIndex(page.sectionViews()[0])).toBe(0);
  });

  it('upgrades equipped ability families when ranks rise and removes lower selectable tiers', () => {
    const { fixture, page } = render();
    state.setSkillRank('sword', 'D+');
    state.setCharacterLoadout(seed().id, { abilities: ['Swords Lv. 1'] });
    page.onSkillRankChange({ skill: 'sword', rank: 'C+' });
    fixture.detectChanges();
    expect(state.seedMap().loadout?.abilities).toEqual(['Swords Lv. 2']);
    page.sheetPicker.set('abilities');
    const options = page.sheetPickerGroups().flatMap((group) => group.items);
    expect(options.some((entry) => entry.name === 'Swords Lv. 1')).toBeFalse();
    expect(options.find((entry) => entry.name === 'Swords Lv. 2')?.locked).toBeUndefined();
    page.onSkillRankChange({ skill: 'sword', rank: 'S+' });
    expect(state.seedMap().loadout?.abilities).toEqual(['Swordfaire']);
    expect(page.sheetPickerGroups().flatMap((group) => group.items).filter((entry) =>
      entry.name.startsWith('Swords Lv.'))).toEqual([]);
  });

  it('confirms permanent combat art upgrades without extra ranks and discards cancelled upgrades', () => {
    const { fixture, page, host } = render();
    state.setSkillRank('sword', 'D');
    state.setCharacterLoadout(seed().id, { combatArts: ['Wrath Strike'] });
    const open = () => {
      page.sheetPicker.set('arts');
      fixture.detectChanges();
      return fixture.debugElement.query(By.directive(PickerDialogComponent)).componentInstance as PickerDialogComponent;
    };
    let picker = open();
    const tabs = Array.from(host.querySelectorAll<HTMLElement>('.picker-tab'));
    expect(tabs.find((tab) => tab.getAttribute('aria-label') === 'ALL')!.textContent!.trim()).toBe('ALL');
    expect(tabs.filter((tab) => tab.getAttribute('aria-label') !== 'ALL')
      .every((tab) => tab.textContent!.trim() === '' && !!tab.querySelector('img'))).toBeTrue();
    expect(tabs.some((tab) => tab.getAttribute('aria-label') === 'Swords')).toBeTrue();
    const details = host.querySelector<HTMLDetailsElement>('.combat-art-picker-entry .ability-card-details')!;
    expect(details.open).toBeFalse();
    details.querySelector<HTMLElement>('summary')!.click();
    expect(details.open).toBeTrue();
    expect(details.querySelector('.ability-card-stats')!.textContent).toContain('Hit+10');
    details.querySelector<HTMLElement>('summary')!.click();
    expect(details.open).toBeFalse();
    const upgrade = () => host.querySelector<HTMLSelectElement>('[aria-label="Version of Wrath Strike"]')!;
    expect(upgrade()).not.toBeNull();
    const chooseUpgrade = () => {
      upgrade().value = 'Wrath Strike+';
      upgrade().dispatchEvent(new Event('change'));
    };
    chooseUpgrade();
    fixture.detectChanges();
    expect(picker.picked()).toEqual(['Wrath Strike+']);
    expect(page.sheetPickerGroups().flatMap((group) => group.items).some((entry) => entry.name === 'Wrath Strike')).toBeFalse();
    picker.close();
    fixture.detectChanges();
    expect(state.seedMap().loadout?.combatArtUpgrades).toBeUndefined();
    picker = open();
    chooseUpgrade();
    fixture.detectChanges();
    picker.confirm();
    fixture.detectChanges();
    expect(state.seedMap().loadout?.combatArts).toEqual(['Wrath Strike+']);
    expect(state.seedMap().loadout?.combatArtUpgrades).toEqual(['Wrath Strike+']);
    const serializer = TestBed.inject(SeedSerializerService);
    const loaded = migrateSave(JSON.parse(JSON.stringify({ version: 2, seed: serializer.toDto(state.snapshot()) })));
    state.restore(serializer.fromDto(loaded.seed), null);
    picker = open();
    const art = picker.groups().flatMap((group) => group.items).find((entry) => entry.name === 'Wrath Strike+')!;
    picker.toggle(art);
    picker.confirm();
    fixture.detectChanges();
    expect(state.seedMap().loadout?.combatArts).toEqual([]);
    picker = open();
    expect(picker.groups().flatMap((group) => group.items).some((entry) => entry.name === 'Wrath Strike+')).toBeTrue();
    expect(upgrade()).toBeNull();
  });

  it('groups known abilities by type, always offers base mastery, and advances selected personal skills by level', () => {
    const { fixture, page, host } = render();
    state.setUnit(unitId('Mu'));
    state.setStatsLevel(16);
    state.setCharacterLoadout(seed().id, { abilities: [] });
    page.sheetPicker.set('abilities');
    fixture.detectChanges();
    const options = () => page.sheetPickerGroups().flatMap((group) => group.items).map((item) => item.name);
    expect(options()).not.toContain("Warrior's Blood");
    expect(page.endLevelOf(page.sectionViews()[0])).toBe(19);
    expect(options()).toContain('Combat Basics');
    state.setStatsLevel(17);
    fixture.detectChanges();
    expect(page.endLevelOf(page.sectionViews()[0])).toBe(20);
    expect(options()).toContain("Warrior's Blood");
    expect(options()).not.toContain("Warrior's Blood+");
    page.confirmSheetPicker(["Warrior's Blood"]);
    state.setStatsLevel(32);
    page.sheetPicker.set('abilities');
    fixture.detectChanges();
    expect(page.endLevelOf(page.sectionViews()[0])).toBe(35);
    expect(options()).not.toContain("Warrior's Blood");
    expect(options()).toContain("Warrior's Blood+");
    expect(page.sheetPickerSelected()).toEqual(["Warrior's Blood+"]);
    expect(page.abilityNames(page.sectionViews()[0])).toEqual(["Warrior's Blood+"]);
    state.setSkillRank('sword', 'D+');
    fixture.detectChanges();
    expect(page.sheetPickerTabs()).toContain('Sword');
    expect(page.sheetPickerTabs()).toContain('Class & Personal');
    expect(page.sheetPickerTabs()).not.toContain('Personal');
    expect(page.sheetPickerTabs()).not.toContain('Class masteries');
    const tabs = Array.from(host.querySelectorAll<HTMLElement>('.picker-tab'));
    expect(tabs.find((tab) => tab.getAttribute('aria-label') === 'ALL')!.textContent!.trim()).toBe('ALL');
    const combined = tabs.find((tab) => tab.getAttribute('aria-label') === 'Class & Personal')!;
    expect(combined.querySelector('img')!.getAttribute('src')).toBe('icons/equipment/shield.png');
    combined.click();
    fixture.detectChanges();
    const picker = fixture.debugElement.query(By.directive(PickerDialogComponent)).componentInstance as PickerDialogComponent;
    expect(picker.filtered().flatMap((group) => group.items.map((item) => item.name)))
      .toEqual(['Combat Basics', "Warrior's Blood+"]);
    expect(page.sheetPickerGroups().flatMap((group) => group.items).every((item) => !item.locked)).toBeTrue();
    expect(() => page.confirmSheetPicker(['Unlearnable skill'])).toThrowError(/Only unlocked/);
    const serializer = TestBed.inject(SeedSerializerService);
    const saved = migrateSave(JSON.parse(JSON.stringify({ version: 2, seed: serializer.toDto(state.snapshot()) })));
    state.restore(serializer.fromDto(saved.seed), null);
    fixture.detectChanges();
    expect(page.abilityNames(page.sectionViews()[0])).toEqual(["Warrior's Blood+"]);
  });

  it('advances support combat arts through ranks without shop controls and shows full art details', () => {
    const { fixture, page, host } = render();
    state.setUnit(unitId('Bonaventure'));
    state.setSkillRank('authority', 'D');
    state.setCharacterLoadout(seed().id, { combatArts: ['Lend Strength'] });
    page.sheetPicker.set('arts');
    fixture.detectChanges();
    expect(page.sheetArts().some((art) => art.name === 'Lend Strength')).toBeTrue();
    expect(host.querySelector('.combat-art-picker-entry app-ability-card .ability-card-description')).not.toBeNull();
    expect(host.querySelector('.combat-art-picker-entry .ability-variant')).toBeNull();
    expect(page.sheetPickerTabs()).toContain('Authority');
    state.setSkillRank('authority', 'B');
    fixture.detectChanges();
    expect(page.sheetArts().some((art) => art.name === 'Lend Strength+')).toBeTrue();
    expect(page.sheetCombatArts().map((art) => art.name)).toEqual(['Lend Strength+']);
    expect(page.sheetPickerSelected()).toEqual(['Lend Strength+']);
    state.setSkillRank('authority', 'A');
    fixture.detectChanges();
    expect(page.sheetCombatArts().map((art) => art.name)).toEqual(['Lend Strength++']);
    expect(host.querySelector('.combat-art-picker-entry .ability-variant')).toBeNull();
    page.confirmSheetPicker(['Lend Strength++']);
    expect(state.seedMap().loadout?.combatArtUpgrades).toBeUndefined();
    const serializer = TestBed.inject(SeedSerializerService);
    const saved = migrateSave(JSON.parse(JSON.stringify({ version: 2, seed: serializer.toDto(state.snapshot()) })));
    state.restore(serializer.fromDto(saved.seed), null);
    fixture.detectChanges();
    expect(page.sheetCombatArts().map((art) => art.name)).toEqual(['Lend Strength++']);
  });
});
