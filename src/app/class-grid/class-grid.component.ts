import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { classIcons } from '../icon-links';
import { classLabel, ClassRank, FEMALE_ONLY_CLASS_NAMES, Unit, UnitClass } from '../models/growth.models';
import { GrowthDataService } from '../services/growth-data.service';
import { SpoilerService } from '../services/spoiler.service';

const GROUPS = [
  { label: 'Gladiators', names: [
    'Gladiator', 'Myrmidon', 'Brigand', 'Pugilist', 'Shido', 'Dancer', 'Warrior', 'Blacksmith',
    'Swordmaster', 'High Savant', 'Battlemaster', 'War Monk', 'The Blade', 'The Apsara', 'The Eternal', 'The Godhand',
  ] },
  { label: 'Hunters', names: [
    'Hunter', 'Archer', 'Rogue', 'Sniper', 'Forest Knight', 'Ranger',
    'Bow Adept', 'Bow Knight', 'Shadow Seeker', 'Trickster', 'The Calamity',
  ] },
  { label: 'Soldiers', names: [
    'Soldier', 'Armored Knight', 'Light Cavalry', 'Charioteer', 'Guardian', 'Dreadnought',
    'Bardinger', 'Cataphract', 'Elephant Rider', 'Sentinel', 'Castle Knight', 'Orichaldia',
    'Great Knight', 'Seere', 'The Trident', 'The Cavalier',
  ] },
  { label: 'Fliers', names: [
    'Ornius Rider', 'Armored Ornius Rider', 'Winged Soldier', 'Caladrius', 'Dragoon',
    'Celestial Trooper', 'Bau Lord', 'Badhbh Cath',
  ] },
  { label: 'Mages', names: [
    'Diviner', 'Shaman', 'Priest', 'Ovate', 'Bishop', 'Troubadour',
    'Druid', 'Wiseman', 'Valkyrium', 'Awakened', 'The Avatar',
  ] },
] as const;

const RANKS: readonly ClassRank[] = ['Beginner', 'Speciality', 'Advanced', 'Master', 'Divine'];

@Component({
  selector: 'app-class-grid',
  imports: [NgTemplateOutlet],
  templateUrl: './class-grid.component.html',
  styleUrl: './class-grid.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClassGridComponent {
  private readonly api = inject(GrowthDataService);
  private readonly spoilers = inject(SpoilerService);
  private readonly classes = toSignal(this.api.getClasses(), { initialValue: [] as UnitClass[] });

  readonly unit = input.required<Unit>();
  readonly ownedClassIds = input<readonly number[]>([]);
  readonly currentClassId = input<number | null>(null);
  readonly editable = input(false);
  readonly classSelected = output<UnitClass>();

  readonly groups = GROUPS;
  readonly ranks = RANKS;
  readonly base = computed(() => this.classes().find((entry) => entry.rank === 'Base') ?? null);
  readonly rows = computed(() => this.ranks.map((rank) => ({
    rank,
    groups: this.groups.map((group) => group.names.flatMap((name) => {
      const entry = this.classes().find((candidate) => candidate.name === name && candidate.rank === rank);
      return entry && (this.unit().gender === 'Female' || !FEMALE_ONLY_CLASS_NAMES.has(entry.name))
        && (!this.spoilers.isSpoiler(entry) || this.isOwned(entry) || entry.id === this.currentClassId()) ? [entry] : [];
    })),
  })));

  isOwned(entry: UnitClass): boolean {
    return entry.rank === 'Base' || entry.id === this.currentClassId() || this.ownedClassIds().includes(entry.id);
  }

  canSelect(entry: UnitClass): boolean {
    return this.editable() && this.api.canUseClass(this.unit(), entry);
  }

  label(entry: UnitClass): string {
    return classLabel(entry.name, this.unit());
  }

  icon(entry: UnitClass): string | null {
    const icons = classIcons(this.label(entry));
    return (icons.find((icon) => icon.label === this.unit().gender) ?? icons[0])?.src ?? null;
  }

  initials(entry: UnitClass): string {
    return this.label(entry).split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  }
}
