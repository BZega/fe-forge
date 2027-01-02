import type { Mount } from './growth.models';

/** The route the player is on, which is separate from where a character was recruited. */
export const CAMPAIGN_ROUTES = ['Cai', 'Leda', 'Dietrich', 'Theodora'] as const;
export type CampaignRoute = (typeof CAMPAIGN_ROUTES)[number];

export const SALVATION_ONLY_MOUNTS: ReadonlySet<string> = new Set(['Black Horse', 'Black Bau', 'Red Bau', 'Red Falicorn']);

/**
 * How a mount becomes available:
 * - none: the class has no mount.
 * - base: the zero-growth mount every mounted class has.
 * - ordinary: Cai's route, or any route from Part 3.
 * - salvation: any route from Part 3 only.
 * - signature: any route at any level, for the mount's own rider.
 */
export type MountAccess = 'none' | 'base' | 'ordinary' | 'salvation' | 'signature';

export function mountAccess(mount: Pick<Mount, 'name' | 'type'> | null, ownMountName: string | null): MountAccess {
  if (!mount) return 'none';
  if (mount.name === mount.type) return 'base';
  if (mount.name === ownMountName) return 'signature';
  return SALVATION_ONLY_MOUNTS.has(mount.name) ? 'salvation' : 'ordinary';
}

/** Whether a mount can be ridden for the level-up that reaches `level`. Class compatibility is checked separately. */
export function isMountUnlocked(access: MountAccess, route: CampaignRoute, part3Level: number | null, level: number): boolean {
  if (access === 'none' || access === 'base' || access === 'signature') return true;
  if (part3Level !== null && level >= part3Level) return true;
  return access === 'ordinary' && route === 'Cai';
}
