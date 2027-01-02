import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import unitClassData from '../data/unit-classes.json';
import unitData from '../data/units.json';
import skillPreferenceData from '../data/unit-skill-preferences.json';
import skillAbilityData from '../data/skill-abilities.json';
import { characterKey, growthTotal, SKILL_KEYS, SKILL_LABELS, STAT_KEYS, STAT_LABELS, sumGrowth, toGrowth, Unit, UnitClass } from '../models/growth.models';
import { RecruitmentChapter, RecruitmentRoute, UnitRecruitment } from '../models/recruitment.models';
import { classAbilitiesFor } from '../models/battle-loadout';
import { routeSlug } from '../models/route-slug';
import { GrowthDataService } from '../services/growth-data.service';
import { RecruitmentDataService } from '../services/recruitment-data.service';
import { CharacterPageComponent } from './character-page.component';
import { skillSpellDescription } from '../skill-matrix/skill-matrix.component';
import { skillIconUrl } from '../icon-links';
import { SkillMatrixComponent } from '../skill-matrix/skill-matrix.component';
import { SwipeDirective } from '../swipe.directive';
import { installTooltipDismissal } from '../tooltip-dismissal';
import { SpoilerService } from '../services/spoiler.service';

const units = unitData as Omit<Unit, 'skillPreference'>[];
const classes = unitClassData as UnitClass[];

function chapter(number: number, className: string, str: number): RecruitmentChapter {
  return {
    chapter: number,
    level: 20 + number,
    className,
    skillRanks: { sword: 'C', axe: 'E', blackMagic: 'B', whiteMagic: 'D', authority: 'C', infantry: 'E' },
    stats: { ...toGrowth(null), hp: 30, str },
    inventory: [],
    equippedAbilities: [{ name: 'Sword Lv. 2', description: 'Hit+5.' }],
  };
}

function route(key: string, chapters: RecruitmentChapter[], recruitable = true): RecruitmentRoute {
  return {
    key,
    label: key === 'WarArc' ? 'War Arc' : key,
    recruitable,
    requirement: { supportLevel: 3, renownLevel: 8, negotiation: 'Give 3,000G' },
    chapters,
  };
}

const pressKey = (key: string, target: EventTarget = document.body) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

