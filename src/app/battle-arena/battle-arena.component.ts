import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { generateArenaEnemies } from '../models/arena-enemies';
import { Mount, STAT_KEYS, STAT_LABELS, Unit, UnitClass } from '../models/growth.models';
import { PickerDialogComponent, PickerGroup } from '../picker-dialog/picker-dialog.component';
import { BattleRosterService } from '../services/battle-roster.service';
import { GrowthDataService } from '../services/growth-data.service';

type Terrain = 'plain' | 'forest' | 'water' | 'mountain' | 'fort';
interface ArenaMap { id: string; name: string; rows: readonly string[] }

const MAPS: readonly ArenaMap[] = [
  { id: 'woodland', name: 'Woodland Pass', rows: [
    '........', '.ff..ff.', '.ff..f..', '..f..f..', '...mm...', '.ff..ff.', '.f....f.', '........',
  ] },
  { id: 'lakeside', name: 'Lakeside Crossing', rows: [
    '........', '..wwww..', '.fwwwwf.', '.f.ww.f.', '...ww...', '.ff..ff.', '..m..m..', '........',
  ] },
  { id: 'highlands', name: 'Highland Fort', rows: [
    '........', '.mmhhmm.', '..m..m..', '.ff..ff.', '.m....m.', '.m.ff.m.', '..f..f..', '........',
  ] },
];
const TERRAIN: Record<string, Terrain> = { '.': 'plain', f: 'forest', w: 'water', m: 'mountain', h: 'fort' };
const TERRAIN_MARKS: Record<Terrain, string> = { plain: '', forest: '♣', water: '≈', mountain: '▲', fort: '▣' };
const FILES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;

@Component({
  selector: 'app-battle-arena',
  imports: [PickerDialogComponent, RouterLink],
  templateUrl: './battle-arena.component.html',
  styleUrl: './battle-arena.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BattleArenaComponent {
  private readonly roster = inject(BattleRosterService);
  private readonly api = inject(GrowthDataService);
  private readonly units = toSignal(this.api.getUnits(), { initialValue: [] as Unit[] });
  private readonly classes = toSignal(this.api.getClasses(), { initialValue: [] as UnitClass[] });
  private readonly mounts = toSignal(this.api.getMounts(), { initialValue: [] as Mount[] });
  private readonly enemySeed = signal(Math.floor(Math.random() * 4294967296));
  readonly maps = MAPS;
  readonly mapId = signal(MAPS[0].id);
  readonly deployment = signal<(string | null)[]>([null, null, null, null, null]);
  readonly pickerSlot = signal<number | null>(null);
  readonly selectedEnemy = signal<number | null>(null);
  readonly summoned = this.roster.summoned;
  readonly statKeys = STAT_KEYS;
  readonly statLabels = STAT_LABELS;
  readonly deployed = computed(() => this.deployment().map((oid) => this.roster.getByOid(oid)));
  readonly deployedCount = computed(() => this.deployed().filter((unit) => unit !== null).length);
  readonly averageLevel = computed(() => {
    const party = this.deployed().filter((unit) => unit !== null);
    return party.length ? Math.round(party.reduce((sum, unit) => sum + unit.level, 0) / party.length) : null;
  });
  readonly enemiesResult = computed(() => {
    const level = this.averageLevel();
    if (level === null) return { enemies: [], error: null };
    try {
      return { enemies: generateArenaEnemies(level, this.enemySeed(), 5, this.units(), this.classes(), this.mounts(),
        (name) => this.api.mountTypeOfClass(name), (unit) => this.api.withGrowthBonus(unit)), error: null };
    } catch (error) {
      return { enemies: [], error: error instanceof Error ? error.message : 'Could not generate enemies.' };
    }
  });
  readonly enemies = computed(() => this.enemiesResult().enemies);
  readonly inspectedEnemy = computed(() => this.enemies().find((enemy) => enemy.id === this.selectedEnemy()) ?? null);
  readonly pickerGroups = computed<PickerGroup[]>(() => {
    const slot = this.pickerSlot();
    return [{ label: '', items: this.summoned().map((unit) => ({
      id: unit.characterOid, name: unit.unitName,
      description: `${unit.displayClassName} · Lv ${unit.level} · ${unit.tier}`,
      family: 'deployment',
      locked: this.deployment().some((oid, index) => oid === unit.characterOid && index !== slot) ? 'Already deployed' : undefined,
    })) }];
  });
  readonly pickerSelection = computed(() => {
    const slot = this.pickerSlot();
    const oid = slot === null ? null : this.deployment()[slot];
    return oid ? [oid] : [];
  });
  readonly tiles = computed(() => {
    const map = MAPS.find((entry) => entry.id === this.mapId()) ?? MAPS[0];
    return map.rows.flatMap((line, row) => [...line].map((symbol, col) => {
      const terrain = TERRAIN[symbol] ?? 'plain';
      return { id: `${FILES[col]}${8 - row}`, terrain, mark: TERRAIN_MARKS[terrain],
        deployment: row === 7 && col >= 1 && col <= 5 ? col - 1 : null,
        enemy: row === 0 && col >= 1 && col <= 5 ? col - 1 : null };
    }));
  });

  setMap(event: Event): void {
    const id = (event.target as HTMLSelectElement).value;
    if (MAPS.some((map) => map.id === id)) this.mapId.set(id);
  }
  openDeployment(slot: number): void { this.pickerSlot.set(slot); }
  confirmDeployment(names: string[]): void {
    const slot = this.pickerSlot();
    if (slot === null) return;
    const oid = names[0] ?? null;
    if (oid && (!this.roster.getByOid(oid) || this.deployment().some((entry, index) => index !== slot && entry === oid))) return;
    if (this.deployment()[slot] !== oid) {
      this.deployment.update((slots) => slots.map((entry, index) => index === slot ? oid : entry));
      this.rerollEnemies();
    }
    this.pickerSlot.set(null);
  }
  rerollEnemies(): void {
    this.enemySeed.set(Math.floor(Math.random() * 4294967296));
    this.selectedEnemy.set(null);
  }
  onImageError(event: Event): void { (event.target as HTMLImageElement).hidden = true; }
}
