import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ENEMY_ARCHETYPES, generateArenaEnemies } from '../models/arena-enemies';
import { GrowthDataService } from '../services/growth-data.service';
import { BattleRosterService } from '../services/battle-roster.service';
import { BattleGoldService } from '../services/battle-gold.service';
import { BattleArenaComponent } from './battle-arena.component';

describe('BattleArenaComponent', () => {
  it('rolls enemy stats reproducibly along the configured class path', async () => {
    const api = new GrowthDataService();
    const units = await firstValueFrom(api.getUnits());
    const classes = await firstValueFrom(api.getClasses());
    const mounts = await firstValueFrom(api.getMounts());
    const path = ENEMY_ARCHETYPES.find((entry) => entry.character === 'Dietrich')!;
    const roll = (level: number, seed: number) => generateArenaEnemies(level, seed, 1, units, classes, mounts,
      (name) => api.mountTypeOfClass(name), (unit) => api.withGrowthBonus(unit), [path])[0];
    expect(roll(4, 123).className).toBe('Noble/Commoner');
    expect(roll(5, 123).className).toBe('Gladiator');
    expect(roll(20, 123).className).toBe('Myrmidon');
    expect(roll(25, 123)).toEqual(roll(25, 123));
    expect(roll(25, 123).stats).not.toEqual(roll(25, 456).stats);
    const flying = ENEMY_ARCHETYPES.find((entry) => entry.character === 'Catania')!;
    const enemy = generateArenaEnemies(20, 2, 1, units, classes, mounts,
      (name) => api.mountTypeOfClass(name), (unit) => api.withGrowthBonus(unit), [flying])[0];
    expect(enemy.className).toBe('Winged Soldier');
    expect(mounts.find((mount) => mount.name === enemy.mountName)?.type).toBe(api.mountTypeOfClass(enemy.className));
    for (const archetype of ENEMY_ARCHETYPES) {
      const generated = generateArenaEnemies(60, 42, 1, units, classes, mounts,
        (name) => api.mountTypeOfClass(name), (unit) => api.withGrowthBonus(unit), [archetype])[0];
      expect(generated.className).withContext(archetype.character).toBe(archetype.path.at(-1)!.className);
      expect(generated.level).toBe(60);
      for (const step of archetype.path) {
        const unitClass = classes.find((entry) => entry.name === step.className);
        expect(unitClass).withContext(`${archetype.character}: ${step.className}`).toBeDefined();
        const type = api.mountTypeOfClass(step.className);
        if (type !== 'None') {
          expect(mounts.some((mount) => mount.type === type && mount.bondLevels.length > 0))
            .withContext(`${archetype.character}: ${step.className} mount`).toBeTrue();
        }
      }
    }
  });

  it('renders an 8x8 tactical grid with five deployment spots', () => {
    TestBed.configureTestingModule({ imports: [BattleArenaComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(BattleArenaComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.textContent).toContain('Preparation');
    expect(host.querySelectorAll('.chessboard .tile').length).toBe(64);
    expect(host.querySelectorAll('.deployment-spot').length).toBe(5);
    expect(host.querySelectorAll('.tile--ally, .tile--enemy, .tile--dark').length).toBe(0);
  });

  it('deploys unique roster units, scales enemies to the party average, and switches maps', () => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [BattleArenaComponent], providers: [provideRouter([])] });
    const roster = TestBed.inject(BattleRosterService);
    const first = roster.summonRandom(101)!;
    const second = roster.summonRandom(202)!;
    const balance = TestBed.inject(BattleGoldService).available();
    const fixture = TestBed.createComponent(BattleArenaComponent);
    const arena = fixture.componentInstance;
    fixture.detectChanges();
    arena.openDeployment(0);
    arena.confirmDeployment([first.characterOid]);
    fixture.detectChanges();
    expect(arena.enemies().length).toBe(5);
    expect(arena.enemies().every((enemy) => enemy.level === first.level)).toBeTrue();
    expect(fixture.nativeElement.querySelectorAll('.enemy-token').length).toBe(5);
    arena.openDeployment(1);
    expect(arena.pickerGroups()[0].items.find((item) => item.id === first.characterOid)?.locked).toBe('Already deployed');
    arena.confirmDeployment([first.characterOid]);
    expect(arena.deployedCount()).toBe(1);
    arena.confirmDeployment([second.characterOid]);
    fixture.detectChanges();
    const average = Math.round((first.level + second.level) / 2);
    expect(arena.averageLevel()).toBe(average);
    expect(arena.enemies().every((enemy) => enemy.level === average)).toBeTrue();
    expect(TestBed.inject(BattleGoldService).available()).toBe(balance);
    arena.mapId.set('lakeside');
    fixture.detectChanges();
    expect(arena.tiles().filter((tile) => tile.terrain === 'water').length).toBeGreaterThan(0);
    expect(fixture.nativeElement.querySelectorAll('.deployment-spot').length).toBe(5);
    arena.openDeployment(0);
    arena.confirmDeployment([]);
    expect(arena.deployedCount()).toBe(1);
    expect(arena.averageLevel()).toBe(second.level);
  });
});
