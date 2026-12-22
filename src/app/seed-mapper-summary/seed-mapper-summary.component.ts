import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { GrowthRates, STAT_KEYS, STAT_LABELS, StatKey } from '../models/growth.models';
import type { SummaryProfile } from '../seed-mapper-page/seed-mapper-page.component';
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

@Component({
  selector: 'app-seed-mapper-summary',
  imports: [StatTooltipComponent],
  templateUrl: './seed-mapper-summary.component.html',
  styleUrls: ['../styles/character-sheet.scss', '../styles/stat-popover.scss', './seed-mapper-summary.component.scss'],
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
  readonly returnToSheet = output<void>();
  readonly statKeys = STAT_KEYS;
  readonly summaryStatKeys = STAT_KEYS.slice(1);
  readonly statLabels = STAT_LABELS;
  readonly basicDescriptions = SHEET_BASIC_DESCRIPTIONS;
  readonly growthDescriptions = SHEET_GROWTH_DESCRIPTIONS;

  toggleExpanded(): void {
    if (this.stickyReveal() !== null) {
      this.returnToSheet.emit();
    } else {
      this.expanded.set(!this.expanded());
    }
  }
}
