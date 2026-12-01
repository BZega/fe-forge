import { ChangeDetectionStrategy, Component, computed, HostListener, inject, signal } from '@angular/core';
import { DEFAULT_PROGRESSION_CONFIG, ProgressionConfig } from '../models/class-progression';
import { STAT_KEYS, STAT_LABELS, StatKey } from '../models/growth.models';
import {
  BattleRosterService,
  MAX_SAVED_UNITS,
  MAX_SESSION_UNITS,
  MAX_TOTAL_UNITS,
  RosterUnit,
} from '../services/battle-roster.service';
import { StatHistogramComponent } from '../stat-histogram/stat-histogram.component';

@Component({
  selector: 'app-battle-roster',
  imports: [StatHistogramComponent],
  templateUrl: './battle-roster.component.html',
  styleUrl: './battle-roster.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BattleRosterComponent {
  private readonly roster = inject(BattleRosterService);

  readonly summoned = this.roster.summoned;
  readonly savedCount = this.roster.savedCount;
  readonly sessionCount = this.roster.sessionCount;
  readonly atCapacity = this.roster.atCapacity;
  readonly canSummon = this.roster.canSummon;
  readonly storageError = this.roster.storageError;
  readonly summonableUnits = this.roster.summonableUnits;

  readonly maxSaved = MAX_SAVED_UNITS;
  readonly maxSession = MAX_SESSION_UNITS;
  readonly maxTotal = MAX_TOTAL_UNITS;

  readonly detailOid = signal<string | null>(null);
  readonly detailUnit = computed<RosterUnit | null>(() => this.roster.getByOid(this.detailOid()));
  readonly detailView = signal<'profile' | 'growth' | 'projection'>('profile');
  readonly selectedGrowthLevel = signal(1);
  readonly selectedProjectionStat = signal<StatKey>('hp');
  readonly growthLevel = computed(
    () => this.detailUnit()?.history?.levels.find((row) => row.level === this.selectedGrowthLevel()) ?? null,
  );
  readonly projectionRow = computed(
    () => this.detailUnit()?.comparison.find((row) => row.stat === this.selectedProjectionStat()) ?? null,
  );
  readonly statKeys = STAT_KEYS;
  readonly statLabels = STAT_LABELS;

  summonRandom(seed?: number, config: ProgressionConfig = DEFAULT_PROGRESSION_CONFIG): void {
    this.roster.summonRandom(seed, config);
  }

  removeSummoned(id: number): void {
    const unit = this.summoned().find((entry) => entry.id === id);
    if (unit && this.detailOid() === unit.characterOid) {
      this.detailOid.set(null);
    }
    this.roster.removeSummoned(id);
  }

  levelSummoned(id: number, targetLevel: number, config: ProgressionConfig = DEFAULT_PROGRESSION_CONFIG): void {
    this.roster.levelSummoned(id, targetLevel, config);
  }

  openDetails(event: MouseEvent, unit: RosterUnit): void {
    if (!event.ctrlKey || (event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    this.detailView.set('profile');
    this.detailOid.set(unit.characterOid);
  }

  openDetailsFromKeyboard(event: KeyboardEvent, unit: RosterUnit): void {
    if (!event.ctrlKey || event.key !== 'Enter') return;
    event.preventDefault();
    this.detailView.set('profile');
    this.detailOid.set(unit.characterOid);
  }

  showGrowth(): void {
    this.selectedGrowthLevel.set(this.detailUnit()?.history?.levels[0]?.level ?? 1);
    this.detailView.set('growth');
  }

  fixed(value: number | null): string {
    return value === null ? 'N/A' : Math.abs(value) < 0.005 ? '0.00' : value.toFixed(2);
  }

  @HostListener('document:keydown.escape')
  closeDetails(): void {
    this.detailOid.set(null);
  }

  trapDialogFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const buttons = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    const first = buttons[0];
    const last = buttons.at(-1);
    if (event.shiftKey && event.target === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  onImageError(event: Event): void {
    (event.target as HTMLImageElement).hidden = true;
  }
}
