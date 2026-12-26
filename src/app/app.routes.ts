import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Fire Emblem Forge',
    loadComponent: () =>
      import('./home-page/home-page.component').then((m) => m.HomePageComponent),
  },
  {
    path: 'growth-mapper',
    data: { spoilerData: 'builds', footerInContent: 'desktop' },
    title: 'Growth Planner',
    loadComponent: () =>
      import('./seed-mapper-page/seed-mapper-page.component').then(
        (m) => m.SeedMapperPageComponent,
      ),
  },
  {
    // Keep the former experimental URL working.
    path: 'growth-mapper/experimental',
    data: { spoilerData: 'builds', experimental: true, footerInContent: 'desktop' },
    title: 'Growth Planner',
    loadComponent: () =>
      import('./seed-mapper-page/seed-mapper-page.component').then(
        (m) => m.SeedMapperPageComponent,
      ),
  },
  { path: 'seed-mapper', redirectTo: 'growth-mapper' },
  {
    path: 'calculator',
    data: { spoilerData: 'builds' },
    title: 'Growth Calculator',
    loadComponent: () =>
      import('./calculator-page/calculator-page.component').then(
        (m) => m.CalculatorPageComponent,
      ),
  },
  {
    path: 'projected-stats',
    data: { spoilerData: 'builds' },
    title: 'Projected Stats',
    loadComponent: () =>
      import('./projected-stats-page/projected-stats-page.component').then(
        (m) => m.ProjectedStatsPageComponent,
      ),
  },
  {
    path: 'battle-simulator',
    data: { spoilerData: 'builds' },
    title: 'Battle Simulator',
    loadComponent: () =>
      import('./battle-simulator-page/battle-simulator-page.component').then(
        (m) => m.BattleSimulatorPageComponent,
      ),
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'Battle Simulator · Storefront',
        loadComponent: () =>
          import('./battle-storefront/battle-storefront.component').then(
            (m) => m.BattleStorefrontComponent,
          ),
      },
      {
        path: 'summon',
        title: 'Battle Simulator · Summon',
        loadComponent: () =>
          import('./battle-roster/battle-roster.component').then(
            (m) => m.BattleRosterComponent,
          ),
      },
      {
        path: 'arena',
        title: 'Battle Simulator · Storefront',
        loadComponent: () =>
          import('./battle-storefront/battle-storefront.component').then(
            (m) => m.BattleStorefrontComponent,
          ),
      },
      // {
      //   path: 'arena',
      //   title: 'Battle Simulator · Arena',
      //   loadComponent: () =>
      //     import('./battle-arena/battle-arena.component').then(
      //       (m) => m.BattleArenaComponent,
      //     ),
      // },
    ],
  },
  {
    path: 'characters',
    data: { spoilerData: 'units', footerInContent: true },
    title: 'Characters',
    loadComponent: () =>
      import('./units-page/units-page.component').then((m) => m.UnitsPageComponent),
  },
  {
    path: 'characters/:id',
    data: { spoilerData: 'builds' },
    title: 'Character',
    loadComponent: () =>
      import('./character-page/character-page.component').then(
        (m) => m.CharacterPageComponent,
      ),
  },
  {
    path: 'classes',
    data: { spoilerData: 'classes', footerInContent: true },
    title: 'Classes',
    loadComponent: () =>
      import('./classes-page/classes-page.component').then(
        (m) => m.ClassesPageComponent,
      ),
  },
  {
    path: 'classes/:id',
    data: { spoilerData: 'classes' },
    title: 'Class',
    loadComponent: () =>
      import('./class-page/class-page.component').then((m) => m.ClassPageComponent),
  },
  {
    path: 'mounts',
    data: { spoilerData: 'mounts', footerInContent: true },
    title: 'Mounts',
    loadComponent: () =>
      import('./mounts-page/mounts-page.component').then((m) => m.MountsPageComponent),
  },
  {
    path: 'battalions',
    data: { footerInContent: true },
    title: 'Battalions',
    loadComponent: () =>
      import('./battalions-page/battalions-page.component').then(
        (m) => m.BattalionsPageComponent,
      ),
  },
  {
    path: 'weapons',
    title: 'Weapons',
    loadComponent: () =>
      import('./weapons-page/weapons-page.component').then((m) => m.WeaponsPageComponent),
  },
  {
    path: 'abilities',
    title: 'Abilities',
    data: { catalogKind: 'abilities' },
    loadComponent: () =>
      import('./abilities-page/abilities-page.component').then((m) => m.AbilitiesPageComponent),
  },
  {
    path: 'combat-arts',
    title: 'Combat Arts',
    data: { catalogKind: 'combatArts' },
    loadComponent: () =>
      import('./abilities-page/abilities-page.component').then((m) => m.AbilitiesPageComponent),
  },
  { path: '**', redirectTo: '' },
];
