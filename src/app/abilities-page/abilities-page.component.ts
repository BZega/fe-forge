import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, ElementRef, inject, signal, viewChildren } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AbilityCardComponent, AbilityCardEntry, abilityFamily } from '../ability-card/ability-card.component';
import { HelpDialogComponent } from '../help-dialog/help-dialog.component';
import { skillIconUrl, useFallbackIcon } from '../icon-links';
import { SKILL_KEYS, SKILL_LABELS, SkillKey } from '../models/growth.models';
import { routeSlug } from '../models/route-slug';
import { RawRecruitment } from '../models/recruitment.models';
import { RECRUITMENT_FILES } from '../data/recruitment';
import skillAbilityData from '../data/skill-abilities.json';
import combatArtData from '../data/combat-arts.json';
import classAbilityData from '../data/class-abilities.json';
import unitClassData from '../data/unit-classes.json';
import unitData from '../data/units.json';

type CatalogKind = 'abilities' | 'combatArts';
type CatalogFamily = { key: string; ability: AbilityCardEntry; variants: readonly AbilityCardEntry[] };

const OTHER = 'Other';
const ART_CATEGORY_SKILLS: Readonly<Record<string, SkillKey>> = {
  Swords: 'sword', Spears: 'spear', Axes: 'axe', Bows: 'bow', Gauntlets: 'gauntlet', Authority: 'authority', Armor: 'heavyArmor',
};
const ART_CATEGORIES = [...Object.keys(ART_CATEGORY_SKILLS), OTHER];
const ABILITY_CATEGORIES = [...SKILL_KEYS.map((key) => SKILL_LABELS[key]), OTHER];

// An ability's category is the first skill type (in SKILL_KEYS order) any unit learns it under.
const abilityCategory = new Map<string, string>();
for (const key of SKILL_KEYS) {
  for (const unit of unitData as Record<string, unknown>[]) {
    for (const entry of (unit[`${key}Ability`] ?? []) as { name: string }[]) {
      if (!abilityCategory.has(entry.name)) abilityCategory.set(entry.name, SKILL_LABELS[key]);
    }
  }
}

const normalize = (name: string) => name.replace(/[’‘]/g, "'").toLowerCase();
const familyKey = (name: string) => normalize(abilityFamily(name).key);
const combatArtNames = new Set(combatArtData.map((art) => normalize(art.name)));
const classAbilityById = new Map(classAbilityData.map((ability) => [ability.id, ability]));
const classesByCombatArt = new Map<string, Set<string>>();
for (const unitClass of unitClassData) {
  for (const id of new Set([...unitClass.classAbilities, ...unitClass.masterAbilities])) {
    const ability = classAbilityById.get(id);
    if (!ability || !combatArtNames.has(normalize(ability.name))) continue;
    const classes = classesByCombatArt.get(normalize(ability.name)) ?? new Set<string>();
    classes.add(unitClass.name);
    classesByCombatArt.set(normalize(ability.name), classes);
  }
}
const personalAbilityNames = new Set((RECRUITMENT_FILES as RawRecruitment[]).flatMap((file) => [
  file.PersonalAbility?.Name,
  ...(file.LevelUpPersonalAbilities ?? []).map((ability) => ability.Name),
].filter((name): name is string => !!name).map(normalize)));

type Learner = { unit: string; slug: string; skill: string; rank: string | null; unlockLevel: number | null };
const learnersByAbility = new Map<string, Learner[]>();
for (const unit of unitData as Record<string, unknown>[]) {
  for (const key of SKILL_KEYS) {
    for (const entry of (unit[`${key}Ability`] ?? []) as { name: string; rank: string | null; unlockLevel: number | null }[]) {
      const name = normalize(entry.name);
      const list = learnersByAbility.get(name) ?? [];
      list.push({
        unit: unit['name'] as string, slug: routeSlug(unit['name'] as string), skill: SKILL_LABELS[key],
        rank: entry.rank, unlockLevel: entry.unlockLevel,
      });
      learnersByAbility.set(name, list);
    }
  }
}
for (const list of learnersByAbility.values()) list.sort((left, right) => left.unit.localeCompare(right.unit));

