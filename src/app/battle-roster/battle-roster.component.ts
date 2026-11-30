import { afterNextRender, ChangeDetectionStrategy, Component, computed, HostListener, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { GrowthDataService } from '../services/growth-data.service';
import { ProjectionSaveStorageService } from '../services/projection-save-storage.service';
import { SeedSaveStorageService } from '../services/seed-save-storage.service';
import { SpoilerService } from '../services/spoiler.service';
import { baseStatsOf, characterKey, classLabel, GrowthRates, Mount, ORIGIN_CLASS, STAT_KEYS, STAT_LABELS, StatKey, sumGrowth, toGrowth, Unit, UnitClass } from '../models/growth.models';
import { classIcons, portraitUrl } from '../icon-links';
import { SeedSave } from '../models/seed-save';
import { DistributionSummary, projectDistributions, rankOf, StatDistribution, summarize } from '../models/stat-distribution';
import { StatHistogramComponent } from '../stat-histogram/stat-histogram.component';
import { advanceProgression, createProgression, DEFAULT_PROGRESSION_CONFIG, ProgressionConfig, ProgressionContext, ProgressionLevel, ProgressionState, seededRandom } from '../models/class-progression';
import { classUnlockLevel } from '../models/class-levels';
import { projectionActuals } from '../projection-start-dialog/projection-start-dialog.component';
import { stepAtLevel } from '../models/recruitment.models';
import { baselineDistributions } from '../models/character-baseline';

type GrowthLevel = { level: number; className: string; mountName: string | null; growth: GrowthRates; gains: GrowthRates; stats: GrowthRates; floors?: GrowthRates | null; transitionGains?: GrowthRates };
type ClassProgression = { fromLevel: number; className: string; mountName: string | null; bondLevel: number | null };
type RosterHistory = { startLevel?: number; startStats: GrowthRates; levels: GrowthLevel[]; progression: ClassProgression[] };
type ProjectionRow = { stat: StatKey; actual: number; distribution: StatDistribution; summary: DistributionSummary; zScore: number | null; percentile: number };
type SummonTier = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mystic' | 'unranked';

type RosterProfile = {
  unitName: string;
  source: string;
  className: string;
  displayClassName: string;
  classImage: string | null;
  portrait: string | null;
  level: number;
  experience: number;
  maxHp: number;
  stats: GrowthRates;
  mountName: string | null;
  mountBondLevel: number | null;
  history: RosterHistory | null;
  comparison: ProjectionRow[];
  score: number | null;
  tier: SummonTier;
  progressionState: ProgressionState | null;
  importedBuild: unknown;
  importedProgression: ClassProgression[];
};
type RosterUnit = RosterProfile & { id: number };
type SavedRosterEntry = { id: string; name: string; unitName: string; detail: string; profile: RosterProfile };

const ROSTER_STORAGE_KEY = 'fe-forge.battle-roster';

@Component({
  selector: 'app-battle-roster',
  imports: [StatHistogramComponent],
  templateUrl: './battle-roster.component.html',
  styleUrl: './battle-roster.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BattleRosterComponent {
  private readonly api = inject(GrowthDataService);
  private readonly spoilers = inject(SpoilerService);
  private readonly seedStorage = inject(SeedSaveStorageService);
  private readonly projectionStorage = inject(ProjectionSaveStorageService);

  private readonly allUnits = toSignal(this.api.getUnits(), { initialValue: [] as Unit[] });
  private readonly classes = toSignal(this.api.getClasses(), { initialValue: [] as UnitClass[] });
  private readonly mounts = toSignal(this.api.getMounts(), { initialValue: [] as Mount[] });
  readonly summoned = signal<RosterUnit[]>([]);
  readonly storageError = signal<string | null>(null);
  readonly detailUnit = signal<RosterUnit | null>(null);
  readonly detailView = signal<'profile' | 'growth' | 'projection'>('profile');
  readonly selectedGrowthLevel = signal(1);
  readonly selectedProjectionStat = signal<StatKey>('hp');
  readonly growthLevel = computed(() => this.detailUnit()?.history?.levels.find((row) => row.level === this.selectedGrowthLevel()) ?? null);
  readonly projectionRow = computed(() => this.detailUnit()?.comparison.find((row) => row.stat === this.selectedProjectionStat()) ?? null);
  readonly statKeys = STAT_KEYS;
  readonly statLabels = STAT_LABELS;
  private nextRosterId = 1;

  constructor() {
    afterNextRender(() => this.restoreRoster());
  }

  readonly summonableUnits = computed<Unit[]>(() => this.api.pickableUnits(this.spoilers.filter(this.allUnits())));

  readonly savedMapperUnits = computed<SavedRosterEntry[]>(() => this.seedStorage.saves().flatMap((save: SeedSave) => {
    const unitName = save.seed.unit;
    if (!unitName) return [];
    const section = save.seed.sections[0];
    const profile = this.profile(unitName, 'Growth Mapper', section?.unitClass ?? ORIGIN_CLASS,
      save.seed.statsLevel ?? 1, save.seed.startStats, section?.mount ?? null, section?.mount ? section.mountLevel : null,
      null, null, structuredClone(save.seed));
    return profile ? [{ id: save.id, name: save.name, unitName: profile.unitName, detail: 'Growth Mapper save', profile }] : [];
  }));

  readonly projectedActualUnits = computed<SavedRosterEntry[]>(() => this.projectionStorage.saves()
    .filter((save) => projectionActuals(save.start).length > 0)
    .flatMap((save) => {
      const actual = projectionActuals(save.start).at(-1)!;
      const currentStep = stepAtLevel(save.start.steps, actual.level);
      const className = currentStep?.unitClass.name ?? save.start.className ?? ORIGIN_CLASS;
      const profile = this.profile(save.start.name, 'Projected Stats', className, actual.level, actual.stats);
      if (profile) {
        profile.mountName = currentStep?.mount?.name ?? null;
        profile.mountBondLevel = currentStep?.mount ? currentStep.bondLevel : null;
        profile.importedBuild = structuredClone(save.start);
        profile.importedProgression = save.start.steps.filter((step) => step.fromLevel <= actual.level).map((step) => ({
          fromLevel: step.fromLevel, className: classLabel(step.unitClass.name, this.findUnit(save.start.name)),
          mountName: step.mount?.name ?? null, bondLevel: step.bondLevel,
        }));
      }
      return profile ? [{
        id: save.id, name: save.name, unitName: profile.unitName, detail: `Actual stats at Lv ${actual.level}`, profile,
      }] : [];
    }));

  summonRandom(seed?: number, config = DEFAULT_PROGRESSION_CONFIG): void {
    const units = this.summonableUnits();
    if (!units.length) return;
    const random = seed === undefined ? Math.random : seededRandom(seed).next;
    const unit = units[Math.floor(random() * units.length)];
    const level = Math.floor(random() * config.maxLevel) + 1;
    const build = this.randomBuild(unit, level, seed ?? Math.floor(random() * 4294967296), config);
    const profile = this.profile(
      unit.name,
      'Character',
      build.className,
      level,
      build.stats,
      build.mount?.name ?? null,
      build.mount ? config.bondLevel : null,
      build.history,
      build.state,
    );
    if (profile) this.addUnit(profile);
  }

  summonSaved(entry: SavedRosterEntry): void {
    this.addUnit({ ...structuredClone(entry.profile), source: entry.detail });
  }

  levelSummoned(id: number, targetLevel: number, config = DEFAULT_PROGRESSION_CONFIG): void {
    const existing = this.summoned().find((entry) => entry.id === id);
    const unit = existing ? this.findUnit(existing.unitName) : null;
    if (!existing || !unit || targetLevel <= existing.level) return;
    const activeClassId = existing.progressionState?.classId ?? this.classes().find((candidate) => candidate.name === existing.className)?.id;
    const activeMountId = existing.progressionState?.mountId ?? this.mounts().find((mount) => mount.name === existing.mountName)?.id;
    const context = this.progressionContext(unit, activeClassId, activeMountId);
    let state = existing.progressionState;
    if (!state) {
      let seed = 2166136261;
      for (const letter of JSON.stringify([existing.unitName, existing.level, existing.stats])) seed = Math.imul(seed ^ letter.charCodeAt(0), 16777619);
      state = createProgression(unit, seed, context, config, {
        level: existing.level, stats: existing.stats,
        unitClass: this.classes().find((candidate) => candidate.name === existing.className) ?? null,
        mount: this.mounts().find((mount) => mount.name === existing.mountName) ?? null,
        bondLevel: existing.mountBondLevel,
        allowClassChanges: existing.source === 'Character',
      });
      if (existing.history) {
        state.distributions = this.historyDistributions(existing.history, existing.level);
        state.visitedClassIds = this.classes().filter((candidate) => existing.history!.progression
          .some((step) => step.className === classLabel(candidate.name, unit))).map((candidate) => candidate.id);
        state.lastChangeLevel = existing.history.progression.at(-1)?.fromLevel ?? existing.level;
      }
    }
    const result = advanceProgression(unit, state, targetLevel, context, config);
    const history = structuredClone(existing.history ?? { startLevel: existing.level, startStats: existing.stats, levels: [],
      progression: existing.importedProgression.length ? existing.importedProgression : [{ fromLevel: existing.level,
        className: existing.displayClassName, mountName: existing.mountName, bondLevel: existing.mountBondLevel }] });
    this.recordLevels(unit, history, result.levels, config);
    const currentClass = this.classes().find((candidate) => candidate.id === result.state.classId);
    const mount = this.mounts().find((candidate) => candidate.id === result.state.mountId);
    const profile = this.profile(unit.name, existing.source, currentClass?.name ?? existing.className, result.state.level,
      result.state.stats, mount?.name ?? null, mount ? result.state.bondLevel ?? config.bondLevel : null, history, result.state,
      existing.importedBuild, existing.importedProgression);
    if (!profile) return;
    const updated = { ...profile, id };
    this.summoned.update((entries) => entries.map((entry) => entry.id === id ? updated : entry));
    if (this.detailUnit()?.id === id) this.detailUnit.set(updated);
    this.persistRoster();
  }

  removeSummoned(id: number): void {
    this.summoned.update((units) => units.filter((unit) => unit.id !== id));
    this.persistRoster();
  }

  openDetails(event: MouseEvent, unit: RosterUnit): void {
    if (!event.ctrlKey || (event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    this.detailView.set('profile');
    this.detailUnit.set(unit);
  }

  openDetailsFromKeyboard(event: KeyboardEvent, unit: RosterUnit): void {
    if (!event.ctrlKey || event.key !== 'Enter') return;
    event.preventDefault();
    this.detailView.set('profile');
    this.detailUnit.set(unit);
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
    this.detailUnit.set(null);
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

  private addUnit(profile: RosterProfile): void {
    this.summoned.update((units) => [...units, { ...profile, id: this.nextRosterId++ }]);
    this.persistRoster();
  }

  private persistRoster(): void {
    const units = this.summoned().map(({ unitName, source, className, level, stats, mountName, mountBondLevel, history, progressionState, importedBuild, importedProgression }) =>
      ({ unitName, source, className, level, stats, mountName, mountBondLevel, history, progressionState, importedBuild, importedProgression }));
    try {
      localStorage.setItem(ROSTER_STORAGE_KEY, JSON.stringify({ version: 1, units }));
      this.storageError.set(null);
    } catch {
      this.storageError.set('Browser storage is unavailable. This roster will not survive a reload.');
    }
  }

  private restoreRoster(): void {
    try {
      const raw = localStorage.getItem(ROSTER_STORAGE_KEY);
      if (!raw) return;
      const stored: unknown = JSON.parse(raw);
      if (!isRecord(stored) || stored['version'] !== 1 || !Array.isArray(stored['units'])) return;
      const restored: RosterUnit[] = [];
      for (const entry of stored['units']) {
        if (!isRecord(entry) || typeof entry['unitName'] !== 'string' || typeof entry['className'] !== 'string'
          || typeof entry['source'] !== 'string' || !validStats(entry['stats'])
          || typeof entry['level'] !== 'number' || !Number.isInteger(entry['level']) || entry['level'] < 1 || entry['level'] > 99
          || !nullableString(entry['mountName']) || !validBond(entry['mountBondLevel'])) continue;
        const history = entry['history'];
        if (history !== null && !validHistory(history, entry['level'])) continue;
        const profile = this.profile(entry['unitName'], entry['source'], entry['className'], entry['level'],
          entry['stats'], entry['mountName'], entry['mountBondLevel'], history,
          validProgressionState(entry['progressionState'], entry['level'], entry['stats']) ? entry['progressionState'] : null,
          entry['importedBuild'] ?? null, validProgression(entry['importedProgression'], entry['level']) ? entry['importedProgression'] : []);
        if (profile) restored.push({ ...profile, id: this.nextRosterId++ });
      }
      this.summoned.set(restored);
    } catch {
      this.storageError.set('The saved battle roster could not be loaded.');
    }
  }

  private progressionContext(unit: Unit, activeClassId?: number, activeMountId?: number): ProgressionContext {
    const fixed = this.api.fixedClassForUnit(unit);
    return {
      classes: this.classes().filter((candidate) => candidate.id === activeClassId || candidate.id === fixed?.id || candidate.rank === 'Master'
        || candidate.rank === 'Divine' || !this.spoilers.isSpoiler(candidate)),
      mounts: this.spoilers.filterKeeping(this.mounts(), activeMountId ?? null),
      canUseClass: (character, candidate) => this.api.canUseClass(character, candidate),
      unlockLevel: classUnlockLevel,
      mountTypeOfClass: (name) => this.api.mountTypeOfClass(name),
      growthUnit: (character) => this.api.withGrowthBonus(character),
    };
  }

  private randomBuild(unit: Unit, targetLevel: number, seed: number, config: ProgressionConfig) {
    const context = this.progressionContext(unit);
    const start = createProgression(unit, seed, context, config);
    const unitClass = this.classes().find((candidate) => candidate.id === start.classId);
    const startMount = this.mounts().find((candidate) => candidate.id === start.mountId);
    const history: RosterHistory = { startLevel: 1, startStats: { ...start.stats }, levels: [], progression: [{
      fromLevel: 1, className: classLabel(unitClass?.name ?? ORIGIN_CLASS, unit),
      mountName: startMount?.name ?? null, bondLevel: startMount ? config.bondLevel : null,
    }] };
    const result = advanceProgression(unit, start, targetLevel, context, config);
    this.recordLevels(unit, history, result.levels, config);
    return { state: result.state, history, stats: result.state.stats,
      className: this.classes().find((candidate) => candidate.id === result.state.classId)?.name ?? ORIGIN_CLASS,
      mount: this.mounts().find((candidate) => candidate.id === result.state.mountId) ?? null };
  }

  private recordLevels(unit: Unit, history: RosterHistory, levels: readonly ProgressionLevel[], config: ProgressionConfig): void {
    for (const row of levels) {
      const activeClass = this.classes().find((candidate) => candidate.id === row.activeClassId);
      const activeMount = this.mounts().find((candidate) => candidate.id === row.activeMountId);
      history.levels.push({ level: row.state.level, className: classLabel(activeClass?.name ?? ORIGIN_CLASS, unit),
        mountName: activeMount?.name ?? null, growth: row.growth, gains: sumGrowth(row.gains, row.transitionGains),
        stats: { ...row.state.stats }, floors: row.floors, transitionGains: row.transitionGains });
      if (row.change) {
        const unitClass = this.classes().find((candidate) => candidate.id === row.state.classId)!;
        const mount = this.mounts().find((candidate) => candidate.id === row.state.mountId);
        history.progression.push({ fromLevel: row.state.level, className: classLabel(unitClass.name, unit),
          mountName: mount?.name ?? null, bondLevel: mount ? config.bondLevel : null });
      }
    }
  }

  private historyDistributions(history: RosterHistory, level: number): Record<StatKey, StatDistribution> {
    return projectDistributions(history.startStats, history.startLevel ?? 1, level, {
      growthAt: (fromLevel) => history.levels.find((row) => row.level === fromLevel + 1)?.growth ?? null,
      floorsAt: (at) => history.levels.find((row) => row.level === at)?.floors ?? null,
    });
  }

  private profile(
    unitName: string,
    source: string,
    className: string,
    level: number,
    inputStats: Partial<Record<StatKey, number | null>> | null,
    mountName: string | null = null,
    mountBondLevel: number | null = null,
    history: RosterHistory | null = null,
    progressionState: ProgressionState | null = null,
    importedBuild: unknown = null,
    importedProgression: ClassProgression[] = [],
  ): RosterProfile | null {
    const unit = this.findUnit(unitName);
    if (!unit) return null;
    const baseStats = baseStatsOf(unit.name) ?? toGrowth(unit);
    const stats = Object.fromEntries(STAT_KEYS.map((stat) => [stat, inputStats?.[stat] ?? baseStats[stat]])) as GrowthRates;
    const imageClassName = className === ORIGIN_CLASS ? (unit.origin === 'God' ? '' : unit.origin) : className;
    const classImage = classIcons(imageClassName).find((icon) => icon.label === unit.gender)?.src ?? null;
    const distributions = history ? baselineDistributions(this.api.withGrowthBonus(unit), level, this.classes(), {
      mounts: this.mounts(), mountTypeOfClass: (name) => this.api.mountTypeOfClass(name),
    }) : null;
    const comparison: ProjectionRow[] = distributions ? STAT_KEYS.map((stat) => {
      const distribution = distributions[stat];
      const summary = summarize(distribution);
      return { stat, actual: stats[stat], distribution, summary,
        zScore: summary.sd > 1e-8 ? (stats[stat] - summary.mean) / summary.sd : null,
        percentile: rankOf(distribution, stats[stat]).percentile };
    }) : [];
    const variance = comparison.reduce((total, row) => total + row.summary.sd ** 2, 0);
    const score = history && importedBuild === null ? (variance > 1e-8
      ? comparison.reduce((total, row) => total + row.actual - row.summary.mean, 0) / Math.sqrt(variance)
      : 0) : null;
    const tier: SummonTier = score === null ? 'unranked' : score >= 3 ? 'mystic' : score >= 2 ? 'legendary'
      : score >= 1.5 ? 'epic' : score >= 1 ? 'rare' : score >= 0.5 ? 'uncommon' : 'common';
    return {
      unitName: unit.name,
      source,
      className,
      displayClassName: classLabel(className, unit),
      classImage,
      portrait: portraitUrl(unit.name),
      level: Math.max(1, level),
      experience: 0,
      maxHp: stats.hp,
      stats,
      mountName,
      mountBondLevel,
      history,
      comparison,
      score,
      tier,
      progressionState,
      importedBuild,
      importedProgression,
    };
  }

  private findUnit(unitName: string): Unit | null {
    const key = characterKey(unitName);
    return this.allUnits().find((unit) => unit.name === unitName)
      ?? this.allUnits().find((unit) => characterKey(unit.name) === key)
      ?? null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validStats(value: unknown): value is GrowthRates {
  return isRecord(value) && STAT_KEYS.every((stat) => typeof value[stat] === 'number' && Number.isFinite(value[stat]));
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function validHistory(value: unknown, level: number): value is RosterHistory {
  const startLevel = isRecord(value) && typeof value['startLevel'] === 'number' ? value['startLevel'] : 1;
  if (!isRecord(value) || !validStats(value['startStats']) || !Array.isArray(value['levels'])
    || !Number.isInteger(startLevel) || startLevel < 1 || startLevel > level || value['levels'].length !== level - startLevel) return false;
  return value['levels'].every((row: unknown, index: number) => isRecord(row) && row['level'] === startLevel + index + 1
    && typeof row['className'] === 'string' && nullableString(row['mountName'])
    && validStats(row['growth']) && validStats(row['gains']) && validStats(row['stats'])
    && (row['floors'] === undefined || row['floors'] === null || validStats(row['floors'])))
    && validProgression(value['progression'], level);
}

function validBond(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5);
}

function validProgression(value: unknown, level: number): value is ClassProgression[] {
  return Array.isArray(value) && value.every((step: unknown) => isRecord(step) && typeof step['fromLevel'] === 'number'
      && Number.isInteger(step['fromLevel']) && step['fromLevel'] >= 1 && step['fromLevel'] <= level
      && typeof step['className'] === 'string' && nullableString(step['mountName'])
      && validBond(step['bondLevel']));
}

function validProgressionState(value: unknown, level: number, stats: GrowthRates): value is ProgressionState {
  if (!isRecord(value) || value['version'] !== 1 || value['level'] !== level || !validStats(value['stats'])
    || !STAT_KEYS.every((stat) => (value['stats'] as GrowthRates)[stat] === stats[stat])
    || typeof value['archetype'] !== 'string' || !Object.keys(DEFAULT_PROGRESSION_CONFIG.archetypes).includes(value['archetype'])
    || typeof value['allowClassChanges'] !== 'boolean' || !validStats(value['modifiers'])
    || (value['bondLevel'] !== undefined && !validBond(value['bondLevel']))
    || (value['lastPromotionLevel'] !== undefined && (typeof value['lastPromotionLevel'] !== 'number'
      || !Number.isInteger(value['lastPromotionLevel']) || value['lastPromotionLevel'] < 1 || value['lastPromotionLevel'] > level))
    || (value['earlyPromotionTier'] !== undefined && (typeof value['earlyPromotionTier'] !== 'number'
      || !Number.isInteger(value['earlyPromotionTier']) || value['earlyPromotionTier'] < 0
      || value['earlyPromotionTier'] >= DEFAULT_PROGRESSION_CONFIG.tiers.length))
    || !Array.isArray(value['visitedClassIds']) || !value['visitedClassIds'].every(Number.isInteger)
    || !isRecord(value['distributions'])) return false;
  return ['progressionRng', 'growthRng', 'lastChangeLevel'].every((key) => typeof value[key] === 'number' && Number.isInteger(value[key]) && value[key] >= 0)
    && ['classId', 'mountId'].every((key) => value[key] === null || typeof value[key] === 'number' && Number.isInteger(value[key]))
    && STAT_KEYS.every((stat) => {
      const distribution = (value['distributions'] as Record<string, unknown>)[stat];
      return isRecord(distribution) && typeof distribution['min'] === 'number' && Number.isInteger(distribution['min'])
        && Array.isArray(distribution['probs']) && distribution['probs'].length > 0 && distribution['probs'].length <= 121
        && distribution['probs'].every((probability: unknown) => typeof probability === 'number' && Number.isFinite(probability) && probability >= 0 && probability <= 1);
    });
}
