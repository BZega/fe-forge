import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { AbilityCardComponent, AbilityCardEntry } from '../ability-card/ability-card.component';
import { skillIconUrl, useFallbackIcon } from '../icon-links';
import { ItemCardComponent } from '../item-card/item-card.component';
import { Item, ITEMS } from '../models/equipment';
import { SKILL_KEYS, SKILL_LABELS, SkillKey, SkillPreference, Unit } from '../models/growth.models';
import { blockedSkillsFor, fixedClassNameFor } from '../models/character-restrictions';
import { RecruitmentDataService } from '../services/recruitment-data.service';
import skillAbilityData from '../data/skill-abilities.json';
import combatArtData from '../data/combat-arts.json';
import unitSkillAbilityData from '../data/unit-skill-abilities.json';
import unitClassData from '../data/unit-classes.json';

type SkillUnlock = { name: string; rank: string | null; unlockLevel: number | null; note?: string };
type SkillAbilityFields = Partial<Record<`${SkillKey}Ability`, SkillUnlock[]>>;
type UnitSkillAbilities = SkillAbilityFields & { name: string };
export type SkillTab = 'abilities' | 'combatArts' | 'magic' | 'levelUp';
type SkillEntry = { key: string; ability: AbilityCardEntry; item: Item | null };

export const SKILL_TABS: readonly { key: SkillTab; label: string }[] = [
  { key: 'abilities', label: 'Abilities' },
  { key: 'combatArts', label: 'Combat Arts' },
  { key: 'magic', label: 'Magic' },
];

const LEVEL_UP_TAB = { key: 'levelUp' as const, label: 'Level-Up Abilities' };

const UNRANKED = '—';
const SKILL_RANKS = ['E', 'E+', 'D', 'D+', 'C', 'C+', 'B', 'B+', 'A', 'A+', 'S', 'S+', UNRANKED];
const ICON_COLORS: Record<SkillPreference, string> = { good: 'gold', neutral: 'black', bad: 'silver' };
const PREFERENCE_LABELS: Record<SkillPreference, string> = { good: 'Strength', neutral: 'Neutral', bad: 'Weakness' };

const normalize = (name: string) => name.replace(/[’‘]/g, "'").toLowerCase();
const SKILL_ABILITIES = new Map(skillAbilityData.map((ability) => [normalize(ability.name), ability]));
const COMBAT_ARTS = new Map(combatArtData.map((ability) => [normalize(ability.name), ability]));
const UNIT_SKILL_ABILITIES = new Map((unitSkillAbilityData as UnitSkillAbilities[]).map((unit) => [unit.name, unit]));
const UNIT_CLASSES = unitClassData;
const MAGIC_ITEMS = new Map(ITEMS.filter((item) => item.WeaponType === 'Black Magic' || item.WeaponType === 'White Magic')
  .map((item) => [item.Name, item]));
const MAGIC_ITEM_ALIASES: Record<string, string> = { 'Earth’s Jaws': "Earth's Jaws", 'Swarm Ζ': 'Swarm Z' };

export function skillSpellDescription(name: string): string {
  return MAGIC_ITEMS.get(MAGIC_ITEM_ALIASES[name] ?? name)?.Description ?? '';
}

function spellItem(name: string): Item | null {
  if (SKILL_ABILITIES.has(normalize(name)) || COMBAT_ARTS.has(normalize(name))) return null;
  return MAGIC_ITEMS.get(MAGIC_ITEM_ALIASES[name] ?? name) ?? null;
}

function skillTab(name: string): SkillTab {
  if (COMBAT_ARTS.has(normalize(name))) return 'combatArts';
  return spellItem(name) ? 'magic' : 'abilities';
}

function rankOrder(label: string): number {
  const rank = SKILL_RANKS.indexOf(label);
  return rank >= 0 ? rank : SKILL_RANKS.length + Number(label.replace(/\D/g, ''));
}

function cardAbility(name: string): AbilityCardEntry {
  const art = COMBAT_ARTS.get(normalize(name));
  const ability = art ?? SKILL_ABILITIES.get(normalize(name));
  const item = MAGIC_ITEMS.get(MAGIC_ITEM_ALIASES[name] ?? name);
  return {
    id: ability?.id ?? 0,
    name: ability?.name ?? item?.Name ?? name,
    description: ability?.description || item?.Description || '',
    isCombatArt: ability?.isCombatArt ?? false,
    category: art?.category,
    cost: art?.cost,
    mt: art?.mt,
    hit: art?.hit,
    crit: art?.crit,
    range: art?.range,
  };
}

@Component({
  selector: 'app-skill-matrix',
  imports: [AbilityCardComponent, ItemCardComponent],
  templateUrl: './skill-matrix.component.html',
  styleUrl: './skill-matrix.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SkillMatrixComponent {
  private readonly recruitment = inject(RecruitmentDataService);
  readonly unit = input.required<Unit>();
  readonly useFallbackIcon = useFallbackIcon;
  readonly levelUpAbilities = computed<readonly AbilityCardEntry[]>(() =>
    (this.recruitment.forUnit(this.unit().name)?.levelUpAbilities ?? []).map((ability, id) => ({
      id, name: ability.name, description: ability.description, isCombatArt: false, badge: `Lv ${ability.level}`,
    })),
  );
  readonly tabs = computed(() => [...SKILL_TABS, ...(this.levelUpAbilities().length ? [LEVEL_UP_TAB] : [])]);
  readonly selectedTab = linkedSignal<readonly { key: SkillTab }[], SkillTab>({
    source: this.tabs,
    computation: (tabs, previous) => tabs.some((tab) => tab.key === previous?.value) ? previous!.value : 'abilities',
  });

  readonly rows = computed(() => {
    const unit = this.unit();
    const tab = this.selectedTab();
    if (tab === 'levelUp') return [];
    const fields = UNIT_SKILL_ABILITIES.get(unit.name);
    if (!fields) throw new Error(`Missing skill ability data for ${unit.name}.`);
    const fixedClassName = fixedClassNameFor(unit.name);
    const fixedClass = fixedClassName ? UNIT_CLASSES.find((candidate) => candidate.name === fixedClassName) : null;
    const blockedSkills = new Set(blockedSkillsFor(unit.name));
    return SKILL_KEYS.filter((key) => !blockedSkills.has(key) && (!fixedClass || fixedClass.skills[key])).map((key) => {
      const unlocks = (fields[`${key}Ability`] ?? []).filter((entry) => skillTab(entry.name) === tab);
      const preference = unit.skillPreference[key];
      const cells = new Map<string, SkillEntry[]>();
      unlocks.forEach((entry, index) => {
        // Spells without a rank are learned at a character level instead.
        const label = entry.rank ?? (entry.unlockLevel ? `Lv ${entry.unlockLevel}` : UNRANKED);
        cells.set(label, [...cells.get(label) ?? [], {
          key: `${entry.name}:${index}`, ability: cardAbility(entry.name), item: spellItem(entry.name),
        }]);
      });
      return {
        key,
        label: SKILL_LABELS[key],
        preference,
        preferenceLabel: PREFERENCE_LABELS[preference],
        icon: skillIconUrl(key, preference) ?? this.fallbackIcon(key, preference),
        fallback: this.fallbackIcon(key, preference),
        cells: [...cells].sort(([left], [right]) => rankOrder(left) - rankOrder(right))
          .map(([rank, entries]) => ({ rank, entries })),
      };
    }).filter((row) => row.cells.length > 0);
  });

  private fallbackIcon(key: SkillKey, preference: SkillPreference): string {
    return `icons/skills/${ICON_COLORS[preference]}/${key}.svg`;
  }
}
