import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';
import { GrowthRates, STAT_KEYS, STAT_LABELS, StatKey } from '../models/growth.models';
import type { MapperSheetStat, SummaryProfile } from '../seed-mapper-page/seed-mapper-page.component';
import { StatTooltipComponent } from '../stat-tooltip/stat-tooltip.component';
import { CompactBreakdown, SHEET_BASIC_DESCRIPTIONS, SHEET_GROWTH_DESCRIPTIONS } from '../models/stat-display';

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

@Component({
  selector: 'app-seed-mapper-summary',
  imports: [StatTooltipComponent],
  templateUrl: './seed-mapper-summary.component.html',
  styleUrls: ['../styles/character-sheet.scss', '../styles/game-sheet.scss', '../styles/stat-popover.scss', './seed-mapper-summary.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeedMapperSummaryComponent {
  readonly profile = input.required<SummaryProfile>();
  readonly growth = input.required<GrowthRates | null>();
  readonly growthDetails = input.required<Record<StatKey, { boosted: boolean; title: string; breakdown: CompactBreakdown }>>();
  readonly totals = input.required<SummaryTotal[]>();
  readonly level = input.required<number>();
  readonly maxLevel = input.required<number>();
  readonly expanded = model(false);
  readonly companionEnabled = input(true);
  readonly companionSelected = output<void>();
  readonly stickyReveal = input<number | null>(null);
  readonly tableOnly = input(false);
  /** Tabs switched by the pager; every tab except 'table' is content projected by the page. */
  readonly tabs = input<readonly { key: string; label: string }[]>([]);
  readonly activeTab = input('table');
  readonly tabChange = output<string>();
  /** Mobile offers only this summary, so it hides the Expand button. */
  readonly expandable = input(true);
  readonly bloodmarks = input<readonly SummaryBloodmark[]>([]);
  readonly identityCombat = input<readonly MapperSheetStat[] | null>(null);
  readonly tableCombat = input<readonly MapperSheetStat[] | null>(null);
  readonly activeTabLabel = computed(() => this.tabs().find((tab) => tab.key === this.activeTab())?.label ?? 'Stats');
  readonly statKeys = STAT_KEYS;
  readonly summaryStatKeys = STAT_KEYS.slice(1);
  readonly statLabels = STAT_LABELS;
  readonly basicDescriptions = SHEET_BASIC_DESCRIPTIONS;
  readonly growthDescriptions = SHEET_GROWTH_DESCRIPTIONS;

  toggleExpanded(): void {
    this.expanded.set(!this.expanded());
  }

  stepTab(direction: 1 | -1): void {
    const tabs = this.tabs();
    const index = tabs.findIndex((tab) => tab.key === this.activeTab());
    this.tabChange.emit(tabs[(index + direction + tabs.length) % tabs.length].key);
  }
}
