import cai from '../data/recruitment/Cai.json';
import { blazeBonusOf, capAssignedModifier, inGameBonus, inGameBonusParts, NO_GEAR, statAbilityPickerGroups } from './bonuses';
import { abilitiesFor, StatBoostAbility } from './growth.models';
import abilities from '../data/stat-boost-abilities.json';
import { ITEMS } from './equipment';
import { GrowthDataService } from '../services/growth-data.service';
import { firstValueFrom } from 'rxjs';

describe('Blaze source bonuses', () => {
  it('prioritizes assigned bonuses under the shared cap and preserves penalties', () => {
    expect(capAssignedModifier(4, 10)).toEqual({ assigned: 4, modifier: 6 });
    expect(capAssignedModifier(12, 3)).toEqual({ assigned: 10, modifier: 0 });
    expect(capAssignedModifier(12, -3)).toEqual({ assigned: 12, modifier: -3 });
    expect(capAssignedModifier(15, -3)).toEqual({ assigned: 13, modifier: -3 });
  });

  it('doubles Charioteer mount stats before capping, while other classes and battalions are not doubled', async () => {
    const api = new GrowthDataService();
    const classes = await firstValueFrom(api.getClasses());
    const mounts = await firstValueFrom(api.getMounts());
    const battalions = await firstValueFrom(api.getBattalions());
    const chariot = classes.find((entry) => entry.name === 'Charioteer')!;
    const rider = classes.find((entry) => entry.name === 'Light Cavalry')!;
    const infantry = classes.find((entry) => entry.name === 'Noble/Commoner')!;
    const mount = mounts.find((entry) => entry.name === 'Wild Horse')!;
    const battalion = battalions.find((entry) => entry.dex > 0 && entry.dex <= 10)!;
    const sword = ITEMS.find((entry) => entry.Name === 'Wooden Sword')!;
    const original = sword.BonusStats;
    try {
      sword.BonusStats = [{ Dex: 10 }];
      const gear = { ...NO_GEAR, equipment: [sword.Name], battalion };
      const parts = inGameBonusParts('Lysander', 1, chariot, mount, 3, gear);
      expect(parts.assigned.dex).toBe(4);
      expect(parts.modifier.dex).toBe(6);
      expect(inGameBonus('Lysander', 1, chariot, mount, 3, gear).dex)
        .toBe(chariot.bonusStats.dex + 10);
      expect(inGameBonusParts('Lysander', 1, rider, mount, 3, gear).assigned.dex).toBe(2);
      const infantryParts = inGameBonusParts('Lysander', 1, infantry, null, null, gear);
      expect(infantryParts.assigned.dex).toBe(battalion.dex);
      expect(infantryParts.modifier.dex).toBe(10 - battalion.dex);
    } finally {
      sword.BonusStats = original;
    }
  });

  it('can exclude attack-only personal bonuses without excluding actual stat bonuses', () => {
    const gear = { ...NO_GEAR, equipment: ['Iron Axe'] };
    const withAttack = inGameBonus('Majide', 1, null, null, null, gear);
    const beforeBattle = inGameBonus('Majide', 1, null, null, null, { ...gear, excludeAttackOnlyPersonal: true });
    expect(withAttack.str - beforeBattle.str).toBe(3);
  });

  it('uses the structured source bonus rather than the legacy fallback and applies it once', () => {
    const source = cai.Blaze.Source.StatBonus;
    const original = source.Bonus;
    try {
      source.Bonus = 5;
      expect(blazeBonusOf('Cai').mag).toBe(5);
      expect(inGameBonus('Cai', 1, null, null, null, NO_GEAR).mag).toBe(5);
    } finally {
      source.Bonus = original;
    }
  });

  describe('Mu ability picker', () => {
    it('keeps class abilities and presents one gated, automatically upgraded Warrior’s Blood entry', () => {
      const options = abilitiesFor(abilities as StatBoostAbility[], 'Mu');
      const items = (level: number) => statAbilityPickerGroups(options, level).flatMap((group) => group.items);
      expect(items(19).map((item) => item.name)).toContain('Attack Basics');
      expect(items(19).some((item) => item.name.startsWith("Warrior's Blood"))).toBeFalse();
      expect(items(20).filter((item) => item.id === "Warrior's Blood").map((item) => item.name)).toEqual(["Warrior's Blood"]);
      expect(items(34).filter((item) => item.id === "Warrior's Blood").map((item) => item.name)).toEqual(["Warrior's Blood"]);
      expect(items(35).filter((item) => item.id === "Warrior's Blood").map((item) => item.name)).toEqual(["Warrior's Blood+"]);
    });
  });

  it('retains the existing Blaze fallback for characters without structured source bonuses', () => {
    expect(blazeBonusOf('Cai').mag).toBe(3);
    expect(blazeBonusOf('Anatolia').dex).toBe(10);
  });
});
