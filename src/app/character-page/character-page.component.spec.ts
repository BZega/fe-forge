import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import unitClassData from '../data/unit-classes.json';
import unitData from '../data/units.json';
import skillPreferenceData from '../data/unit-skill-preferences.json';
import skillAbilityData from '../data/skill-abilities.json';
import { characterKey, growthTotal, SKILL_KEYS, SKILL_LABELS, STAT_KEYS, STAT_LABELS, sumGrowth, toGrowth, Unit, UnitClass } from '../models/growth.models';
import { RecruitmentChapter, RecruitmentRoute, UnitRecruitment } from '../models/recruitment.models';
import { GrowthDataService } from '../services/growth-data.service';
import { RecruitmentDataService } from '../services/recruitment-data.service';
import { CharacterPageComponent } from './character-page.component';
import { skillSpellDescription } from '../skill-matrix/skill-matrix.component';
import { skillIconUrl } from '../icon-links';
import { SkillMatrixComponent } from '../skill-matrix/skill-matrix.component';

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

describe('CharacterPageComponent recruitment', () => {
  let fixture: ComponentFixture<CharacterPageComponent>;
  let host: HTMLElement;
  let recruitment: UnitRecruitment | null;

  const unit = units.find((candidate) => candidate.name === 'Hong Hua')!;
  const text = (selector: string) =>
    Array.from(host.querySelectorAll<HTMLElement>(selector)).map((element) => element.textContent!.replace(/\s+/g, ' ').trim());
  const pill = (section: string, label: string) =>
    Array.from(host.querySelectorAll<HTMLElement>(`section[aria-labelledby="${section}"] :is(.stat-row, .skill-rank)`))
      .find((item) => item.querySelector('.stat-row-label, .skill-rank-label')!.textContent!.trim() === label)
      ?.querySelector('.stat-row-value, .skill-rank-value')!.textContent!.trim();
  const skillLabels = (selector = '.skill-rank') => text(`section[aria-labelledby="ranks-title"] ${selector} .skill-rank-label`);
  const openRecruitment = () => {
    Array.from(host.querySelectorAll<HTMLButtonElement>('.tabs-tab'))
      .find((tab) => tab.textContent!.includes('Recruitment'))!
      .click();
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
    fixture = TestBed.createComponent(CharacterPageComponent);
    host = fixture.nativeElement;
    fixture.detectChanges();
  });

  it('shows shared skill abilities, character unlocks, and item descriptions on the Skill tab', async () => {
    fixture.componentInstance.selectTab('skill');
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

    const tabs = matrix.componentInstance.tabs;
    const allowed = {
      Klapka: ['spear', 'whiteMagic', 'infantry'],
      Tahonia: ['sword', 'axe', 'gauntlet', 'infantry'],
    };
    for (const [name, keys] of Object.entries(allowed)) {
      matrix.componentInstance.selectedTab.set('abilities');
      expect(skillKeys(name)).toEqual(jasmine.arrayContaining(keys));
      for (const tab of tabs) {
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

  it('shows the personal ability, level-up abilities and bloodmark with the name, above the tabs', () => {
    const header = host.querySelector('.page-header')!;

    expect(header.querySelector('h1')!.textContent).toContain('Hong Hua');
    expect(text('.page-header .section-title')).toEqual(['Personal Ability', 'Level-Up Personal Abilities', 'Bloodmark']);
    expect(text('.page-header .ability-name')).toEqual(['Zhu Ming', 'Amplify Magic', 'Diadem']);
    expect(text('.page-header .tag')).toEqual(['Lv 50']);
    expect(header.compareDocumentPosition(host.querySelector('.tabs')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows a tab only for routes with chapters, recruitable or not', () => {
    openRecruitment();

    expect(text('.route-tabs-tab')).toEqual(['Prologue', 'War Arc']);
    expect(text('.route-status .tag')).toEqual(['Recruitable']);
    expect(text('.route-status-requirement')).toEqual(['Give 3,000G · Support Lv 3 · Renown Lv 8']);
  });

  it('keeps class-only recruitment bonuses unhighlighted with a base/class/modifier breakdown', () => {
    openRecruitment();
    const view = fixture.componentInstance.chapterView()!;
    const mag = view.stats.find((row) => row.label === 'Mag')!;
    const bonus = classes.find((candidate) => candidate.name === 'Ovate')!.bonusStats.mag;
    expect(mag.boosted).toBeFalse();
    expect(mag.detail).toBe(`Base Value 0; Class +${bonus}; Modifier +0`);
    const row = Array.from(host.querySelectorAll<HTMLElement>('.stat-row'))
      .find((row) => row.title === mag.detail && row.querySelector('.stat-row-label')!.textContent === 'Mag')!;
    expect(row.querySelector('.stat-row-value')!.classList.contains('stat-bonus')).toBeFalse();
  });

  it('shows Blaze as a separate tab and displays art requirements and Manage Blaze when present', () => {
    recruitment = {
      ...recruitment!,
      blaze: {
        type: { name: 'Celestial Wells', description: 'Gauge grows when attacking.' },
        ability: { name: 'Grasp Truths', description: 'Allows use of Blaze Arts.' },
        arts: [
          {
            name: 'Purifying Flash+',
            description: 'Effective vs. undead.',
            atk: '25', damageType: 'Phys', hit: '100', crit: '0', range: '0-3',
            blazeCost: '2', hpCost: '30%', levelGained: '--', effectiveType: ['Undead'], req: '3 Bars',
          },
        ],
        manage: { name: 'Manage Blaze', description: 'Reverts Blaze Gauge to 0.' },
        source: null,
      },
    };

    fixture = TestBed.createComponent(CharacterPageComponent);
    host = fixture.nativeElement;
    fixture.detectChanges();

    expect(text('.tabs-tab')).toContain('Blaze');
    host.querySelector<HTMLButtonElement>('.tabs-tab[role="tab"]:last-child')!.click();
    fixture.detectChanges();

    expect(text('#blaze-type-title')).toEqual(['Celestial Wells']);
    expect(text('section[aria-labelledby="manage-blaze-title"] .ability-name')).toEqual(['Manage Blaze']);
    expect(text('.blaze-arts .inventory-item')).toEqual(['Purifying Flash+']);
    expect(text('.blaze-arts .inventory-stat')).toContain('Req 3 Bars');
  });

  it("offers the route's chapters and shows the chosen one", () => {
    openRecruitment();

    expect(text('.chapter-picker option')).toEqual(['Chapter 1', 'Chapter 3']);
    expect([...text('.profile-class'), pill('stats-title', 'Lv')]).toEqual(['Ovate', '21']);

    const select = host.querySelector<HTMLSelectElement>('.chapter-picker select')!;
    select.value = '3';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect([...text('.profile-class'), pill('stats-title', 'Lv')]).toEqual(['Commoner', '23']);
  });

  it('switches to the chosen route, starting at its first chapter', () => {
    openRecruitment();
    host.querySelectorAll<HTMLButtonElement>('.route-tabs-tab')[1].click();
    fixture.detectChanges();

    expect(text('.chapter-picker option')).toEqual(['Chapter 2']);
    expect(text('.route-status .tag')).toEqual(['Not recruitable']);
    expect(host.querySelector('.route-status-requirement')).toBeNull();
  });

  it('works out Mov from the class, Bld from Str, and growths from unit plus class', () => {
    openRecruitment();
    const ovate = classes.find((candidate) => candidate.name === 'Ovate')!;
    const growth = sumGrowth(toGrowth(unit), toGrowth(ovate));

    expect(pill('stats-title', 'Mov')).toBe(String(4 + ovate.bonusStats.mov));
    expect(pill('stats-title', 'Bld')).toBe(String(Math.max(1, Math.floor((15 + ovate.bonusStats.str) / 5))));
    for (const stat of STAT_KEYS) {
      expect(pill('stats-title', STAT_LABELS[stat])).toBe(String(chapter(1, 'Ovate', 15).stats[stat] + ovate.bonusStats[stat]));
    }
    expect(pill('growth-title', 'Mag')).toBe(`${growth.mag}%`);
    expect(text('section[aria-labelledby="growth-title"] .section-hint')).toEqual([`Total ${growthTotal(growth)}%`]);
    expect(skillLabels()).toEqual(
      SKILL_KEYS.filter((skill) => chapter(1, 'Ovate', 15).skillRanks[skill]).map((skill) => SKILL_LABELS[skill]),
    );
    expect(fixture.componentInstance.chapterView()!.skillRanks.map((skill) => skill.usable)).toEqual(
      SKILL_KEYS.filter((skill) => chapter(1, 'Ovate', 15).skillRanks[skill]).map((skill) => ovate.skills[skill] || skill === 'authority'),
    );
    expect(text('section[aria-labelledby="equipped-title"] .ability-name')).toEqual(['Sword Lv. 2']);
  });

  it('updates class bonuses and highlights usable skills while keeping all ranks when the chapter changes', () => {
    recruitment!.routes = [route('Prologue', [chapter(1, 'Gladiator', 9), chapter(3, 'Noble/Commoner', 9)])];
    fixture = TestBed.createComponent(CharacterPageComponent);
    host = fixture.nativeElement;
    fixture.detectChanges();
    openRecruitment();

    expect(pill('stats-title', 'HP')).toBe('31');
    expect(pill('stats-title', 'Str')).toBe('10');
    expect(pill('stats-title', 'Bld')).toBe('2');
    expect(skillLabels()).toEqual(['Sword', 'Axe', 'Black Magic', 'White Magic', 'Authority', 'Infantry']);
    expect(skillLabels('.skill-rank--usable')).toEqual(['Sword', 'Axe', 'Authority', 'Infantry']);
    expect(pill('ranks-title', 'Axe')).toBe('E');

    const select = host.querySelector<HTMLSelectElement>('.chapter-picker select')!;
    select.value = '3';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(pill('stats-title', 'HP')).toBe('30');
    expect(pill('stats-title', 'Str')).toBe('9');
    expect(pill('stats-title', 'Bld')).toBe('1');
    expect(skillLabels()).toEqual(['Sword', 'Axe', 'Black Magic', 'White Magic', 'Authority', 'Infantry']);
    expect(skillLabels('.skill-rank--usable')).toEqual(['Sword', 'Axe', 'Black Magic', 'White Magic', 'Authority', 'Infantry']);
    expect(recruitment!.routes[0].chapters[0].stats.str).toBe(9);
  });

  it('keeps the class Authority flag for mounted classes', () => {
    const mountedClasses = classes.filter((candidate) => ['Light Cavalry', 'Bow Knight'].includes(candidate.name));
    recruitment!.routes = [route('Prologue', mountedClasses.map((candidate, index) => chapter(index + 1, candidate.name, 9)))];
    fixture = TestBed.createComponent(CharacterPageComponent);
    host = fixture.nativeElement;
    fixture.detectChanges();
    openRecruitment();

    for (const [index, unitClass] of mountedClasses.entries()) {
      fixture.componentInstance.selectedChapter.set(index + 1);
      fixture.detectChanges();

      expect(fixture.componentInstance.chapterView()!.skillRanks.find((skill) => skill.label === 'Authority')!.usable)
        .toBe(unitClass.skills.authority);
      expect(pill('ranks-title', 'Authority')).toBe('C');
    }
  });

  it('puts HP in the class summary and lays stats out Str-Dex left, Def-Cha right, with growth HP on its own row', () => {
    openRecruitment();
    const column = (section: Element) => {
      const rows = Array.from(section.querySelectorAll<HTMLElement>('.stat-row'));
      const left = Math.min(...rows.map((row) => row.getBoundingClientRect().left));
      const label = (row: HTMLElement) => row.querySelector('.stat-row-label')!.textContent!.trim();
      const at = (side: 'left' | 'right') => rows
        .filter((row) => !row.classList.contains('stat-row--wide'))
        .filter((row) => (row.getBoundingClientRect().left === left) === (side === 'left'))
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
        .map(label);
      return { wide: rows.filter((row) => row.classList.contains('stat-row--wide')).map(label), left: at('left'), right: at('right') };
    };

    expect(text('.profile .stat-row-label')).toEqual(['HP', 'Lv', 'Mov', 'Bld']);
    const profile = column(host.querySelector('.profile')!);
    expect(profile).toEqual({ wide: ['HP', 'Lv'], left: ['Mov'], right: ['Bld'] });
    const profileValue = (label: string) =>
      Array.from(host.querySelectorAll('.profile .stat-row'))
        .find((row) => row.querySelector('.stat-row-label')!.textContent!.trim() === label)!
        .querySelector('.stat-row-value')!.getBoundingClientRect();
    expect(profileValue('HP').right).toBeCloseTo(profileValue('Mov').right, 0);
    expect(profileValue('Lv').right).toBeCloseTo(profileValue('Mov').right, 0);
    expect(profileValue('HP').top).toBeLessThan(profileValue('Lv').top);
    expect(profileValue('Lv').top).toBeLessThan(profileValue('Mov').top);
    const stats = column(host.querySelectorAll('section[aria-labelledby="stats-title"]')[1]);
    expect(stats).toEqual({ wide: [], left: ['Str', 'Mag', 'Spd', 'Dex'], right: ['Def', 'Res', 'Lck', 'Cha'] });
    const growths = column(host.querySelector('section[aria-labelledby="growth-title"]')!);
    expect(growths).toEqual({ wide: ['HP'], left: ['Str', 'Mag', 'Spd', 'Dex'], right: ['Def', 'Res', 'Lck', 'Cha'] });
    const growthValue = (label: string) =>
      Array.from(host.querySelectorAll('section[aria-labelledby="growth-title"] .stat-row'))
        .find((row) => row.querySelector('.stat-row-label')!.textContent!.trim() === label)!
        .querySelector('.stat-row-value')!.getBoundingClientRect().right;
    expect(growthValue('HP')).toBeCloseTo(growthValue('Str'), 0);
  });

  it('fits all twelve skill ranks into two rows of icon tiles', () => {
    recruitment!.routes = [route('Prologue', [{
      ...chapter(1, 'Ovate', 15),
      skillRanks: Object.fromEntries(SKILL_KEYS.map((skill) => [skill, 'E'])),
    }])];
    fixture = TestBed.createComponent(CharacterPageComponent);
    host = fixture.nativeElement;
    fixture.detectChanges();
    openRecruitment();

    const tiles = Array.from(host.querySelectorAll<HTMLElement>('.skill-rank'));
    expect(tiles.length).toBe(12);
    expect(new Set(tiles.map((tile) => Math.round(tile.getBoundingClientRect().top))).size).toBe(2);
    expect(tiles[0].getAttribute('title')).toBe('Sword');
    expect(host.querySelector<HTMLElement>('.skill-rank-label')!.getBoundingClientRect().width).toBeLessThanOrEqual(1);
  });

  it("colors each Skill Lv icon by the character's preference: good gold, neutral black, bad silver", () => {
    openRecruitment();
    const component = fixture.componentInstance;

    expect(component.unit()!.skillPreference.sword).toBe('neutral');
    expect(host.querySelector<HTMLImageElement>('.skill-rank-icon')!.getAttribute('src')).toContain('FE18_Sword_Level_icon.png');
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

  it('stacks growths over the stat block and lists inventory above Skill Lv', () => {
    recruitment!.routes = [route('Prologue', [{
      ...chapter(1, 'Ovate', 15),
      inventory: [
        {
          label: 'Weapons',
          columns: ['Mt', 'Curse'],
          entries: [{ name: 'Iron Sword', description: 'A plain sword.', values: { Mt: '5', Curse: '' } }],
        },
        {
          label: 'Combat Arts',
          columns: ['Cost'],
          entries: [{ name: 'Tempest Spear', description: 'High Hit.', values: { Cost: '2' } }],
        },
      ],
    }])];
    fixture = TestBed.createComponent(CharacterPageComponent);
    host = fixture.nativeElement;
    fixture.detectChanges();
    openRecruitment();

    const [left, middle, right] = Array.from(host.querySelectorAll('.sheet-col'));
    expect(Array.from(left.querySelectorAll('h2')).map((h) => h.textContent!.trim())).toEqual(['Growth Rates', 'Basic Stats']);
    expect(Array.from(middle.querySelectorAll('h2')).map((h) => h.textContent!.trim())).toEqual(['Weapons', 'Skill Lv']);
    expect(Array.from(right.querySelectorAll('h2')).map((h) => h.textContent!.trim())).toEqual(['Equipped Abilities', 'Combat Arts']);
    expect(text('.inventory-item')).toEqual(['Iron Sword', 'Tempest Spear']);
    expect(text('.inventory-stat')).toEqual(['Mt 5', 'Cost 2']);
  });

  it('renders recruitment inventory as read-only item cards while retaining combat arts', () => {
    const actual = new RecruitmentDataService().forUnit('Cai')!;
    recruitment = { ...recruitment!, routes: actual.routes };
    fixture = TestBed.createComponent(CharacterPageComponent);
    host = fixture.nativeElement;
    fixture.detectChanges();
    openRecruitment();
    const card = host.querySelector('app-item-card')!;
    expect(card).not.toBeNull();
    expect(card.querySelector('.equipment-name-text')!.textContent).toBe('Wooden Spear');
    expect(card.querySelector<HTMLInputElement>('input')).toBeNull();
    expect(card.querySelector<HTMLImageElement>('summary img')!.alt).toBe('Spear');
    expect(card.querySelector('.equipment-durability')!.textContent).toBe('10/10');
    expect(card.querySelector('details')!.open).toBeFalse();
    card.querySelector('summary')!.click();
    fixture.detectChanges();
    expect(card.querySelector('details')!.open).toBeTrue();
    expect(card.textContent).toContain('Cavalry');
    expect(text('.inventory-item')).toContain('Tempest Spear');
  });

  it('says there is no recruitment data when no route has chapters', () => {
    recruitment = { ...recruitment!, routes: [route('Leda', [])] };
    fixture = TestBed.createComponent(CharacterPageComponent);
    host = fixture.nativeElement;
    fixture.detectChanges();
    openRecruitment();

    expect(host.querySelector('.route-tabs')).toBeNull();
    expect(text('.empty--boxed')).toEqual(['No recruitment data for Hong Hua yet.']);
  });
});

describe("CharacterPageComponent Mu's recruitment", () => {
  const mu = units.find((candidate) => candidate.name === 'Mu')!;
  const muStar = units.find((candidate) => candidate.name === 'Mu*')!;

  const open = (unitName: string) => {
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
    Array.from(host.querySelectorAll<HTMLButtonElement>('.tabs-tab'))
      .find((tab) => tab.textContent!.includes('Recruitment'))!
      .click();
    fixture.detectChanges();

    const growthRow = (label: string) =>
      Array.from(host.querySelectorAll<HTMLElement>('section[aria-labelledby="growth-title"] .stat-row')).find(
        (row) => row.querySelector('.stat-row-label')!.textContent!.trim() === label,
      )!;

    return { fixture, host, growthRow };
  };

  for (const name of ['Mu', 'Mu*']) {
    it(`loads Mu.json for ${name}`, () => {
      const { fixture } = open(name);

      expect(fixture.componentInstance.recruitment()?.unitName).toBe('Mu');
      expect(fixture.componentInstance.chapter()?.className).toBe('Noble/Commoner');
    });

    it(`shows Mu*'s growth rates for ${name}, with Mu's base plus the bonus on hover`, () => {
      const { growthRow } = open(name);
      const noble = classes.find((candidate) => candidate.name === 'Noble/Commoner')!;
      const hp = growthRow('HP');

      expect(hp.querySelector('.stat-row-value')!.textContent!.trim()).toBe(`${muStar.hp + noble.hp}%`);
      expect(hp.getAttribute('title')).toBe(`Base: ${mu.hp + noble.hp}% + Bonus: ${muStar.hp - mu.hp}%`);
      for (const stat of STAT_KEYS) {
        const value = growthRow(STAT_LABELS[stat]).querySelector('.stat-row-value')!;
        expect(value.classList.contains('stat-bonus')).toBeTrue();
        expect(getComputedStyle(value).color).toBe('rgb(240, 192, 74)');
        expect(getComputedStyle(value, '::after').position).toBe('absolute');
      }
    });
  }

  it('gives every stat the same +20 bonus over Mu', () => {
    expect(STAT_KEYS.map((stat) => muStar[stat] - mu[stat])).toEqual(STAT_KEYS.map(() => 20));
  });

  it("doesn't show a Bloodmark when the file has none", () => {
    const { host } = open('Mu');

    expect(Array.from(host.querySelectorAll('.page-header .section-title')).map((title) => title.textContent!.trim()))
      .not.toContain('Bloodmark');
  });

  it("leaves other characters' growths without a breakdown", () => {
    const { host } = open('Hong Hua');

    expect(host.querySelector('section[aria-labelledby="growth-title"] .stat-row[title]')).toBeNull();
    expect(host.querySelector('section[aria-labelledby="growth-title"] .stat-bonus')).toBeNull();
  });
});

describe('CharacterPageComponent Blaze stat modifiers', () => {
  it('includes Cai’s Mag+3 in every recruitment chapter and omits the redundant Blaze stat row', () => {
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
        const bonus = view.unitClass?.bonusStats.mag ?? 0;
        expect(mag.value).toBe(String(chapter.stats.mag + bonus + 3));
        expect(mag.detail).toBe(`Base Value ${chapter.stats.mag}; Class +${bonus}; Modifier +3`);
        expect(mag.boosted).toBeTrue();
      }
    }
    const host = fixture.nativeElement as HTMLElement;
    Array.from(host.querySelectorAll<HTMLButtonElement>('.tabs-tab'))
      .find((button) => button.textContent!.includes('Blaze'))!.click();
    fixture.detectChanges();
    const source = host.querySelector('section[aria-labelledby="blaze-source-title"]')!;
    expect(source.textContent).toContain('Red Jewel');
    expect(source.textContent).toContain('Grants Mag+3');
    expect(source.querySelector('.inventory-stats')).toBeNull();
  });
});
