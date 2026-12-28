import { firstValueFrom } from 'rxjs';
import { GrowthDataService } from '../services/growth-data.service';
import { personalBonusesAt } from './bonuses';
import { battleAbilityDescriptions, battleCombatStats, canEquipItem, classHistory, combatArtLimit, learnedMagic, learnedOptions, personalAbilitiesAt, skillEntryAvailable, statTotals, upgradePersonalAbilities, upgradeSkillAbilities } from './battle-loadout';
import { ITEMS } from './equipment';
import { toGrowth } from './growth.models';

describe('battle loadout rules', () => {
  const api = new GrowthDataService();

  it('unlocks and advances personal abilities at their recruitment levels without adding unselected skills', () => {
    expect(personalAbilitiesAt('Mu', 19)).toEqual([]);
    expect(personalAbilitiesAt('Mu', 20).map((ability) => ability.name)).toEqual(["Warrior's Blood"]);
    expect(personalAbilitiesAt('Mu', 34).map((ability) => ability.name)).toEqual(["Warrior's Blood"]);
    expect(personalAbilitiesAt('Mu', 35).map((ability) => ability.name)).toEqual(["Warrior's Blood+"]);
    expect(learnedOptions('Mu', 35, [], 'abilities', {}).map((ability) => ability.name)).toEqual(["Warrior's Blood+"]);
    expect(upgradePersonalAbilities('Mu', ["Warrior's Blood"], 35)).toEqual(["Warrior's Blood+"]);
    expect(upgradePersonalAbilities('Mu', [], 35)).toEqual([]);
    expect(personalAbilitiesAt('Eshmel', 44)).toEqual([]);
    expect(personalAbilitiesAt('Eshmel', 45).map((ability) => ability.name)).toEqual(['Scorching Sun']);
    expect(personalAbilitiesAt('Eshmel', 60).map((ability) => ability.name)).toEqual(['Scorching Sun+']);
    expect(personalAbilitiesAt('Cai', 35).map((ability) => ability.name)).toEqual(['Flamekeeper']);
    expect(skillEntryAvailable('Mu', "Warrior's Blood", 19, {})).toBeFalse();
    expect(skillEntryAvailable('Mu', "Warrior's Blood", 20, {})).toBeTrue();
  });

  it('advances equipped skill ability families without adding new ones or downgrading retained selections', () => {
    expect(upgradeSkillAbilities('Alexandra', ['Swords Lv. 1', 'Swords Lv. 2', 'Build'], { sword: 'B+' }))
      .toEqual(['Swords Lv. 3', 'Build']);
    expect(upgradeSkillAbilities('Alexandra', ['Swords Lv. 1'], { sword: 'S+' })).toEqual(['Swordfaire']);
    expect(upgradeSkillAbilities('Aswan', ['Attack Formation'], { authority: 'A' })).toEqual(['Attack Formation+']);
    expect(upgradeSkillAbilities('Alexandra', ['Swordfaire'], { sword: 'E' })).toEqual(['Swordfaire']);
  });

  it('caps base HP and strength before adding in-game bonuses', () => {
    const total = statTotals(toGrowth({ hp: 120, str: 99 }), toGrowth({ hp: 6, str: 10 }));
    expect(total.hp).toBe(105);
    expect(total.str).toBe(109);
  });

  it('floors final stats after class penalties and other bonuses are combined', () => {
    const base = toGrowth({ str: 1, spd: 3, res: 10 });
    const total = statTotals(base, toGrowth({ str: -5, spd: -2, res: 5 }));
    expect(total.str).toBe(0);
    expect(total.spd).toBe(1);
    expect(total.res).toBe(15);
    expect(statTotals(base, toGrowth({ str: -5 + 6 })).str).toBe(2);
    expect(statTotals(toGrowth({ str: -5 }), toGrowth({ str: 2 })).str).toBe(2);
  });

  it('calculates physical stats, equipment weight, and passive bonuses without double-counting shield stats', () => {
    const stats = { hp: 30, str: 20, mag: 15, spd: 12, dex: 11, def: 10, res: 8, lck: 6, cha: 7 };
    const abilities = battleAbilityDescriptions(['Build', 'Swords Lv. 3']);
    const result = battleCombatStats(stats, ['Iron Sword', 'Talisman Shield'], abilities, null, 4);
    expect(result).toEqual({ mystical: false, armed: true, build: 9, weight: 7, attack: 29, prt: 10, rsl: 8,
      attackSpeed: 12, hit: 106, crit: 8, avo: 17, ddg: 6, range: '1', rating: 89 });
    const burdened = battleCombatStats(stats, ['Iron Sword', 'Talisman Shield'], [], null, 4);
    expect(burdened.attackSpeed).toBe(9);
    expect(burdened.avo).toBe(9);
  });

  it('floors attack speed and avoid at zero while retaining applicable bonuses', () => {
    const stats = { ...toGrowth(null), spd: 10 };
    const heavy = battleCombatStats(stats, ['Greatsword'], [], null, 2);
    expect(heavy.attackSpeed).toBe(0);
    expect(heavy.avo).toBe(0);

    const withBonuses = battleCombatStats(stats, ['Greatsword'], [
      { description: 'Grants AS+4.' }, { description: 'Grants Avo+5.' },
    ], null, 2);
    expect(withBonuses.attackSpeed).toBe(1);
    expect(withBonuses.avo).toBe(6);

    const avoidPenalty = battleCombatStats(stats, ["Giant's Ring"], [], null, 2);
    expect(avoidPenalty.attackSpeed).toBe(10);
    expect(avoidPenalty.avo).toBe(0);
    const offsetPenalty = battleCombatStats(stats, ["Giant's Ring"], [{ description: 'Grants Avo+15.' }], null, 2);
    expect(offsetPenalty.avo).toBe(5);
  });

  it('applies Combat Basics to both hit and avoid', () => {
    const stats = { hp: 30, str: 20, mag: 15, spd: 12, dex: 11, def: 10, res: 8, lck: 6, cha: 7 };
    const result = battleCombatStats(stats, ['Iron Sword'], battleAbilityDescriptions(['Combat Basics']), null, 4);
    expect(result.hit).toBe(104);
    expect(result.avo).toBe(15);
  });

  it('applies white magic proficiency only to white magic and includes mastery Atk', () => {
    const stats = { hp: 30, str: 20, mag: 15, spd: 12, dex: 11, def: 10, res: 8, lck: 6, cha: 7 };
    const ranks = ['White Magic Lv. 1', 'White Magic Lv. 2', 'White Magic Lv. 3', 'White Magic Lv. 4', 'White Magic Lv. 5', 'White-Magic Mastery'];
    const hitBonuses = [3, 5, 5, 7, 10, 10];
    const avoBonuses = [0, 0, 5, 7, 10, 10];
    ranks.forEach((name, index) => {
      const abilities = battleAbilityDescriptions([name]);
      const whiteBase = battleCombatStats(stats, ['Seraphim'], [], null, 4);
      const white = battleCombatStats(stats, ['Seraphim'], abilities, null, 4);
      expect(white.hit! - whiteBase.hit!).withContext(name).toBe(hitBonuses[index]);
      expect(white.avo - whiteBase.avo).withContext(name).toBe(avoBonuses[index]);
      expect(white.attack).withContext(name).toBe(whiteBase.attack! + (name === 'White-Magic Mastery' ? 3 : 0));
      for (const other of ['Fire', 'Iron Sword']) {
        const baseline = battleCombatStats(stats, [other], [], null, 4);
        const result = battleCombatStats(stats, [other], abilities, null, 4);
        expect(result.hit).withContext(`${name} with ${other}`).toBe(baseline.hit);
        expect(result.avo).withContext(`${name} with ${other}`).toBe(baseline.avo);
      }
    });
  });

  it('stacks combat modifiers above ten and honors weapon conditions', async () => {
    const stats = { hp: 30, str: 20, mag: 15, spd: 12, dex: 11, def: 10, res: 8, lck: 6, cha: 7 };
    const classes = await firstValueFrom(api.getClasses());
    const infantry = classes.find((entry) => entry.skills.infantry)!;
    const abilities = battleAbilityDescriptions(['White-Magic Mastery', 'Combat Basics', 'Magic Hit +3', 'Steady Shot']);
    const baseline = battleCombatStats(stats, ['Seraphim'], [], infantry, 4);
    const result = battleCombatStats(stats, ['Seraphim'], abilities, infantry, 4);
    expect(result.hit! - baseline.hit!).toBe(21);
    expect(result.avo - baseline.avo).toBe(13);
    expect(result.attack).toBe(baseline.attack! + 3);
    const sword = battleCombatStats(stats, ['Iron Sword'], battleAbilityDescriptions(['Sword Crit +3']), infantry, 4);
    expect(sword.crit).toBe(11);
  });

  it('includes Faire and Mastery Atk only for the matching weapon or magic school', () => {
    const stats = { hp: 30, str: 20, mag: 15, spd: 12, dex: 11, def: 10, res: 8, lck: 6, cha: 7 };
    for (const [ability, weapon] of [['Swordfaire', 'Iron Sword'], ['Spearfaire', 'Iron Spear'],
      ['Axefaire', 'Iron Axe'], ['Bowfaire', 'Iron Bow'], ['Fistfaire', 'Iron Gauntlets'],
      ['Black-Magic Mastery', 'Fire'], ['White-Magic Mastery', 'Seraphim']]) {
      const base = battleCombatStats(stats, [weapon], [], null, 4);
      const boosted = battleCombatStats(stats, [weapon], battleAbilityDescriptions([ability]), null, 4);
      expect(base.armed).withContext(weapon).toBeTrue();
      expect(boosted.attack).withContext(ability).toBe(base.attack! + 3);
      const other = weapon === 'Iron Sword' ? 'Fire' : 'Iron Sword';
      const otherBase = battleCombatStats(stats, [other], [], null, 4);
      const mismatch = battleCombatStats(stats, [other], battleAbilityDescriptions([ability]), null, 4);
      expect(mismatch.attack).withContext(`${ability} with ${other}`).toBe(otherBase.attack);
    }
    const base = battleCombatStats(stats, ['Iron Sword'], [], null, 4);
    const personal = battleCombatStats(stats, ['Iron Sword'], [{ description: 'Grants Atk+3.' }], null, 4);
    expect(personal.attack).toBe(base.attack);
  });

  it('uses Mag and mystical hit for spells and magical weapons, including upgraded firearms', () => {
    const stats = { hp: 30, str: 20, mag: 15, spd: 12, dex: 11, def: 10, res: 8, lck: 6, cha: 7 };
    for (const name of ['Fire', 'Seraphim', 'Levin Sword', 'Levin Sword+3',
      'Breidablik', 'Breidablik+3', 'Salamander', 'Salamander+5', 'Zerberus', 'Zerberus+3']) {
      const weapon = ITEMS.find((item) => item.Name === name)!;
      const result = battleCombatStats(stats, [name], [{ description: 'If foe attacks first, grants Prt+7 during combat.' }], null, 4);
      expect(result.mystical).withContext(name).toBeTrue();
      expect(result.attack).withContext(name).toBe(stats.mag + Number(weapon.Mt));
      expect(result.hit).withContext(name).toBe(Number(weapon.Hit) + 8);
      expect(result.crit).toBe(Number(weapon.Crit) + 8);
      expect(result.prt).toBe(stats.def);
    }
  });

  it('keeps ordinary gauntlets physical and does not treat defensive magic-attack effects as weapons', () => {
    const stats = toGrowth({ str: 20, mag: 15, dex: 11, lck: 6 });
    const weapon = ITEMS.find((item) => item.Name === 'Iron Gauntlets')!;
    const result = battleCombatStats(stats, ['Iron Gauntlets', 'Anguish Shield', 'Spirit Gem'], [], null, 4);
    expect(result.mystical).toBeFalse();
    expect(result.attack).toBe(stats.str + Number(weapon.Mt));
    expect(result.hit).toBe(stats.dex + Number(weapon.Hit));
    const unarmed = battleCombatStats(stats, ['Anguish Shield', 'Spirit Gem'], [], null, 4);
    expect(unarmed.mystical).toBeFalse();
    expect(unarmed.armed).toBeFalse();
    expect(unarmed.attack).toBeNull();
  });

  it('applies passive shared protection, resistance, avoid and dodge bonuses', () => {
    const stats = { hp: 30, str: 20, mag: 15, spd: 12, dex: 11, def: 10, res: 8, lck: 6, cha: 7 };
    const result = battleCombatStats(stats, [], [
      { description: 'Grants Prt+2.' }, { description: 'Grants Rsl+3.' },
      { description: 'Grants Shld+5.' }, { description: 'Grants Avo+4.' }, { description: 'Grants Ddg+6.' },
    ], null, 4);
    expect([result.prt, result.rsl, result.avo, result.ddg]).toEqual([17, 16, 16, 12]);
    expect([result.armed, result.attack, result.hit, result.crit, result.range]).toEqual([false, null, null, null, '--']);
  });

  it('uses personal Build bonuses and applies weapon and class restrictions', async () => {
    const stats = { hp: 30, str: 20, mag: 15, spd: 12, dex: 11, def: 10, res: 8, lck: 6, cha: 7 };
    const personalBuild = personalBonusesAt('Goliath', 1).reduce((sum, bonus) => sum + (bonus.boosts.bld ?? 0), 0);
    expect(personalBuild).toBe(5);
    const classes = await firstValueFrom(api.getClasses());
    const infantry = classes.find((entry) => entry.skills.infantry && !entry.skills.heavyArmor)!;
    const result = battleCombatStats(stats, ['Iron Sword'], [
      ...battleAbilityDescriptions(['Build+', 'Spears Lv. 3', 'Avoid Fatality', 'Armored Leap']),
      { description: 'Grants Bld+5.', excludeBuild: true },
    ], infantry, 4 + personalBuild);
    expect(result.build).toBe(19);
    expect(result.avo).toBe(result.attackSpeed);
    expect(result.ddg).toBe(stats.lck + 10);
  });

  it('distinguishes class weapon eligibility from unrestricted equipment', async () => {
    const classes = await firstValueFrom(api.getClasses());
    const gladiator = classes.find((entry) => entry.name === 'Gladiator')!;
    expect(canEquipItem(ITEMS.find((item) => item.Name === 'Iron Sword')!, gladiator)).toBeTrue();
    expect(canEquipItem(ITEMS.find((item) => item.WeaponType === 'Spear')!, gladiator)).toBeFalse();
    const shield = ITEMS.find((item) => item.WeaponType === 'Shield')!;
    expect(canEquipItem(shield, gladiator)).toBeTrue();
  });

  it('separates learned attack and assist magic and respects each magic skill', async () => {
    const classes = await firstValueFrom(api.getClasses());
    const base = classes.find((entry) => entry.rank === 'Base')!;
    const whiteOnly = { ...base, skills: { ...base.skills, blackMagic: false, whiteMagic: true } };
    const magic = learnedMagic('Alexandra', 1, whiteOnly);
    expect(magic.find((spell) => spell.name === 'Fire')?.usable).toBeFalse();
    expect(magic.find((spell) => spell.name === 'Heal')?.attack).toBeFalse();
    expect(magic.find((spell) => spell.name === 'Seraphim')?.attack).toBeTrue();
    expect(magic.find((spell) => spell.name === 'Seraphim')?.usable).toBeTrue();
    expect(learnedMagic('Cleobulus', 1, whiteOnly).some((spell) => spell.name === 'Swarm Z')).toBeTrue();
  });

  it('includes character and previously visited class abilities and arts', async () => {
    const classes = await firstValueFrom(api.getClasses());
    const visited = classHistory(classes, [{ className: 'Commoner' }, { className: 'Gladiator' }], 'Myrmidon');
    expect(visited.map((entry) => entry.name)).toContain('Gladiator');
    expect(learnedOptions('Alexandra', 10, visited, 'arts').some((entry) => entry.name === 'Haze Slice')).toBeTrue();
    const abilities = learnedOptions('Alexandra', 10, visited, 'abilities').map((entry) => entry.name);
    expect(abilities).toContain('Attack Basics');
    expect(abilities).toContain('Swords Lv. 1');
    expect(abilities).not.toContain('Combat Arts +1');
    expect(learnedOptions('Alexandra', 10, visited, 'arts').every((entry) => !!entry.category)).toBeTrue();
    const capacityClass = classes.find((entry) => combatArtLimit(entry) > 3)!;
    expect(combatArtLimit(capacityClass)).toBeGreaterThan(3);
  });

  it('unlocks skill arts, abilities, and magic at the exact rank without changing legacy callers', () => {
    expect(learnedOptions('Cai', 10, [], 'arts', {}).some((art) => art.name === 'Wrath Strike')).toBeFalse();
    expect(learnedOptions('Cai', 10, [], 'arts', { sword: 'E+' }).some((art) => art.name === 'Wrath Strike')).toBeFalse();
    expect(learnedOptions('Cai', 10, [], 'arts', { sword: 'D' }).some((art) => art.name === 'Wrath Strike')).toBeTrue();
    expect(learnedOptions('Cai', 10, [], 'abilities', { sword: 'S' }).some((ability) => ability.name === 'Swordfaire')).toBeFalse();
    expect(learnedOptions('Cai', 10, [], 'abilities', { sword: 'S+' }).some((ability) => ability.name === 'Swordfaire')).toBeTrue();
    expect(skillEntryAvailable('Cai', 'Swordfaire', 10, { sword: 'S' })).toBeFalse();
    expect(learnedMagic('Cai', 10, null, { blackMagic: 'D' }).map((spell) => spell.name)).toEqual(['Fire']);
    expect(learnedMagic('Cai', 10, null, {}).length).toBe(0);
    expect(learnedMagic('Cai', 10, null).some((spell) => spell.name === 'Thoron')).toBeTrue();
    expect(learnedOptions('Cai', 10, [], 'abilities', { heavyArmor: 'B+' }).some((ability) => ability.name === 'Build')).toBeFalse();
    expect(learnedOptions('Cai', 10, [], 'abilities', { heavyArmor: 'A' }).some((ability) => ability.name === 'Build')).toBeTrue();
  });

  it('requires both the equipment skill rank and the current class weapon skill', async () => {
    const classes = await firstValueFrom(api.getClasses());
    const gladiator = classes.find((entry) => entry.name === 'Gladiator')!;
    const sword = ITEMS.find((item) => item.Name === 'Iron Sword')!;
    expect(canEquipItem(sword, gladiator, {})).toBeFalse();
    expect(canEquipItem(sword, gladiator, { sword: 'E+' })).toBeFalse();
    expect(canEquipItem(sword, gladiator, { sword: 'D' })).toBeTrue();
    expect(canEquipItem(ITEMS.find((item) => item.Name === 'Iron Spear')!, gladiator, { spear: 'S+' })).toBeFalse();
  });
});