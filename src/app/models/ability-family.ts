export interface AbilityFamily { key: string; prefix: string; label: string; order: number; spaced: boolean }

export function abilityFamily(name: string): AbilityFamily {
  const level = /^(.*) (Lv\. (\d+))$/.exec(name);
  if (level) return { key: level[1], prefix: level[1], label: level[2], order: Number(level[3]), spaced: true };
  const mastery = /^(\w+-Magic) Mastery$/.exec(name);
  if (mastery) return { key: mastery[1].replace('-', ' '), prefix: mastery[1], label: 'Mastery', order: 99, spaced: true };
  const faire = /^(\w+)faire$/.exec(name);
  if (faire) return { key: `${faire[1]}s`, prefix: faire[1], label: 'faire', order: 99, spaced: false };
  const plus = /^(.*?)(\+*)$/.exec(name)!;
  return { key: plus[1], prefix: plus[1], label: plus[2], order: plus[2].length, spaced: false };
}
