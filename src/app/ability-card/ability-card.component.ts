import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { EffectivenessBadgesComponent, effectivenessOf } from '../effectiveness-badges/effectiveness-badges.component';
import { combatArtIconUrl } from '../icon-links';

export interface AbilityCardEntry {
  id: number;
  name: string;
  description: string;
  isCombatArt: boolean;
  category?: string;
  cost?: number | null;
  mt?: string | null;
  hit?: string | null;
  crit?: string | null;
  range?: string | null;
  badge?: string;
  icon?: string | null;
  effectiveTypes?: readonly string[];
  headingStat?: { label: string; value: string; hideLabel?: boolean } | null;
  statColumns?: readonly (readonly ({ label: string; value: string } | null)[])[];
}

const STAT_FIELDS = ['mt', 'hit', 'crit', 'range'] as const;

export interface AbilityFamily { key: string; prefix: string; label: string; order: number; spaced: boolean }

// Groups "X+"/"X++" under X, "Swords Lv. N" plus "Swordfaire" under "Swords", and
// "Black Magic Lv. N" plus "Black-Magic Mastery" under "Black Magic".
export function abilityFamily(name: string): AbilityFamily {
  const level = /^(.*) (Lv\. (\d+))$/.exec(name);
  if (level) return { key: level[1], prefix: level[1], label: level[2], order: Number(level[3]), spaced: true };
  const mastery = /^(\w+-Magic) Mastery$/.exec(name);
  if (mastery) return { key: mastery[1].replace('-', ' '), prefix: mastery[1], label: 'Mastery', order: 99, spaced: true };
  const faire = /^(\w+)faire$/.exec(name);
  if (faire) return { key: `${faire[1]}s`, prefix: faire[1], label: 'faire', order: 99, spaced: false };
  const plus = /^(.*?)(\+*)$/.exec(name)!;
  return { key: plus[1], prefix: plus[1], label: plus[2], order: plus[2].length, spaced: false };
}

@Component({
  selector: 'app-ability-card',
  imports: [EffectivenessBadgesComponent, NgTemplateOutlet],
  templateUrl: './ability-card.component.html',
  styleUrl: './ability-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AbilityCardComponent {
  readonly ability = input.required<AbilityCardEntry>();
  readonly variants = input<readonly AbilityCardEntry[]>([]);
  readonly alwaysExpanded = input(false);
  readonly variantChange = output<string>();
  readonly combatArtIcon = computed(() => this.ability().icon
    ?? (this.ability().isCombatArt ? combatArtIconUrl(this.ability().category) : null));
  readonly effectiveness = computed(() => effectivenessOf(this.ability().effectiveTypes ?? []));

  readonly family = computed(() => abilityFamily(this.ability().name));
  readonly headingName = computed(() => this.variants().length > 1 ? this.family().prefix : this.ability().name);
  readonly changedStats = computed(() => {
    const base = this.variants().find((variant) => abilityFamily(variant.name).label === '');
    if (!base || base.name === this.ability().name) return new Set<string>();

    const changed = new Set<string>(STAT_FIELDS.filter((field) => {
      const current = this.ability()[field];
      const original = base[field];
      const currentNumber = current === null || current === undefined ? null : numericValue(current);
      const originalNumber = original === null || original === undefined ? null : numericValue(original);
      return currentNumber !== null && originalNumber !== null && currentNumber > originalNumber;
    }));
    const cost = this.ability().cost;
    if (cost != null && base.cost != null && cost < base.cost) changed.add('cost');
    return changed;
  });

  variantLabel(variant: AbilityCardEntry): string {
    return abilityFamily(variant.name).label;
  }

  variantWidth(): string | null {
    const label = this.variantLabel(this.ability());
    return label ? `${label.length + 1.6}ch` : null;
  }
}

function numericValue(value: string): number | null {
  return /^[+-]?\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : null;
}