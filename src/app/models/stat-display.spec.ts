import { buildBreakdown, compactBreakdown, growthBreakdown, hasStatBonus, statBreakdown } from './stat-display';

describe('stat display', () => {
  it('formats assigned and other bonuses separately, including zero and penalties', () => {
    expect(statBreakdown(10, 3, 4, 6)).toBe('Base Value 10; Class +3; Assigned +4; Modifier +6');
    expect(statBreakdown('unknown', -2)).toBe('Base Value unknown; Class -2; Assigned +0; Modifier +0');
    expect(growthBreakdown(40, -5, 10, 20)).toBe('Base Value 40%; Class -5%; Assigned +10%; Modifier +20%');
    expect(statBreakdown(1, -5, 0, 0, true)).toContain('Class -5; Assigned +0; Modifier +0; Minimum 0');
  });

  it('highlights only positive non-class modifiers', () => {
    expect(hasStatBonus(3)).toBeTrue();
    expect(hasStatBonus(4)).toBeTrue();
    expect(hasStatBonus(0)).toBeFalse();
    expect(hasStatBonus(-2)).toBeFalse();
  });

  it('omits zero bonuses from compact breakdowns while retaining penalties', () => {
    expect(compactBreakdown(10)).toEqual({ base: '10', bonuses: [] });
    expect(compactBreakdown('—').base).toBe('0');
    expect(compactBreakdown('--').base).toBe('0');
    expect(compactBreakdown(10, 0, 4, 6)).toEqual({ base: '10', bonuses: [
      { label: 'Assigned', value: '+4', highlighted: true },
      { label: 'Modifier', value: '+6', highlighted: true },
    ] });
    expect(compactBreakdown(40, -5, -2, 20, '%')).toEqual({ base: '40%', bonuses: [
      { label: 'Class', value: '-5%', highlighted: false },
      { label: 'Assigned', value: '-2%', highlighted: false },
      { label: 'Modifier', value: '+20%', highlighted: true },
    ] });
    expect(compactBreakdown(1, -5, 0, 0, '', true).minimum).toBeTrue();
  });

  it('attributes Build threshold gains to assigned and modifier Strength, then adds direct Build bonuses', () => {
    expect(buildBreakdown(12, 2, 1, 4, 0)).toEqual({ base: '2', bonuses: [
      { label: 'Assigned', value: '+1', highlighted: true },
    ] });
    expect(buildBreakdown(12, 2, 5, 10, 0)).toEqual({ base: '2', bonuses: [
      { label: 'Assigned', value: '+1', highlighted: true },
      { label: 'Modifier', value: '+2', highlighted: true },
    ] });
    expect(buildBreakdown(12, 2, 1, 5, 10)).toEqual({ base: '2', bonuses: [
      { label: 'Assigned', value: '+1', highlighted: true },
      { label: 'Modifier', value: '+11', highlighted: true },
    ] });
    expect(buildBreakdown(0, 0, 5, 0, 0)).toEqual({ base: '1', bonuses: [] });
    expect(buildBreakdown(1, -5, 10, 0, 0)).toEqual({ base: '1', bonuses: [] });
  });
});
