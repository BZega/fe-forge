import { ChangeDetectionStrategy, Component, computed, HostListener, inject, signal } from '@angular/core';
import { DEFAULT_PROGRESSION_CONFIG, ProgressionConfig } from '../models/class-progression';
import { capBaseStats, GrowthRates, STAT_KEYS, STAT_LABELS, StatKey, sumGrowth } from '../models/growth.models';
import {
  BattleRosterService,
  MAX_SAVED_UNITS,
  MAX_SESSION_UNITS,
  MAX_TOTAL_UNITS,
  RosterUnit,
} from '../services/battle-roster.service';
import { StatHistogramComponent } from '../stat-histogram/stat-histogram.component';
import { PickerDialogComponent, PickerGroup } from '../picker-dialog/picker-dialog.component';

@Component({
  selector: 'app-battle-roster',
  imports: [PickerDialogComponent, StatHistogramComponent],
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
  readonly mergeBaseOid = signal<string | null>(null);
  readonly mergeDonorOid = signal<string | null>(null);
  readonly mergeBase = computed(() => this.roster.getByOid(this.mergeBaseOid()));
  readonly mergeDonor = computed(() => this.roster.getByOid(this.mergeDonorOid()));
  readonly mergePreview = computed(() => {
    const base = this.mergeBase();
    const donor = this.mergeDonor();
    return base && donor ? this.roster.previewMerge(base.characterOid, donor.characterOid) : null;
  });
  readonly mergeGroups = computed<PickerGroup[]>(() => {
    const base = this.mergeBase();
    return [{ label: '', items: this.summoned().filter((unit) => unit.unitName === base?.unitName
      && unit.characterOid !== base.characterOid).map((unit) => ({ id: unit.characterOid, name: unit.unitName,
      description: `Lv ${unit.level} · ${unit.displayClassName} · ${unit.tier}` })) }];
  });
  readonly detailUnit = computed<RosterUnit | null>(() => this.roster.getByOid(this.detailOid()));
  readonly fullProgression = computed(() => {
    const unit = this.detailUnit();
    return unit ? this.roster.previewProgression(unit.characterOid) : null;
  });
  readonly detailView = signal<'profile' | 'growth' | 'projection'>('profile');
  readonly selectedGrowthLevel = signal(1);
  readonly selectedProjectionLevel = signal(99);
  readonly selectedProjectionStat = signal<StatKey>('hp');
  readonly growthStartStats = computed(() => {
    const history = this.fullProgression()?.history;
    return history ? this.statsWithEvents(history.startStats, history.startLevel ?? 1) : null;
  });
  readonly growthRows = computed(() => this.fullProgression()?.history?.levels.map((row) => ({
    ...row, stats: this.statsWithEvents(row.stats, row.level),
  })) ?? []);
  readonly growthLevel = computed(
    () => this.growthRows().find((row) => row.level === this.selectedGrowthLevel()) ?? null,
  );
  readonly projectionRows = computed(() => {
    const unit = this.detailUnit();
    const preview = this.fullProgression();
    return unit && preview ? this.roster.comparisonAtLevel(unit.characterOid, this.selectedProjectionLevel(), preview) : [];
  });
  readonly projectionRow = computed(
    () => this.projectionRows().find((row) => row.stat === this.selectedProjectionStat()) ?? null,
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

  canMerge(unit: RosterUnit): boolean {
    return this.summoned().some((candidate) => candidate.unitName === unit.unitName && candidate.characterOid !== unit.characterOid);
  }

  chooseMerge(unit: RosterUnit): void { this.mergeBaseOid.set(unit.characterOid); }
  selectMergeDonor(names: string[]): void {
    const donor = this.mergeGroups()[0].items.find((item) => item.id === names[0]);
    if (donor) this.mergeDonorOid.set(donor.id);
    else this.closeMerge();
  }
  confirmMerge(): void {
    const base = this.mergeBase();
    const donor = this.mergeDonor();
    if (base && donor && this.roster.mergeUnits(base.characterOid, donor.characterOid)) this.closeMerge();
  }
  closeMerge(): void { this.mergeBaseOid.set(null); this.mergeDonorOid.set(null); }

  openDetails(event: MouseEvent, unit: RosterUnit): void {
    if (!event.ctrlKey || (event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    this.detailView.set('profile');
    this.detailOid.set(unit.characterOid);
    this.selectedProjectionLevel.set(this.fullProgression()?.level ?? unit.level);
  }

  openDetailsFromKeyboard(event: KeyboardEvent, unit: RosterUnit): void {
    if (!event.ctrlKey || event.key !== 'Enter') return;
    event.preventDefault();
    this.detailView.set('profile');
    this.detailOid.set(unit.characterOid);
    this.selectedProjectionLevel.set(this.fullProgression()?.level ?? unit.level);
  }

  showGrowth(): void {
    this.selectedGrowthLevel.set(this.fullProgression()?.history?.levels[0]?.level ?? 1);
    this.detailView.set('growth');
  }

  setProjectionLevel(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    const preview = this.fullProgression();
    if (preview && Number.isInteger(value)) {
      this.selectedProjectionLevel.set(Math.max(preview.history?.startLevel ?? 1, Math.min(preview.level, value)));
    }
  }

  private statsWithEvents(stats: GrowthRates, level: number): GrowthRates {
    const history = this.fullProgression()?.history;
    const gains = [...(history?.boosterGains ?? []), ...(history?.mergeGains ?? [])]
      .filter((entry) => entry.level === level).map((entry) => entry.gains);
    return capBaseStats(sumGrowth(stats, ...gains));
  }

  fixed(value: number | null): string {
    return value === null ? 'N/A' : Math.abs(value) < 0.005 ? '0.00' : value.toFixed(2);
  }

  @HostListener('document:keydown.escape')
  closeDetails(): void {
    if (this.mergeDonorOid()) { this.closeMerge(); return; }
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
