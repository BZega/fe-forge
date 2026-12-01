import { Injectable } from '@angular/core';
import { Observable, of } from 'rxjs';
import spoilerCatalogData from '../data/spoiler-catalog.json';

export interface SpoilerCatalogEntry {
  name: string;
  rank?: string;
}

const BOOSTED_VARIANT_NAMES: ReadonlySet<string> = new Set(['Mu*']);

@Injectable({ providedIn: 'root' })
export class SpoilerCatalogService {
  private readonly units: SpoilerCatalogEntry[] = spoilerCatalogData.units.map((name) => ({ name }));
  private readonly classes: SpoilerCatalogEntry[] = spoilerCatalogData.classes;
  private readonly mounts: SpoilerCatalogEntry[] = spoilerCatalogData.mounts.map((name) => ({ name }));

  getUnits(): Observable<SpoilerCatalogEntry[]> {
    return of(this.units);
  }

  getClasses(): Observable<SpoilerCatalogEntry[]> {
    return of(this.classes);
  }

  getMounts(): Observable<SpoilerCatalogEntry[]> {
    return of(this.mounts);
  }

  pickableUnits<T extends SpoilerCatalogEntry>(units: readonly T[]): T[] {
    return units.filter((unit) => !BOOSTED_VARIANT_NAMES.has(unit.name));
  }
}