describe('CharacterPageComponent recruitment', () => {
  let fixture: ComponentFixture<CharacterPageComponent>;
  let host: HTMLElement;
  let recruitment: UnitRecruitment | null;

  const unit = units.find((candidate) => candidate.name === 'Hong Hua')!;
  const text = (selector: string) =>
    Array.from(host.querySelectorAll<HTMLElement>(selector))
      .filter((element) => !element.closest('.sheet-page--hidden'))
      .map((element) => element.textContent!.replace(/\s+/g, ' ').trim());
  const stat = (list: string, label: string) =>
    Array.from(host.querySelectorAll<HTMLElement>(`.${list} > div`))
      .find((row) => row.querySelector('dt')!.textContent!.trim() === label);
  const statValue = (list: string, label: string) => stat(list, label)?.querySelector('dd')!.textContent!.trim();
  const fact = (label: string) =>
    Array.from(host.querySelectorAll<HTMLElement>('.identity-facts :is(.fact, .fact-hp)'))
      .find((row) => row.querySelector('span')!.textContent!.trim() === label)?.querySelector('b')!.textContent!.trim();
  const headings = (column: string) => text(`.${column} .sheet-heading h4`);
  const skillLabels = (selector = '.skill-rank') => text(`app-skill-grid ${selector} .skill-rank-label`);
  const remount = () => {
    fixture = TestBed.createComponent(CharacterPageComponent);
    host = fixture.nativeElement;
    fixture.detectChanges();
  };
  const showPage = (label: string) => {
    host.querySelector<HTMLButtonElement>(`.sheet-pager-dot[aria-label="${label}"]`)!.click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    recruitment = {
      unitName: unit.name,
      personalAbility: { name: 'Zhu Ming', description: 'Hit+10.' },
      bloodmark: { name: 'Diadem', description: 'Hit+20.' },
      bloodmarks: [{ name: 'Diadem', description: 'Hit+20.' }],
      levelUpAbilities: [{ name: 'Amplify Magic', description: 'Atk+4.', level: 50 }],
      blaze: null,
      routes: [
        route('Prologue', [chapter(1, 'Ovate', 15), chapter(3, 'Noble/Commoner', 6)]),
        route('Leda', []),
        route('WarArc', [chapter(2, 'Ovate', 31)], false),
      ],
    };

    TestBed.configureTestingModule({
      imports: [CharacterPageComponent, SkillMatrixComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: String(unit.id) })) } },
        { provide: RecruitmentDataService, useValue: { forUnit: () => recruitment } },
      ],
    });
    remount();
  });

  it('uses swipes to navigate to adjacent characters, not chapters or sheet panels', () => {
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    const page = fixture.componentInstance;
    const { previous, next } = page.adjacentUnits();
    const swipe = fixture.debugElement.query(By.directive(SwipeDirective)).injector.get(SwipeDirective);
    const chapter = page.chapter();
    swipe.swiped.emit(1);
    expect(navigate).toHaveBeenCalledWith(['/characters', routeSlug(next!.name)]);
    swipe.swiped.emit(-1);
    expect(navigate).toHaveBeenCalledWith(['/characters', routeSlug(previous!.name)]);
    expect(page.page()).toBe('stats');
    expect(page.chapter()).toBe(chapter);
    navigate.calls.reset();
    spyOn(page, 'adjacentUnits').and.returnValue({ previous: null, next: null });
    swipe.swiped.emit(1);
    swipe.swiped.emit(-1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('opens on the recruitment sheet and switches to learned skills from the header', async () => {
    expect(text('.view-switch-button')).toEqual(['Recruitment', 'Skills']);
    expect(text('.view-switch-button--active')).toEqual(['Recruitment']);
    expect(text('.frame-name')).toEqual(['Hong Hua Chapter 1']);
    expect(host.querySelector('.sheet-grid')).not.toBeNull();
    expect(host.querySelector('app-growth-calculator')).toBeNull();

    host.querySelectorAll<HTMLButtonElement>('.view-switch-button')[1].click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text('.frame-name')).toEqual(['Hong Hua Learned Skills']);
    expect(host.querySelector('.sheet-grid')).toBeNull();
    expect(host.querySelector('.frame-step')).toBeNull();
    expect(host.querySelector('app-skill-matrix')).not.toBeNull();
  });

  it('shows shared skill abilities, character unlocks, and item descriptions on the Skills view', async () => {
    fixture.componentInstance.selectView('skills');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const showTab = (tab: string) => {
      host.querySelector<HTMLButtonElement>(`.skill-tab[data-tab="${tab}"]`)!.click();
      fixture.detectChanges();
    };
    expect(host.querySelector('.skill-tab--active')!.textContent!.trim()).toBe('Abilities');
    let sword = host.querySelector('[data-skill-key="sword"]')!;
    expect(sword.textContent).toContain('Swords Lv. 1');
    expect(sword.textContent).toContain('Swordfaire');
    expect(sword.textContent).not.toContain('Wrath Strike');
    expect(sword.querySelector('[data-rank="S+"]')!.textContent).toContain('Swordfaire');
    expect(sword.querySelector('[data-rank="E"]')).toBeNull();
    expect(Array.from(host.querySelectorAll('.skill-rank-cell')).every((cell) => cell.querySelector('app-ability-card'))).toBeTrue();
    expect(host.querySelector('.ability-variant')).toBeNull();
    const preferences = fixture.componentInstance.unit()!.skillPreference;
    for (const skill of SKILL_KEYS) {
      const icon = host.querySelector<HTMLImageElement>(`[data-skill-key="${skill}"] .skill-type-icon`);
      if (!icon) continue;
      expect(icon.getAttribute('src')).toBe(skillIconUrl(skill, preferences[skill]));
      expect(icon.dataset['preference']).toBe(preferences[skill]);
      expect(icon.getAttribute('referrerpolicy')).toBe('no-referrer');
    }
    const swordDetails = sword.querySelector('details')!;
    expect(swordDetails.open).toBeFalse();
    swordDetails.querySelector('summary')!.click();
    expect(swordDetails.open).toBeTrue();

    showTab('combatArts');
    sword = host.querySelector('[data-skill-key="sword"]')!;
    expect(sword.querySelector('[data-rank="D"]')!.textContent).toContain('Wrath Strike');
    expect(sword.textContent).not.toContain('Swords Lv. 1');
    expect(sword.querySelector('.ability-cost')).not.toBeNull();

    showTab('magic');
    const magic = host.querySelector('[data-skill-key="blackMagic"]')!;
    expect(magic.textContent).toContain('Wandering Wall');
    expect(magic.textContent).toContain('Bolganone');
    expect(magic.querySelector('app-item-card')).not.toBeNull();
    expect(host.querySelector('[data-skill-key="sword"]')).toBeNull();
    expect(skillSpellDescription('Earth’s Jaws')).toBeTruthy();
    expect(skillSpellDescription('Swarm Ζ')).toBeTruthy();

    showTab('levelUp');
    expect(text('.level-up-abilities .ability-heading-name')).toEqual(['Amplify Magic']);
    expect(text('.level-up-abilities .ability-rank')).toEqual(['Lv 50']);
    expect(text('.level-up-abilities .ability-card-description')).toEqual(['Atk+4.']);
    expect(host.querySelector('.skill-types')).toBeNull();
  });

  it('only offers the Level-Up Abilities tab to characters who have them', async () => {
    recruitment = { ...recruitment!, levelUpAbilities: [] };
    remount();
    fixture.componentInstance.selectView('skills');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(text('.skill-tab')).toEqual(['Abilities', 'Combat Arts', 'Magic']);
  });

  it('limits skill tabs to character and fixed-class skill access', async () => {
    const api = TestBed.inject(GrowthDataService);
    const allUnits = await firstValueFrom(api.getUnits());
    const matrix = TestBed.createComponent(SkillMatrixComponent);
    const skillKeys = (name: string) => {
      matrix.componentRef.setInput('unit', allUnits.find((candidate) => candidate.name === name)!);
      matrix.detectChanges();
      return matrix.componentInstance.rows().map((row) => row.key);
    };

    for (const name of ['Goliath', 'Orchel']) {
      expect(skillKeys(name)).not.toContain('riding');
      expect(skillKeys(name)).not.toContain('flying');
    }

    const allowed = {
      Klapka: ['spear', 'whiteMagic', 'infantry'],
      Tahonia: ['sword', 'axe', 'gauntlet', 'infantry'],
    };
    for (const [name, keys] of Object.entries(allowed)) {
      matrix.componentInstance.selectedTab.set('abilities');
      expect(skillKeys(name)).toEqual(jasmine.arrayContaining(keys));
      for (const tab of matrix.componentInstance.tabs()) {
        matrix.componentInstance.selectedTab.set(tab.key);
        matrix.detectChanges();
        const visible = skillKeys(name);
        expect(visible.every((key) => keys.includes(key))).toBeTrue();
      }
    }
  });

  it('resolves every character skill unlock and preserves variant data', () => {
    const catalog = new Map(skillAbilityData.map((ability) => [ability.name, ability]));
    const records = unitData as unknown as Array<Record<string, unknown> & { name: string }>;
    const fields = SKILL_KEYS.map((key) => `${key}Ability`);
    expect(new Set(skillAbilityData.map((ability) => ability.id)).size).toBe(skillAbilityData.length);
    expect(catalog.size).toBe(skillAbilityData.length);
    for (const record of records) {
      for (const field of fields) {
        const entries = record[field] as Array<{ name: string }>;
        expect(entries.length).withContext(`${record.name}: ${field}`).toBeGreaterThan(0);
        for (const entry of entries) {
          expect(catalog.has(entry.name) || !!skillSpellDescription(entry.name))
            .withContext(`${record.name}: ${field}: ${entry.name}`).toBeTrue();
        }
      }
    }
    const fieldsOf = (name: string) => {
      const record = records.find((item) => item.name === name)!;
      return fields.map((field) => record[field]);
    };
    expect(fieldsOf('Mu*')).toEqual(fieldsOf('Mu'));
    expect(fieldsOf('Eshmel (M)')).toEqual(fieldsOf('Eshmel (F)'));
  });

  it('lays the Stats page out like the in-game sheet, with Personal Ability and Bloodmark inside it', () => {
    expect(headings('identity-column')).toEqual(['Combat Stats', 'Basic Stats']);
    expect(headings('inventory-column')).toEqual(['Equipped', 'Items', 'Skill Lv', 'Bloodmark']);
    expect(headings('ability-column')).toEqual(['Personal Ability', 'Class Abilities', 'Equipped Abilities', 'Mounted Ability']);
    const ovateAbilities = classAbilitiesFor(classes.find((candidate) => candidate.name === 'Ovate')!).map((ability) => ability.name);
    expect(text('.ability-column .sheet-detail-name')).toEqual(['Zhu Ming', ...ovateAbilities, 'Sword Lv. 2']);
    expect(host.querySelectorAll('.ability-column .sheet-row .empty-box').length).toBe(3 - ovateAbilities.length + 4 + 1);
    expect(text('section[aria-label="Inventory and arts"] .sheet-detail-name')).toEqual(['Diadem']);
    expect(host.querySelector('.page-header .section-title')).toBeNull();

    const zhuMing = host.querySelector<HTMLDetailsElement>('.ability-column details')!;
    expect(zhuMing.open).toBeFalse();
    zhuMing.querySelector('summary')!.click();
    expect(zhuMing.open).toBeTrue();
    expect(zhuMing.textContent).toContain('Hit+10.');
  });

  it('shows each bloodmark with its matching icon when available', () => {
    recruitment = {
      ...recruitment!,
      bloodmarks: [
        { name: 'Diadem of Duality', description: 'First mark.' },
        { name: 'Diadem of the Augur', description: 'Second mark.' },
        { name: 'Diadem of Balance', description: 'Third mark.' },
        { name: 'Diadem of the Endless', description: 'Fourth mark.' },
        { name: 'Unknown mark', description: 'No icon yet.' },
      ],
    };
    remount();

    const marks = Array.from(host.querySelectorAll('.inventory-column details'));
    expect(marks.map((mark) => mark.querySelector('.sheet-detail-name')!.textContent!.trim()))
      .toEqual(['Diadem of Duality', 'Diadem of the Augur', 'Diadem of Balance', 'Diadem of the Endless', 'Unknown mark']);
    expect(marks.map((mark) => mark.querySelector('img')?.getAttribute('src') ?? null)).toEqual([
      'icons/bloodmarks/diadem-of-duality.png', 'icons/bloodmarks/diadem-of-the-auger.png',
      'icons/bloodmarks/diadem-of-balance.png', 'icons/bloodmarks/diadem-of-the-endless.png', null,
    ]);
    expect(marks[4].textContent).toContain('No icon yet.');
  });

  it('shows a tab only for routes with chapters, recruitable or not', () => {
    expect(text('.route-tabs-tab')).toEqual(['Prologue', 'War Arc']);
    expect(text('.route-status .tag')).toEqual(['Recruitable']);
    expect(text('.route-condition > span:last-child')).toEqual(['Support Lv 3', 'Renown Lv 8', 'Give 3,000G']);
  });

  it('opens recruitment conditions with the listed support, renown and negotiation requirements', () => {
    const details = host.querySelector<HTMLDetailsElement>('.route-conditions')!;
    expect(details.open).toBeFalse();
    details.querySelector('summary')!.click();
    fixture.detectChanges();

    expect(details.open).toBeTrue();
    expect(text('.route-conditions-panel h3')).toEqual(['Conditions']);
    expect(text('.route-condition > span:last-child')).toEqual(['Support Lv 3', 'Renown Lv 8', 'Give 3,000G']);
    expect(details.textContent).not.toContain('Current Lv');
    details.querySelector('summary')!.click();
    expect(details.open).toBeFalse();
  });

  it('omits placeholder conditions and explains when no details are listed', () => {
    recruitment!.routes[0].requirement = { supportLevel: 2, renownLevel: 7, negotiation: '--' };
    remount();
    expect(text('.route-condition > span:last-child')).toEqual(['Support Lv 2', 'Renown Lv 7']);
    expect(host.querySelector('.route-status-requirement')).toBeNull();

    recruitment!.routes[0].requirement = { supportLevel: 0, renownLevel: 0, negotiation: ' -- ' };
    remount();
    expect(text('.route-condition')).toEqual([]);
    expect(text('.route-conditions-empty')).toEqual(['Recruitment conditions not listed.']);

    recruitment!.routes[0].requirement = null;
    remount();
    expect(text('.route-conditions-empty')).toEqual(['Recruitment conditions not listed.']);
  });

  it('updates conditions when changing between recruitable routes', () => {
    recruitment = {
      ...recruitment!,
      routes: [
        recruitment!.routes[0],
        {
          ...route('Leda', [chapter(4, 'Ovate', 10)]),
          requirement: { supportLevel: 0, renownLevel: 0, negotiation: "Clear Leda's paralogue" },
        },
        recruitment!.routes[2],
      ],
    };
    remount();
    host.querySelector<HTMLDetailsElement>('.route-conditions')!.querySelector('summary')!.click();
    host.querySelectorAll<HTMLButtonElement>('.route-tabs-tab')[1].click();
    fixture.detectChanges();

    expect(text('.route-condition')).toEqual(["Clear Leda's paralogue"]);
  });

  it('steps through the route chapters with the title arrows and the left and right arrow keys', () => {
    const [previous, next] = Array.from(host.querySelectorAll<HTMLButtonElement>('.frame-step'));
    expect(previous.disabled).toBeTrue();
    expect([...text('.profile-class'), fact('Lv')]).toEqual(['Ovate', '21']);

    next.click();
    fixture.detectChanges();
    expect(text('.frame-subtitle')).toEqual(['Chapter 3']);
    expect([...text('.profile-class'), fact('Lv')]).toEqual(['Commoner', '23']);
    expect(next.disabled).toBeTrue();

    pressKey('ArrowLeft');
    fixture.detectChanges();
    expect(text('.frame-subtitle')).toEqual(['Chapter 1']);
    pressKey('ArrowLeft');
    fixture.detectChanges();
    expect(text('.frame-subtitle')).toEqual(['Chapter 1']);
    pressKey('ArrowRight');
    fixture.detectChanges();
    expect(text('.frame-subtitle')).toEqual(['Chapter 3']);

    fixture.componentInstance.selectView('skills');
    fixture.detectChanges();
    pressKey('ArrowLeft');
    expect(fixture.componentInstance.selectedChapter()).toBe(3);
  });

  it('ignores arrow keys typed into form controls and tabs', () => {
    const tab = host.querySelector<HTMLButtonElement>('.route-tabs-tab')!;
    pressKey('ArrowRight', tab);
    fixture.detectChanges();

    expect(fixture.componentInstance.selectedChapter()).toBe(1);
  });

  it('moves to the previous and next character with the up and down arrow keys', () => {
    const router = TestBed.inject(Router);
    const navigate = spyOn(router, 'navigate').and.resolveTo(true);
    const { previous, next } = fixture.componentInstance.adjacentUnits();

    pressKey('ArrowDown');
    expect(navigate).toHaveBeenCalledWith(['/characters', routeSlug(next!.name)]);
    pressKey('ArrowUp');
    expect(navigate).toHaveBeenCalledWith(['/characters', routeSlug(previous!.name)]);
    expect(text('.character-steps a')).toEqual([`‹ ${previous!.name}`, `${next!.name} ›`]);
  });

  it('switches to the chosen route, starting at its first chapter', () => {
    host.querySelectorAll<HTMLButtonElement>('.route-tabs-tab')[1].click();
    fixture.detectChanges();

    expect(text('.frame-subtitle')).toEqual(['Chapter 2']);
    expect(text('.route-status .tag')).toEqual(['Not recruitable']);
    expect(host.querySelector('.route-status-requirement')).toBeNull();
    expect(host.querySelector('.route-conditions')).toBeNull();
    expect(Array.from(host.querySelectorAll<HTMLButtonElement>('.frame-step')).every((button) => button.disabled)).toBeTrue();
  });

  it('works out Mov from the class, Bld from Str, basic stats from unit plus class, and growths on demand', () => {
    const ovate = classes.find((candidate) => candidate.name === 'Ovate')!;
    const growth = sumGrowth(toGrowth(unit), toGrowth(ovate));

    expect(fact('Mov')).toBe(String(4 + ovate.bonusStats.mov));
    expect(fact('Bld')).toBe(String(Math.max(1, Math.floor((15 + ovate.bonusStats.str) / 5))));
    expect(fact('HP')).toBe(`${30 + ovate.bonusStats.hp}/ ${30 + ovate.bonusStats.hp}`);
    for (const key of STAT_KEYS.filter((key) => key !== 'hp')) {
      expect(statValue('basic-stats', STAT_LABELS[key])).toBe(String(Math.max(0, chapter(1, 'Ovate', 15).stats[key] + ovate.bonusStats[key])));
    }
    expect(stat('basic-stats', 'Cha')!.querySelector('app-stat-tooltip')!.textContent).toContain('Class -1 Minimum 0');
    expect(stat('basic-stats', 'Cha')!.querySelector('dd')!.classList.contains('stat-bonus')).toBeFalse();
    expect(skillLabels()).toEqual(
      SKILL_KEYS.filter((skill) => chapter(1, 'Ovate', 15).skillRanks[skill]).map((skill) => SKILL_LABELS[skill]),
    );
    expect(fixture.componentInstance.chapterView()!.skillRanks.map((skill) => skill.usable)).toEqual(
      SKILL_KEYS.filter((skill) => chapter(1, 'Ovate', 15).skillRanks[skill]).map((skill) => ovate.skills[skill] || skill === 'authority'),
    );

    expect(host.querySelector('.growth-stats')).toBeNull();
    host.querySelector<HTMLButtonElement>('.growth-toggle')!.click();
    fixture.detectChanges();
    expect(host.querySelector('.combat-stats')).toBeNull();
    expect(statValue('growth-stats', 'Mag')).toBe(String(growth.mag));
    expect(text('.growth-total')).toEqual([`Total ${growthTotal(growth)}`]);
    expect(text('.growth-stats dt')[0]).toBe('HP');
  });

  it('keeps identity values aligned and bonus arrows clear of adjacent facts', () => {
    document.body.appendChild(host);
    try {
      const card = host.querySelector<HTMLElement>('.sheet-page:not([inert]) .sheet-identity')!;
      const hp = card.querySelector<HTMLElement>('.fact-hp b')!;
      const mov = card.querySelector<HTMLElement>('[aria-describedby^="character-mov-"] b')!;
      const build = card.querySelector<HTMLElement>('[aria-describedby^="character-bld-"] b')!;
      const label = card.querySelector<HTMLElement>('[aria-describedby^="character-bld-"] > span')!;
      const level = card.querySelector<HTMLElement>('.fact-level-value b')!;
      const portrait = card.querySelector<HTMLElement>('.sheet-portrait')!;
      hp.textContent = '105/ 105';
      build.textContent = '11';
      [hp, mov, build].forEach((value) => value.classList.add('stat-bonus'));
      const arrowRight = (element: HTMLElement) => {
        const arrow = getComputedStyle(element, '::after');
        return element.getBoundingClientRect().left + parseFloat(arrow.left) + parseFloat(arrow.width);
      };
      for (const width of [229, 260, 320, 400]) {
        card.style.width = `${width}px`;
        expect(Math.abs(level.getBoundingClientRect().right - mov.getBoundingClientRect().right))
          .withContext(`${width}px alignment`).toBeLessThan(1);
        expect(label.getBoundingClientRect().left - arrowRight(mov))
          .withContext(`${width}px Mov`).toBeGreaterThan(4);
        expect(portrait.getBoundingClientRect().left - arrowRight(build))
          .withContext(`${width}px Bld`).toBeGreaterThan(4);
        expect(build.getBoundingClientRect().left - label.getBoundingClientRect().right)
          .withContext(`${width}px Bld label`).toBeGreaterThan(4);
        expect(portrait.getBoundingClientRect().right).withContext(`${width}px card`)
          .toBeLessThanOrEqual(card.getBoundingClientRect().right + 1);
      }
    } finally {
      host.remove();
    }
  });

  it('lays basic stats out Str-Dex left and Def-Cha right', () => {
    const rows = Array.from(host.querySelectorAll<HTMLElement>('.basic-stats > div'));
    const left = Math.min(...rows.map((row) => row.getBoundingClientRect().left));
    const column = (side: 'left' | 'right') => rows
      .filter((row) => (row.getBoundingClientRect().left === left) === (side === 'left'))
      .map((row) => row.querySelector('dt')!.textContent!.trim());

    expect(column('left')).toEqual(['Str', 'Mag', 'Spd', 'Dex']);
    expect(column('right')).toEqual(['Def', 'Res', 'Lck', 'Cha']);
  });

  it('keeps class-only recruitment bonuses unhighlighted with a base/class/modifier breakdown', () => {
    const mag = stat('basic-stats', 'Mag')!;
    const bonus = classes.find((candidate) => candidate.name === 'Ovate')!.bonusStats.mag;

    expect(mag.querySelector('app-stat-tooltip')!.textContent).toContain(`Base Value 0 Class +${bonus}`);
    expect(mag.querySelector('dd')!.classList.contains('stat-bonus')).toBeFalse();
  });

  it('updates class bonuses and highlights usable skills while keeping all ranks when the chapter changes', () => {
    recruitment!.routes = [route('Prologue', [chapter(1, 'Gladiator', 9), chapter(3, 'Noble/Commoner', 9)])];
    remount();

    expect(fact('HP')).toBe('31/ 31');
    expect(statValue('basic-stats', 'Str')).toBe('10');
    expect(fact('Bld')).toBe('2');
    expect(skillLabels()).toEqual(['Sword', 'Axe', 'Black Magic', 'White Magic', 'Authority', 'Infantry']);
    expect(skillLabels('.skill-rank--usable')).toEqual(['Sword', 'Axe', 'Authority', 'Infantry']);

    fixture.componentInstance.stepChapter(1);
    fixture.detectChanges();

    expect(fact('HP')).toBe('30/ 30');
    expect(statValue('basic-stats', 'Str')).toBe('9');
    expect(fact('Bld')).toBe('1');
    expect(skillLabels('.skill-rank--usable')).toEqual(['Sword', 'Axe', 'Black Magic', 'White Magic', 'Authority', 'Infantry']);
    expect(recruitment!.routes[0].chapters[0].stats.str).toBe(9);
  });

  it('keeps the class Authority flag for mounted classes', () => {
    const mountedClasses = classes.filter((candidate) => ['Light Cavalry', 'Bow Knight'].includes(candidate.name));
    recruitment!.routes = [route('Prologue', mountedClasses.map((candidate, index) => chapter(index + 1, candidate.name, 9)))];
    remount();

    for (const [index, unitClass] of mountedClasses.entries()) {
      fixture.componentInstance.selectedChapter.set(index + 1);
      fixture.detectChanges();

      expect(fixture.componentInstance.chapterView()!.skillRanks.find((skill) => skill.label === 'Authority')!.usable)
        .toBe(unitClass.skills.authority);
    }
  });

  it('fits all twelve skill ranks into two rows of icon tiles', () => {
    recruitment!.routes = [route('Prologue', [{
      ...chapter(1, 'Ovate', 15),
      skillRanks: Object.fromEntries(SKILL_KEYS.map((skill) => [skill, 'E'])),
    }])];
    remount();

    const tiles = Array.from(host.querySelectorAll<HTMLElement>('.skill-rank'));
    expect(tiles.length).toBe(12);
    expect(new Set(tiles.map((tile) => Math.round(tile.getBoundingClientRect().top))).size).toBe(2);
    expect(tiles[0].getAttribute('title')).toBe('Sword');
  });

  it("colors each Skill Lv icon by the character's preference: good gold, neutral black, bad silver", () => {
    const component = fixture.componentInstance;

    expect(component.unit()!.skillPreference.sword).toBe('neutral');
    expect(host.querySelector<HTMLImageElement>('.skill-rank-icon')!.getAttribute('src')).toBe(skillIconUrl('sword'));
    expect(component.skillIcon('axe', 'good')).toBe('icons/skills/gold/axe.svg');
    expect(component.skillIcon('axe', 'neutral')).toBe('icons/skills/black/axe.svg');
    expect(component.skillIcon('axe', 'bad')).toBe('icons/skills/silver/axe.svg');
  });

  it('has one preference entry per character, with every skill set to good, neutral or bad', () => {
    const preferences = skillPreferenceData as Record<string, Record<string, string>>;

    expect(Object.keys(preferences).sort()).toEqual([...new Set(units.map((candidate) => characterKey(candidate.name)))].sort());
    for (const preference of Object.values(preferences)) {
      expect(Object.keys(preference)).toEqual([...SKILL_KEYS]);
      for (const value of Object.values(preference)) {
        expect(['good', 'neutral', 'bad']).toContain(value);
      }
    }
  });

  it('gives unit variants the preferences written for their character', () => {
    let all: Unit[] = [];
    TestBed.inject(GrowthDataService).getUnits().subscribe((loaded) => (all = loaded));
    const preferenceOf = (name: string) => all.find((candidate) => candidate.name === name)!.skillPreference;

    expect(preferenceOf('Mu*')).toEqual(preferenceOf('Mu'));
    expect(preferenceOf('Eshmel (M)')).toEqual(preferenceOf('Eshmel (F)'));
    expect(preferenceOf('Eshmel (M)')).toEqual((skillPreferenceData as Record<string, Unit['skillPreference']>)['Eshmel']);
  });

  it('equips the first usable weapon, lists carried items as cards, and works out combat stats from it', () => {
    recruitment = { ...recruitment!, routes: new RecruitmentDataService().forUnit('Cai')!.routes };
    remount();

    const equipped = host.querySelectorAll('.inventory-column .sheet-item')[0];
    expect(equipped.querySelector('.equipment-name-text')!.textContent).toBe('Wooden Spear');
    expect(equipped.querySelector('.equipped-mark')).not.toBeNull();
    const items = Array.from(host.querySelectorAll('.inventory-column .sheet-item')).slice(1);
    expect(items.map((item) => item.querySelector('.equipment-name-text')!.textContent)).toEqual(['Wooden Spear']);
    expect(host.querySelectorAll('.sheet-page:not([inert]) .inventory-column > .sheet-row > .empty-box').length).toBe(5);

    const card = items[0].querySelector('app-item-card')!;
    expect(card.querySelector<HTMLInputElement>('input')).toBeNull();
    expect(card.querySelector<HTMLImageElement>('summary img')!.alt).toBe('Spear');
    expect(card.querySelector('.equipment-durability')!.textContent).toBe('10/10');
    expect(card.querySelector('details')!.open).toBeFalse();
    card.querySelector('summary')!.click();
    fixture.detectChanges();
    expect(card.querySelector('details')!.open).toBeTrue();

    const str = Number(statValue('basic-stats', 'Str'));
    expect(statValue('combat-stats', 'Phys')).toBe(String(str + 3));
    expect(statValue('combat-stats', 'Rng')).toBe('1');
    const statSum = ['Str', 'Mag', 'Dex', 'Spd', 'Def', 'Res', 'Lck', 'Cha']
      .reduce((sum, label) => sum + Number(statValue('basic-stats', label)), 0);
    expect(text('.identity-column .column-label b')).toEqual([String(statSum)]);
  });

  it('keeps every sheet row the same height and opens details over the rows below', () => {
    recruitment = { ...recruitment!, routes: new RecruitmentDataService().forUnit('Cai')!.routes };
    remount();
    const rows = () => Array.from(host.querySelectorAll<HTMLElement>('.sheet-grid .sheet-row'));
    const heights = () => new Set(rows().map((row) => Math.round(row.getBoundingClientRect().height)));
    const tops = () => rows().map((row) => Math.round(row.getBoundingClientRect().top));
    const before = tops();
    expect(heights().size).toBe(1);

    host.querySelector<HTMLElement>('.inventory-column .sheet-item summary')!.click();
    host.querySelector<HTMLElement>('.ability-column details summary')!.click();
    fixture.detectChanges();

    expect(tops()).toEqual(before);
    expect(heights().size).toBe(1);
    const details = host.querySelector<HTMLElement>('.inventory-column .sheet-item .equipment-details')!.getBoundingClientRect();
    const nextRow = host.querySelectorAll<HTMLElement>('.inventory-column .sheet-row')[1].getBoundingClientRect();
    expect(details.height).toBeGreaterThan(0);
    expect(details.top).toBeLessThan(nextRow.bottom);
    expect(getComputedStyle(host.querySelector('.ability-column .sheet-popover')!).position).toBe('absolute');
  });

  it('shows unarmed combat stats when nothing is equipped', () => {
    expect(host.querySelector('.inventory-column .sheet-item')).toBeNull();
    expect(statValue('combat-stats', 'Atk')).toBe('--');
    expect(statValue('combat-stats', 'Hit')).toBe('--');
    expect(statValue('combat-stats', 'Rng')).toBe('--');
  });

  it('lists combat arts with type icons and costs, and magic with remaining uses, on the C.Arts/Magic page', () => {
    recruitment = { ...recruitment!, routes: new RecruitmentDataService().forUnit('Cai')!.routes };
    remount();
    expect(text('.sheet-pager-label')).toEqual(['Stats']);
    host.querySelectorAll<HTMLButtonElement>('.sheet-pager-step')[1].click();
    fixture.detectChanges();

    expect(text('.sheet-pager-label')).toEqual(['C.Arts/Magic']);
    expect(headings('identity-column')).toEqual(['Combat Arts']);
    const art = host.querySelector('.combat-arts-list app-ability-card')!;
    expect(art.querySelector('.ability-heading-name')!.textContent!.trim()).toBe('Tempest Spear');
    expect(art.querySelector('.ability-cost')!.textContent!.trim()).toBe('Cost 2');
    expect(art.querySelector('img')!.getAttribute('src')).toBe('icons/combat-arts/spear.png');
    expect(art.querySelector('details')!.open).toBeFalse();
    expect(Array.from(art.querySelectorAll('.ability-card-stats dt'), (label) => label.textContent!.trim()))
      .toEqual(['Mt', 'Hit', 'Crit', 'Rng']);
    expect(host.querySelectorAll('.combat-arts-list > .sheet-row .empty-box').length).toBe(2);
    expect(headings('inventory-column')).toEqual(['Attack Magic', 'Assist Magic']);
    expect(text('.inventory-column > .sheet-row')).toEqual(['None', 'None']);
    expect(host.querySelector('.sheet-page:not([inert]) .ability-column')!.classList.contains('sheet-column--empty')).toBeTrue();
  });

  it('fills five combat-art rows before starting a second column', () => {
    const entries = ['Curved Shot', 'Encloser', 'Wrath Strike', 'Haze Slice', 'Rend Armor', 'Gale Blow']
      .map((name) => ({ name, description: '', values: {} }));
    recruitment = { ...recruitment!, routes: [route('Prologue', [{
      ...chapter(1, 'Ovate', 15), inventory: [{ label: 'Combat Arts', columns: [], entries }],
    }])] };
    remount();
    document.body.appendChild(host);
    try {
      host.querySelectorAll<HTMLButtonElement>('.sheet-pager-step')[1].click();
      fixture.detectChanges();
      const slots = Array.from(host.querySelector<HTMLElement>('.combat-arts-list')!.children)
        .map((child) => child.getBoundingClientRect());
      expect(slots.length).toBe(6);
      for (let index = 1; index < 5; index++) {
        expect(slots[index].left).toBeCloseTo(slots[0].left, 0);
        expect(slots[index].top).toBeGreaterThan(slots[index - 1].top);
      }
      expect(slots[5].left).toBeGreaterThan(slots[0].left);
      expect(slots[5].top).toBeCloseTo(slots[0].top, 0);
    } finally {
      host.remove();
    }
  });

  it('keeps the desktop pager in place across sheet pages and makes inactive pages inaccessible', () => {
    recruitment = { ...recruitment!, blaze: new RecruitmentDataService().forUnit('Cai')!.blaze };
    remount();
    document.body.appendChild(host);
    try {
      for (const width of [320, 1000]) {
        host.style.width = `${width}px`;
        const pager = host.querySelector<HTMLElement>('.sheet-pager')!;
        const initialTop = pager.getBoundingClientRect().top;
        const initialHeight = host.querySelector<HTMLElement>('.sheet-pages')!.getBoundingClientRect().height;
        for (const label of ['C.Arts/Magic', 'Unique Abilities', 'Stats']) {
          showPage(label);
          expect(pager.getBoundingClientRect().top).withContext(`${width}px ${label}`).toBeCloseTo(initialTop, 1);
          expect(host.querySelector<HTMLElement>('.sheet-pages')!.getBoundingClientRect().height)
            .withContext(`${width}px ${label}`).toBeCloseTo(initialHeight, 1);
          const pages = Array.from(host.querySelectorAll<HTMLElement>('.sheet-page'));
          expect(pages.filter((page) => !page.hasAttribute('inert')).length).toBe(1);
          for (const page of pages.filter((entry) => entry.hasAttribute('inert'))) {
            expect(page.getAttribute('aria-hidden')).toBe('true');
            expect(getComputedStyle(page).visibility).toBe('hidden');
          }
        }
      }
      const ids = Array.from(host.querySelectorAll<HTMLElement>('.sheet-pages [id]'), (element) => element.id);
      expect(new Set(ids).size).toBe(ids.length);
    } finally {
      host.remove();
    }
  });

  it('fits each mobile page to its content while keeping the page switcher accessible', () => {
    recruitment = { ...recruitment!, blaze: new RecruitmentDataService().forUnit('Cai')!.blaze };
    remount();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;width:390px;height:600px;border:0;visibility:hidden';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      document.head.querySelectorAll('style').forEach((style) => doc.head.appendChild(style.cloneNode(true)));
      const main = doc.createElement('main');
      main.style.cssText = 'height:600px;overflow:auto';
      doc.body.style.margin = '0';
      doc.body.appendChild(main);
      main.appendChild(host);
      fixture.detectChanges();

      const pager = host.querySelector<HTMLElement>('.sheet-pager')!;
      const bottom = () => pager.getBoundingClientRect().bottom;
      const scrollBottom = () => main.getBoundingClientRect().top + main.clientHeight;
      const sheetHeight = () => host.querySelector<HTMLElement>('.sheet-pages')!.getBoundingClientRect().height;
      const visiblePageHeight = () => host.querySelector<HTMLElement>('.sheet-page:not([inert])')!.getBoundingClientRect().height;
      const statsHeight = sheetHeight();
      expect(statsHeight).toBeCloseTo(visiblePageHeight(), 0);
      expect(frame.contentWindow!.getComputedStyle(pager).position).toBe('sticky');
      expect(bottom()).toBeCloseTo(scrollBottom(), 0);
      main.scrollTop = 250;
      expect(main.scrollTop).toBeGreaterThan(0);
      expect(bottom()).toBeCloseTo(scrollBottom(), 0);
      const previousScrollTop = main.scrollTop;
      showPage('C.Arts/Magic');
      expect(main.scrollTop).toBe(Math.min(previousScrollTop, main.scrollHeight - main.clientHeight));
      expect(bottom()).toBeLessThanOrEqual(scrollBottom() + 1);
      expect(pager.getBoundingClientRect().top).toBeGreaterThanOrEqual(main.getBoundingClientRect().top);
      expect(host.querySelector('.sheet-pager-label')!.textContent!.trim()).toBe('C.Arts/Magic');
      expect(sheetHeight()).toBeCloseTo(visiblePageHeight(), 0);
      expect(sheetHeight()).toBeLessThan(statsHeight);
      expect(Array.from(host.querySelectorAll<HTMLElement>('.sheet-page[inert]'))
        .every((page) => frame.contentWindow!.getComputedStyle(page).display === 'none')).toBeTrue();
      expect(host.querySelector<HTMLElement>('.sheet-pager-step')!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);

      showPage('Unique Abilities');
      expect(sheetHeight()).toBeCloseTo(visiblePageHeight(), 0);
      frame.style.width = '1000px';
      expect(frame.contentWindow!.getComputedStyle(pager).position).not.toBe('sticky');
      expect(host.querySelectorAll<HTMLElement>('.sheet-page[inert]')[0].getBoundingClientRect().height)
        .toBeCloseTo(sheetHeight(), 0);
    } finally {
      frame.remove();
    }
  });

  it('keeps a focused mobile stat tooltip above the sticky pager', () => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;width:390px;height:600px;border:0;opacity:0';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      document.head.querySelectorAll('style').forEach((style) => doc.head.appendChild(style.cloneNode(true)));
      const main = doc.createElement('main');
      main.style.cssText = 'height:600px;overflow:auto';
      doc.body.style.margin = '0';
      doc.body.appendChild(main);
      main.appendChild(host);
      fixture.detectChanges();

      const trigger = host.querySelector<HTMLElement>('[aria-describedby="character-basic-dex"]')!;
      const tooltip = trigger.querySelector<HTMLElement>('app-stat-tooltip')!;
      const pager = host.querySelector<HTMLElement>('.sheet-pager')!;
      main.scrollTop += trigger.getBoundingClientRect().top - pager.getBoundingClientRect().top - 25;
      trigger.focus();
      const tip = tooltip.getBoundingClientRect();
      const target = trigger.getBoundingClientRect();
      const footer = pager.getBoundingClientRect();
      expect(tip.bottom).toBeCloseTo(target.top, 0);
      expect(tip.bottom).toBeGreaterThan(footer.top);
      expect(frame.contentWindow!.getComputedStyle(tooltip).visibility).toBe('visible');
      tooltip.style.pointerEvents = 'auto';
      const x = (tip.left + tip.right) / 2;
      const y = Math.max(tip.top, footer.top) + 1;
      expect(doc.elementFromPoint(x, y)?.closest('app-stat-tooltip')).toBe(tooltip);
    } finally {
      frame.remove();
    }
  });

  it('only pages to Unique Abilities for Blaze characters, wrapping around the pager', () => {
    expect(text('.sheet-pager-dot').length).toBe(3);
    expect(Array.from(host.querySelectorAll('.sheet-pager-dot'), (dot) => dot.getAttribute('aria-label')))
      .toEqual(['Stats', 'C.Arts/Magic', 'Class']);
    host.querySelectorAll<HTMLButtonElement>('.sheet-pager-step')[0].click();
    fixture.detectChanges();
    expect(text('.sheet-pager-label')).toEqual(['Class']);
  });

  it("shows Cai's Blaze on the Unique Abilities page with type icons, collapsible arts, and the Red Jewel source", () => {
    recruitment = { ...recruitment!, blaze: new RecruitmentDataService().forUnit('Cai')!.blaze };
    remount();
    showPage('Unique Abilities');

    expect(headings('identity-column')).toEqual(['Blaze Type', 'Blaze Ability']);
    expect(text('.identity-column .feature-name')).toEqual(['Underworld', 'Control']);
    for (const icon of Array.from(host.querySelectorAll('.sheet-page:not([inert]) :is(.identity-column .feature-row, .inventory-column .stat-with-popover) img'))) {
      expect(icon.getAttribute('src')).toBe('icons/blaze/underworld.png');
    }
    expect(headings('inventory-column')).toEqual(['Blaze Arts', 'Manage Blaze']);
    expect(text('.inventory-column .sheet-detail-name')).toEqual(['Underworld Calm']);
    const manageTooltip = host.querySelector<HTMLElement>('#character-manage-blaze')!;
    expect(manageTooltip.getAttribute('role')).toBe('tooltip');
    expect(manageTooltip.textContent!.trim()).toBe('Reverts Blaze Gauge to 0.');
    expect(getComputedStyle(manageTooltip).visibility).toBe('hidden');
    document.body.appendChild(host);
    const uninstall = installTooltipDismissal(document);
    try {
      manageTooltip.parentElement!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
      expect(manageTooltip.matches(':popover-open')).toBeTrue();
    } finally {
      uninstall();
      host.remove();
    }
    const artList = host.querySelector('.sheet-page:not([inert]) .blaze-arts-list')!;
    expect(artList.nextElementSibling!.textContent).toContain('Manage Blaze');

    const arts = Array.from(host.querySelectorAll('.blaze-arts-list app-ability-card'));
    expect(arts.length).toBe(3);
    for (const art of arts) expect(art.querySelector('img')?.getAttribute('src')).toBe('icons/blaze/underworld.png');
    expect(arts.map((art) => art.querySelector('.ability-cost')!.textContent!.trim())).toEqual(['7', '10', '10']);
    expect(arts[0].querySelector('details')!.open).toBeFalse();
    expect(arts[0].querySelector('.ability-effectiveness')).toBeNull();
    expect(text('.inventory-column .sheet-heading .column-label')).toEqual(['HP Cost']);

    expect(text('#blaze-source-title')).toEqual(['Source']);
    expect(text('.ability-column .feature-name')).toEqual(['Red Jewel']);
    expect(text('.ability-column .feature-description')[0]).toContain('Grants Mag+3');
    expect(host.querySelector('.ability-column .feature-row img')!.getAttribute('src')).toBe('icons/blaze/red-jewel.png');
    expect(host.querySelector('.source-art img')!.getAttribute('src')).toBe('icons/blaze/red-jewel.png');
  });

  it('updates Underworld HP costs for each recruitment chapter and retains percentages if HP is unknown', () => {
    const first = chapter(1, 'Ovate', 15);
    first.stats.hp = 31;
    const second = chapter(3, 'Noble/Commoner', 6);
    second.stats.hp = 40;
    const unknown = chapter(4, 'Ovate', 6);
    unknown.stats.hp = 0;
    recruitment = {
      ...recruitment!,
      blaze: new RecruitmentDataService().forUnit('Cai')!.blaze,
      routes: [route('Prologue', [first, second, unknown])],
    };
    remount();
    showPage('Unique Abilities');
    const costs = () => text('.blaze-arts-list .ability-cost');
    expect(fixture.componentInstance.chapterView()!.hp).toBe(32);
    expect(costs()).toEqual(['7', '10', '10']);
    fixture.componentInstance.stepChapter(1);
    fixture.detectChanges();
    expect(costs()).toEqual(['8', '12', '12']);
    fixture.componentInstance.stepChapter(1);
    fixture.detectChanges();
    expect(costs()).toEqual(['20%', '30%', '30%']);
  });

  it('opens Blaze arts to show combat-art style stats, with effectiveness and HP cost in the collapsed heading', () => {
    recruitment = {
      ...recruitment!,
      blaze: {
        type: { name: 'Celestial Wells', description: 'Gauge grows when attacking.' },
        ability: { name: 'Grasp Truths', description: 'Allows use of Blaze Arts.' },
        arts: [{
          name: 'Purifying Flash+',
          description: 'Effective vs. undead.',
          atk: '25', damageType: 'Phys', hit: '100', crit: '0', range: '0-3',
          blazeCost: '2', hpCost: '30%', levelGained: '--', effectiveType: ['Undead', 'ExtraUndead'], req: '3 Bars',
        }],
        manage: null,
        source: null,
      },
    };
    remount();
    showPage('Unique Abilities');

    const details = host.querySelector<HTMLDetailsElement>('.blaze-arts-list details')!;
    const summary = details.querySelector('summary')!;
    const badges = Array.from(summary.querySelectorAll<HTMLElement>('.effectiveness-badge'));
    expect(details.open).toBeFalse();
    expect(badges.map((badge) => badge.querySelector('img')!.getAttribute('src')))
      .toEqual(['icons/effective/effective_undead.png', 'icons/effective/extra_effective_undead.png']);
    expect(summary.querySelector('.ability-cost')!.textContent!.trim()).toBe('10');
    expect(summary.querySelector('.ability-heading-name')!.getBoundingClientRect().right)
      .toBeLessThanOrEqual(badges[0].getBoundingClientRect().left);

    summary.click();
    fixture.detectChanges();
    const columns = details.querySelectorAll('.ability-card-stats');
    const values = (column: Element) => Array.from(column.querySelectorAll('div:not([aria-hidden])'), (row) =>
      [row.querySelector('dt')!.textContent!.trim(), row.querySelector('dd')!.textContent!.trim()]);
    expect(values(columns[0])).toEqual([['Phys', '25'], ['Hit', '100'], ['Crit', '0'], ['Rng', '0-3']]);
    expect(values(columns[1])).toEqual([['Blaze', '2'], ['Req', '3 Bars']]);
    expect(host.querySelector('#blaze-source-title')).toBeNull();
  });

  it("uses the Heart Core icon for Eshmel's Blaze source", () => {
    recruitment = { ...recruitment!, blaze: new RecruitmentDataService().forUnit('Eshmel')!.blaze };
    remount();
    showPage('Unique Abilities');

    expect(text('.ability-column .feature-name')).toEqual(["Leader's Heart Core"]);
    expect(host.querySelector('.ability-column .feature-row img')!.getAttribute('src')).toBe('icons/blaze/leaders-heart-core.png');
  });

  it('shows a character without recruitment data as their base class with growth rates', () => {
    recruitment = { ...recruitment!, routes: [route('Leda', [])] };
    remount();
    const commoner = classes.find((candidate) => candidate.name === 'Noble/Commoner')!;
    const growth = sumGrowth(toGrowth(unit), toGrowth(commoner));

    expect(host.querySelector('.route-tabs')).toBeNull();
    expect(host.querySelector('.frame-step')).toBeNull();
    expect(host.querySelector('.sheet-pager')).toBeNull();
    expect(text('.sheet-notice')).toEqual(['No recruitment data yet — showing Hong Hua as a Commoner with their growth rates.']);
    expect(text('.profile-class')).toEqual(['Commoner']);
    expect([fact('HP'), fact('Lv'), fact('Bld')]).toEqual(['--', '--', '--']);
    expect(fact('Mov')).toBe(String(4 + commoner.bonusStats.mov));
    expect(headings('identity-column')).toEqual(['Growth Rates']);
    expect(statValue('growth-stats', 'Mag')).toBe(String(growth.mag));
    expect(text('.growth-total')).toEqual([`Total ${growthTotal(growth)}`]);
    expect(text('.ability-column .sheet-detail-name')).toContain('Zhu Ming');
    expect(text('.inventory-column .sheet-detail-name')).toEqual(['Diadem']);
    expect(host.querySelector('app-class-grid [aria-label="Commoner, owned"]')).not.toBeNull();
  });

  it('omits the Bloodmark section on the fallback sheet when there are no bloodmarks', () => {
    recruitment = { ...recruitment!, bloodmark: null, bloodmarks: [], routes: [route('Leda', [])] };
    remount();

    expect(host.querySelector('#bloodmark-title')).toBeNull();
    expect(host.querySelector('.inventory-column .empty-box')).toBeNull();
    expect(text('.ability-column .sheet-detail-name')).toContain('Zhu Ming');
  });
});

