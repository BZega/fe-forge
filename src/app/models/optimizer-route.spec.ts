import { CAMPAIGN_ROUTES, CampaignRoute, isMountUnlocked, mountAccess } from './optimizer-route';

describe('optimizer mount rules', () => {
  const PART_3 = 45;
  const mount = (name: string, type: 'Horse' | 'Pegasus' | 'Bau') => ({ name, type });
  const unlocked = (name: string, type: 'Horse' | 'Pegasus' | 'Bau', own: string | null, route: CampaignRoute, part3: number | null, level: number) =>
    isMountUnlocked(mountAccess(mount(name, type), own), route, part3, level);

  it('always allows the base mount', () => {
    for (const route of CAMPAIGN_ROUTES) {
      expect(unlocked('Horse', 'Horse', null, route, null, 1)).toBeTrue();
      expect(unlocked('Horse', 'Horse', null, route, PART_3, PART_3)).toBeTrue();
    }
  });

  it('opens ordinary mounts early on Cai\'s route only, and to every route from Part 3', () => {
    for (const route of CAMPAIGN_ROUTES) {
      for (const name of ['Wild Horse', 'Rocinan']) {
        expect(unlocked(name, 'Horse', null, route, PART_3, PART_3 - 1)).toBe(route === 'Cai');
        expect(unlocked(name, 'Horse', null, route, PART_3, PART_3)).toBeTrue();
        expect(unlocked(name, 'Horse', null, route, PART_3, PART_3 + 1)).toBeTrue();
        expect(unlocked(name, 'Horse', null, route, null, 99)).toBe(route === 'Cai');
      }
    }
  });

  it('keeps the four Salvation Arc mounts closed before Part 3, even on Cai\'s route', () => {
    const salvation = [['Black Horse', 'Horse'], ['Black Bau', 'Bau'], ['Red Bau', 'Bau'], ['Red Falicorn', 'Pegasus']] as const;
    for (const route of CAMPAIGN_ROUTES) {
      for (const [name, type] of salvation) {
        expect(unlocked(name, type, null, route, PART_3, PART_3 - 1)).toBeFalse();
        expect(unlocked(name, type, null, route, PART_3, PART_3)).toBeTrue();
        expect(unlocked(name, type, null, route, null, 99)).toBeFalse();
      }
    }
  });

  it('gives Io and Alexandra their own mount everywhere, but not each other\'s', () => {
    for (const route of CAMPAIGN_ROUTES) {
      expect(unlocked('Rocinan', 'Horse', 'Rocinan', route, PART_3, 1)).toBeTrue();
      expect(unlocked('Bucephalus', 'Pegasus', 'Bucephalus', route, null, 1)).toBeTrue();
      expect(unlocked('Bucephalus', 'Pegasus', 'Rocinan', route, PART_3, 1)).toBe(route === 'Cai');
    }
  });
});
