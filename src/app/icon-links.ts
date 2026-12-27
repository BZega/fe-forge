import data from './data/icon-links.json';
import abilityIconData from './data/ability-icons.json';
import { MountType, SkillKey, SkillPreference } from './models/growth.models';
import type { Item } from './models/equipment';

const LINKS: {
  characters: Record<string, string>;
  classSprites?: Record<string, string | null>;
  skills: Record<SkillKey, Record<SkillPreference, string | null>>;
} = data;
const ABILITY_ICONS: Readonly<Record<string, string>> = abilityIconData;
export const MISSING_ABILITY_ICON = 'icons/abilities/missing.svg';

export function portraitUrl(name: string): string | null {
  return LINKS.characters[name] ?? null;
}

export function classSpriteUrl(name: string): string | null {
  return LINKS.classSprites?.[name] ?? null;
}

const CLASS_ICON_SLUGS = new Set(`
  archer armored_knight armored_ornius_rider bardinger battlemaster bau_lord bishop
  blacksmith bow_adept bow_knight brigand caladrius castle_knight cataphract
  celestial_trooper charioteer commoner dancer diviner dragoon dreadnought druid
  elephant_rider forest_knight gladiator god great_knight guardian high_savant hunter
  light_cavalry myrmidon noble orichaldia ornius_rider ovate priest pugilist ranger
  rogue sentinel shadow_seeker shaman shido sniper soldier swordmaster
  the_apsara the_avatar the_blade the_calamity the_cavalier the_eternal the_godhand
  the_trident troubadour valkyrium war_monk warrior winged_soldier wiseman
`.trim().split(/\s+/));

export function classIcons(name: string): { label: string; src: string }[] {
  const slug = name === 'Winged Soldier' ? 'winged_soldier' : name.toLowerCase().replace(/ /g, '_');
  if (!CLASS_ICON_SLUGS.has(slug)) {
    return [];
  }

  const genders = slug === 'winged_soldier' || slug === 'celestial_trooper'
    ? ['Female'] as const
    : ['Male', 'Female'] as const;

  return genders.map((label) => ({
    label,
    src: `icons/classes/${slug}_${label.toLowerCase()}.png`,
  }));
}

export function abilityIconUrl(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  return ABILITY_ICONS[slug] ?? MISSING_ABILITY_ICON;
}

const BLOODMARK_ICONS: Record<string, string> = {
  'Diadem of Balance': 'diadem-of-balance',
  'Diadem of Duality': 'diadem-of-duality',
  'Diadem of Fetters': 'diadem-of-fetters',
  'Diadem of Reflection': 'diadem-of-reflection',
  'Diadem of Revival': 'diadem-of-revival',
  'Diadem of Sagacity': 'diadem-of-sagacity',
  'Diadem of the Apostle': 'diadem-of-the-apostle',
  'Diadem of the Augur': 'diadem-of-the-auger',
  'Diadem of the Earth': 'diadem-of-the-earth',
  'Diadem of the Endless': 'diadem-of-the-endless',
  'Diadem of the Fanatic': 'diadem-of-the-fanatic',
  'Diadem of the Victor': 'diadem-of-the-victor',
  'Diadem of Valor': 'diadem-of-valor',
};

export function bloodmarkIconUrl(name: string): string | null {
  const icon = BLOODMARK_ICONS[name];
  return icon ? `icons/bloodmarks/${icon}.png` : null;
}

export function battalionIconUrl(type: string): string | null {
  const slug = type.toLowerCase();
  return ['physical', 'magic', 'defense', 'recovery'].includes(slug) ? `icons/battalions/${slug}.png` : null;
}

export function mountIconUrl(type: MountType, equipped: boolean): string | null {
  return type === 'None' ? null : `icons/mounts/${type.toLowerCase()}_${equipped ? 'active' : 'inactive'}.png`;
}

const COMBAT_ART_ICONS: Readonly<Record<string, string>> = {
  Sword: 'sword', Swords: 'sword', Spear: 'spear', Spears: 'spear',
  Axe: 'axe', Axes: 'axe', Bow: 'bow', Bows: 'bow',
  Gauntlet: 'gauntlet', Gauntlets: 'gauntlet',
  Support: 'support', Authority: 'support', Armor: 'support', Other: 'support',
};

export function combatArtIconUrl(type: string | null | undefined): string | null {
  const icon = type ? COMBAT_ART_ICONS[type] : null;
  return icon ? `icons/combat-arts/${icon}.png` : null;
}

const BLAZE_ICONS: Readonly<Record<string, string>> = {
  Automaton: 'automaton',
  'Celestial Wells': 'celestial-wells',
  Underworld: 'underworld',
  'Blood Pattern': 'blood-pattern',
  "Dhaba's Compass": 'dhabas-compass',
  'Ink-Black Wen': 'ink-black-wen',
  "Leader's Heart Core": 'leaders-heart-core',
  "Mahadu's Right Arm": 'mahadus-arm',
  'Mysterious Form': 'mysterious-form',
  Obsidian: 'obsidian',
  'Red Jewel': 'red-jewel',
  'Seven-Star Engine': 'seven-star-engine',
};

export function blazeIconUrl(name: string | null | undefined): string | null {
  const icon = name ? BLAZE_ICONS[name] : null;
  return icon ? `icons/blaze/${icon}.png` : null;
}

export function skillIconUrl(skill: SkillKey, preference: SkillPreference = 'neutral'): string | null {
  return LINKS.skills[skill]?.[preference] ?? null;
}

export function equipmentIconUrl(item: Item, checked: boolean): string | null {
  const type = item.WeaponType.trim().toLowerCase();
  const cursed = item.Curse.trim() !== '--';
  if (type === 'headpiece' || type === 'outfit') {
    return `icons/equipment/${type}.png`;
  }
  if (['shield', 'staff', 'mask', 'accessory'].includes(type)) {
    return `icons/equipment/${cursed ? 'cursed_' : ''}${type}.png`;
  }
  const special = cursed ? 'cursed' : /prototype/i.test(item.Name) ? 'prototype' : null;
  if (special && ['sword', 'spear', 'axe', 'bow', 'gauntlets'].includes(type)) {
    return `icons/equipment/${special}_${type}_${checked ? 'enabled' : 'disabled'}.png`;
  }
  return null;
}

export function useFallbackIcon(event: Event, fallback: string): void {
  const img = event.target as HTMLImageElement;

  if (!img.src.endsWith(fallback)) {
    img.src = fallback;
  }
}