describe("CharacterPageComponent Mu's recruitment", () => {
  const mu = units.find((candidate) => candidate.name === 'Mu')!;
  const muStar = units.find((candidate) => candidate.name === 'Mu*')!;

  const open = (unitName: string, growth = false) => {
    const id = units.find((candidate) => candidate.name === unitName)!.id;

    TestBed.configureTestingModule({
      imports: [CharacterPageComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: String(id) })) } },
      ],
    });
    const fixture = TestBed.createComponent(CharacterPageComponent);
    const host = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    if (growth) {
      host.querySelector<HTMLButtonElement>('.growth-toggle')!.click();
      fixture.detectChanges();
    }

    const growthRow = (label: string) =>
      Array.from(host.querySelectorAll<HTMLElement>('.growth-stats > div')).find(
        (row) => row.querySelector('dt')!.textContent!.trim() === label,
      )!;

    return { fixture, host, growthRow };
  };

  for (const name of ['Mu', 'Mu*']) {
    it(`skips Mu* when navigating forward from ${name}`, () => {
      const { fixture, host } = open(name);
      TestBed.inject(SpoilerService).setAllHidden(false);
      fixture.detectChanges();
      const page = fixture.componentInstance;
      expect(page.adjacentUnits().previous?.name).toBe('Mikaela');
      expect(page.adjacentUnits().next?.name).toBe('Myson');
      const next = host.querySelector<HTMLAnchorElement>('.character-steps-next')!;
      expect(next.textContent!.trim()).toBe('Myson ›');
      expect(next.getAttribute('href')).toBe('/characters/myson');
      const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
      page.stepCharacter(1);
      expect(navigate).toHaveBeenCalledWith(['/characters', 'myson']);
    });
  }

  it('skips Mu* when navigating backward to Mu', () => {
    const { fixture } = open('Myson');
    TestBed.inject(SpoilerService).setAllHidden(false);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    expect(page.adjacentUnits().previous?.name).toBe('Mu');
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    page.stepCharacter(-1);
    expect(navigate).toHaveBeenCalledWith(['/characters', 'mu']);
  });

  for (const name of ['Mu', 'Mu*']) {
    it(`loads Mu.json for ${name}`, () => {
      const { fixture } = open(name);

      expect(fixture.componentInstance.recruitment()?.unitName).toBe('Mu');
      expect(fixture.componentInstance.chapter()?.className).toBe('Noble/Commoner');
    });

    it(`shows Mu*'s growth rates for ${name}, with Mu's base plus the bonus on hover`, () => {
      const { growthRow } = open(name, true);
      const noble = classes.find((candidate) => candidate.name === 'Noble/Commoner')!;
      const hp = growthRow('HP');

      expect(hp.querySelector('dd')!.textContent!.trim()).toBe(String(muStar.hp + noble.hp));
      expect(hp.querySelector('app-stat-tooltip')!.textContent).toContain(`Base Value ${mu.hp}%`);
      expect(hp.querySelector('app-stat-tooltip')!.textContent).toContain(`Modifier +${muStar.hp - mu.hp}%`);
      for (const stat of STAT_KEYS) {
        const value = growthRow(STAT_LABELS[stat]).querySelector('dd')!;
        expect(value.classList.contains('stat-bonus')).toBeTrue();
        expect(getComputedStyle(value).color).toBe('rgb(240, 192, 74)');
      }
    });
  }

  it('gives every stat the same +20 bonus over Mu', () => {
    expect(STAT_KEYS.map((stat) => muStar[stat] - mu[stat])).toEqual(STAT_KEYS.map(() => 20));
  });

  it('omits the Bloodmark section when the file has none', () => {
    const { host } = open('Mu');

    expect(host.querySelector('#bloodmark-title')).toBeNull();
  });

  it("leaves other characters' growths without a breakdown", () => {
    const { host } = open('Hong Hua', true);

    expect(host.querySelector('.growth-stats > div[title]')).toBeNull();
    expect(host.querySelector('.growth-stats .stat-bonus')).toBeNull();
  });
});

describe('CharacterPageComponent Blaze stat modifiers', () => {
  it('includes Cai’s Mag+3 in every recruitment chapter', () => {
    const cai = units.find((unit) => unit.name === 'Cai')!;
    TestBed.configureTestingModule({
      imports: [CharacterPageComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: String(cai.id) })) } },
      ],
    });
    const fixture = TestBed.createComponent(CharacterPageComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    for (const route of component.routes()) {
      component.activeRouteKey.set(route.key);
      for (const chapter of route.chapters) {
        component.selectedChapter.set(chapter.chapter);
        const view = component.chapterView()!;
        const mag = view.stats.find((stat) => stat.label === 'Mag')!;
        const bonus = Math.min(view.unitClass?.bonusStats.mag ?? 0, 99 - chapter.stats.mag);
        const modifier = Number(mag.value) - chapter.stats.mag - bonus;
        expect(modifier).toBeGreaterThanOrEqual(3);
        expect(mag.title).toBe(`Base Value ${chapter.stats.mag}; Class +${bonus}; Assigned +0; Modifier +${modifier}`);
        expect(mag.boosted).toBeTrue();
      }
    }
  });
});