@Component({
  selector: 'app-abilities-page',
  imports: [AbilityCardComponent, HelpDialogComponent, RouterLink],
  templateUrl: './abilities-page.component.html',
  styleUrls: ['../styles/browse-page.scss', './abilities-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AbilitiesPageComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly routeData = toSignal(this.route.data, { initialValue: this.route.snapshot.data });
  private readonly selectedVariants = signal<Readonly<Record<string, string>>>({});
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly cards = viewChildren(AbilityCardComponent, { read: ElementRef<HTMLElement> });
  readonly search = signal('');
  readonly selectedCategory = signal('');
  readonly useFallbackIcon = useFallbackIcon;

  readonly kind = computed<CatalogKind>(() => this.routeData()['catalogKind'] === 'combatArts' ? 'combatArts' : 'abilities');
  readonly title = computed(() => this.kind() === 'combatArts' ? 'Combat Arts' : 'Abilities');
  readonly helpText = computed(() => this.kind() === 'combatArts'
    ? [
        'Combat arts grouped by weapon type, with Might, Hit, Crit and Range.',
        'Arts with a + version have a version dropdown; upgraded values are highlighted.',
      ]
    : ['Abilities learned through skill ranks, grouped by skill type. Combat arts are listed on their own page.']);

  private readonly catalog = computed<readonly AbilityCardEntry[]>(() => this.kind() === 'combatArts'
    ? (combatArtData as AbilityCardEntry[]).map((art) => ({ ...art, category: art.category && ART_CATEGORY_SKILLS[art.category] ? art.category : OTHER }))
    : (skillAbilityData as AbilityCardEntry[])
      .filter((ability) => !ability.isCombatArt && !personalAbilityNames.has(normalize(ability.name)))
      .map((ability) => ({ ...ability, category: abilityCategory.get(ability.name) ?? abilityCategory.get(abilityFamily(ability.name).key) ?? OTHER })));

  readonly categories = computed(() => {
    const present = new Set(this.catalog().map((ability) => ability.category));
    return (this.kind() === 'combatArts' ? ART_CATEGORIES : ABILITY_CATEGORIES).filter((category) => present.has(category));
  });

  readonly tabs = computed(() => ['', ...this.categories()]);

  readonly groups = computed(() => {
    const query = this.search().trim().toLowerCase();
    const catalog = this.catalog();
    const families = new Map<string, CatalogFamily>();
    const matches = (ability: AbilityCardEntry) => `${ability.name} ${ability.description}`.toLowerCase().includes(query);

    for (const match of catalog) {
      if (this.selectedCategory() && match.category !== this.selectedCategory()) continue;
      if (query && !matches(match)) continue;
      const base = familyKey(match.name);
      const key = `${match.category}:${base}`;
      if (families.has(key)) continue;
      const variants = catalog
        .filter((ability) => ability.category === match.category && familyKey(ability.name) === base)
        .sort((left, right) => abilityFamily(left.name).order - abilityFamily(right.name).order);
      const chosen = this.selectedVariants()[key];
      const ability = variants.find((variant) => variant.name === chosen) ?? (query ? variants.find(matches)! : variants[0]);
      families.set(key, { key, ability, variants });
    }

    return this.categories()
      .map((category) => ({
        category,
        icon: this.icon(category),
        entries: [...families.values()]
          .filter((family) => family.ability.category === category)
          .sort((left, right) => left.ability.name.localeCompare(right.ability.name)),
      }))
      .filter((group) => group.entries.length > 0);
  });

  readonly resultCount = computed(() => this.groups().reduce((count, group) => count + group.entries.length, 0));

  constructor() {
    afterRenderEffect((onCleanup) => {
      const cards = this.cards().map((card): HTMLElement => card.nativeElement);
      const style = this.host.nativeElement.style;
      const measure = () => {
        style.setProperty('--catalog-card-height', 'auto');
        // Ignore the extra height of an expanded "Learned by" list.
        const heights = cards.map((card) => {
          const list = card.querySelector<HTMLDetailsElement>('.ability-learners details[open]');
          const extra = list ? list.offsetHeight - (list.querySelector('summary')?.offsetHeight ?? 0) : 0;
          return card.offsetHeight - extra;
        });
        style.setProperty('--catalog-card-height', `${Math.max(0, ...heights)}px`);
      };
      const observer = new ResizeObserver(measure);
      cards.forEach((card) => card.querySelectorAll('.ability-heading-name, .ability-card-description')
        .forEach((element) => observer.observe(element)));
      measure();
      onCleanup(() => observer.disconnect());
    });
  }

  icon(category: string): string | null {
    const key = ART_CATEGORY_SKILLS[category] ?? SKILL_KEYS.find((skill) => SKILL_LABELS[skill] === category);
    return key ? skillIconUrl(key) ?? `icons/skills/black/${key}.svg` : null;
  }

  changeVariant(key: string, name: string): void {
    this.selectedVariants.update((selected) => ({ ...selected, [key]: name }));
  }

  learners(name: string): readonly Learner[] {
    return learnersByAbility.get(normalize(name)) ?? [];
  }

  classAccessLabel(name: string): string | null {
    const classes = classesByCombatArt.get(familyKey(name));
    return classes?.size ? [...classes].sort((left, right) => left.localeCompare(right)).join(', ') : null;
  }

  learnedByEveryone(name: string): boolean {
    return new Set(this.learners(name).map((learner) => learner.unit)).size >= unitData.length;
  }
}
