import { SkillKey } from './models/growth.models';

export interface NavLink {
  path: string;
  label: string;
  description: string;
  icon: SkillKey;
}

export const TOOL_LINKS: readonly NavLink[] = [
  {
    path: '/growth-mapper',
    label: 'Growth Planner',
    icon: 'whiteMagic',
    description:
      'Mark which stats rose on each level up to map your save\'s fixed growth rolls, then replay them through other classes, exams and reclasses to find the path that gets the most out of every level.',
  },
  {
    path: '/calculator',
    label: 'Calculator',
    icon: 'blackMagic',
    description:
      'Stack a unit\'s personal growths with class and mount bonuses to see their true growth rates. Compare two builds side by side to find the strongest combination.',
  },
  {
    path: '/projected-stats',
    label: 'Projected Stats',
    icon: 'bow',
    description:
      'Project a unit\'s stats to any level across a planned class path. See the average, spread and full histogram for every stat, and check how lucky your real stats are.',
  },
  // {
  //   path: '/battle-simulator',
  //   label: 'Battle Simulator',
  //   icon: 'gauntlet',
  //   description: 'Assemble a battle roster from characters and saved Growth Mapper or Projected Stats builds.',
  // },
];

export const RESOURCE_LINKS: readonly NavLink[] = [
  {
    path: '/characters',
    label: 'Characters',
    icon: 'infantry',
    description: 'Every unit\'s personal growths, base stats and recruitment details, with a quality heatmap.',
  },
  {
    path: '/classes',
    label: 'Classes',
    icon: 'sword',
    description: 'Class growth modifiers, abilities and requirements, grouped by rank.',
  },
  {
    path: '/weapons',
    label: 'Weapons',
    icon: 'axe',
    description: 'Weapons, magic and equipment with combat values, requirements, effectiveness and stat bonuses.',
  },
  {
    path: '/abilities',
    label: 'Abilities',
    icon: 'authority',
    description: 'Character and skill abilities grouped by skill, excluding combat arts.',
  },
  {
    path: '/combat-arts',
    label: 'Combat Arts',
    icon: 'sword',
    description: 'Combat arts with descriptions and combat stats, grouped by weapon type.',
  },
  {
    path: '/mounts',
    label: 'Mounts',
    icon: 'riding',
    description: 'Mount growth bonuses and bond levels, grouped by mount type.',
  },
  {
    path: '/battalions',
    label: 'Battalions',
    icon: 'authority',
    description: 'Battalion stat bonuses and the skills they unlock, grouped by type.',
  },
];
