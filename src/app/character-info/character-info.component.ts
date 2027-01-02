import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { AbilityCardComponent, AbilityCardEntry } from '../ability-card/ability-card.component';
import { ItemCardComponent } from '../item-card/item-card.component';
import { CompactBreakdown, SHEET_BASIC_DESCRIPTIONS, SHEET_GROWTH_DESCRIPTIONS } from '../models/stat-display';
import { characterKey, STAT_KEYS, STAT_LABELS } from '../models/growth.models';
import { abilityFamily } from '../models/ability-family';
import type { SectionView, SeedMapperPageComponent } from '../seed-mapper-page/seed-mapper-page.component';
import { SkillGridComponent } from '../skill-grid/skill-grid.component';
import { StatTooltipComponent } from '../stat-tooltip/stat-tooltip.component';
import { SwipeDirective } from '../swipe.directive';

export interface SummaryTotal {
  value: number | null;
  title: string;
  boosted: boolean;
  base: number | null;
  classBonus: number | null;
  nonClassBonus: number | null;
  breakdown: CompactBreakdown | null;
}

export interface SummaryBloodmark {
  name: string;
  description: string;
  icon: string | null;
}

/**
 * The collapsed character info, modeled on the in-game status screen: the unit card plus one tab at a time.
 * Desktop places the tabs beside the card and offers Expand; mobile stacks them and scrolls away.
 */
@Component({
  selector: 'app-character-info',
  imports: [AbilityCardComponent, ItemCardComponent, NgTemplateOutlet, SkillGridComponent, StatTooltipComponent, SwipeDirective],
  templateUrl: './character-info.component.html',
  styleUrls: ['../styles/character-sheet.scss', '../styles/game-sheet.scss', '../styles/stat-popover.scss', './character-info.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CharacterInfoComponent {
  readonly mapper = input.required<SeedMapperPageComponent>();
  readonly focus = input.required<SectionView>();
  readonly selectedLevel = signal<{ timelineId: number; level: number } | null>(null);
  readonly levelError = signal<string | null>(null);
  readonly mappedLevels = computed(() => this.mapper().experimental ? this.mapper().summaryMappedLevels(this.focus()) : []);
  readonly preview = computed(() => {
    const focus = this.focus();
    const selected = this.selectedLevel();
    return selected?.timelineId === focus.section.id
      ? this.mappedLevels().find((entry) => entry.level === selected.level)?.view ?? focus
      : focus;
  });
  readonly activeTabLabel = computed(() => {
    const mapper = this.mapper();
    return mapper.summaryTabs().find((tab) => tab.key === mapper.activeSummaryTab())?.label ?? 'Stats';
  });
  readonly statKeys = STAT_KEYS;
  readonly statLabels = STAT_LABELS;
  readonly basicDescriptions = SHEET_BASIC_DESCRIPTIONS;
  readonly growthDescriptions = SHEET_GROWTH_DESCRIPTIONS;

  private readonly blazeVariants = signal<Readonly<Record<string, string>>>({});
  readonly blazeArtFamilies = computed(() => {
    const mapper = this.mapper();
    const arts = mapper.sheetArtCards(this.preview());
    if (characterKey(mapper.summaryUnit()?.name ?? '') === 'Eshmel') {
      return arts.map((ability) => ({ key: `${ability.name}:${ability.id}`, variants: [ability], ability }));
    }
    const families = new Map<string, AbilityCardEntry[]>();
    for (const art of arts) {
      const key = abilityFamily(art.name).key;
      const variants = families.get(key) ?? [];
      variants.push(art);
      families.set(key, variants);
    }
    return [...families].map(([key, variants]) => {
      variants.sort((left, right) => abilityFamily(left.name).order - abilityFamily(right.name).order);
      const selected = this.blazeVariants()[`${mapper.summaryUnit()?.id}:${key}`];
      return { key, variants, ability: variants.find((art) => art.name === selected) ?? variants[0] };
    });
  });

  changeBlazeVariant(key: string, name: string): void {
    if (!this.blazeArtFamilies().some((family) => family.key === key && family.variants.some((art) => art.name === name))) {
      throw new Error(`Unknown Blaze Art version: ${name}`);
    }
    this.blazeVariants.update((selected) => ({ ...selected, [`${this.mapper().summaryUnit()?.id}:${key}`]: name }));
  }

  selectLevel(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = input.value.trim();
    if (value === '' && !input.validity.badInput) {
      this.selectedLevel.set(null);
      this.levelError.set(null);
      input.value = String(this.mapper().endLevelOf(this.preview()));
      return;
    }
    const level = Number(value);
    if (Number.isInteger(level) && this.mappedLevels().some((entry) => entry.level === level)) {
      this.selectedLevel.set(level === this.mapper().endLevelOf(this.focus()) ? null : { timelineId: this.focus().section.id, level });
      this.levelError.set(null);
    } else {
      this.levelError.set('Enter a mapped level, or clear the field for the latest level.');
      input.value = String(this.mapper().endLevelOf(this.preview()));
    }
  }

  rows(count: number): number {
    return Math.max(1, Math.ceil(count / 2));
  }

  stepTab(direction: 1 | -1): void {
    const mapper = this.mapper();
    const tabs = mapper.summaryTabs();
    const index = tabs.findIndex((tab) => tab.key === mapper.activeSummaryTab());
    mapper.selectSummaryTab(tabs[(index + direction + tabs.length) % tabs.length].key);
  }
}
