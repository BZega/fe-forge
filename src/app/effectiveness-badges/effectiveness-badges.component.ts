import { ChangeDetectionStrategy, Component, input } from '@angular/core';

const EFFECTIVENESS_ICONS: Readonly<Record<string, string>> = {
  armored: 'effective_armored',
  beast: 'effective_beast',
  cavalry: 'effective_cavalry',
  dragon: 'effective_dragon',
  flying: 'effective_flying',
  undead: 'effective_undead',
  extraarmored: 'extra_effective_armored',
  extracavalry: 'extra_effective_cavalry',
  extraflying: 'extra_effective_flying',
  extraundead: 'extra_effective_undead',
};

export function effectivenessOf(values: readonly string[], weaponMight = false) {
  return values.map((value) => {
    const raw = value.trim();
    const enhanced = /^extra/i.test(raw) || /^effective\s*\+/i.test(raw);
    const target = raw.replace(/^(?:extra|effective\s*\+?)\s*/i, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2').trim();
    const label = `${enhanced ? 'Effective+' : 'Effective'} ${target}`;
    const iconName = EFFECTIVENESS_ICONS[`${enhanced ? 'extra' : ''}${target.toLowerCase()}`];
    return {
      target, label, enhanced, title: weaponMight ? `${label}: ${enhanced ? 3 : 2}x weapon Might` : label,
      icon: iconName ? `icons/effective/${iconName}.png` : null,
    };
  });
}

@Component({
  selector: '[appEffectivenessBadges]',
  template: `
    @for (effective of entries(); track $index) {
      <span class="effectiveness-badge" role="listitem"
        [class.effectiveness-badge--icon]="effective.icon"
        [class.effectiveness-badge--enhanced]="effective.enhanced"
        [attr.aria-label]="effective.title" [title]="effective.title">
        @if (effective.icon) {
          <img [src]="effective.icon" alt="" aria-hidden="true" />
        } @else {
          {{ effective.target }}
        }
      </span>
    }
  `,
  styles: [`
    :host { display: flex; min-width: 0; flex-wrap: nowrap; gap: 0.2rem; font-weight: 400; }
    .effectiveness-badge {
      max-width: 100%; box-sizing: border-box; overflow-wrap: anywhere;
      border: 1px solid currentColor; border-radius: 4px; padding: 0.2rem 0.4rem;
      font-size: 0.75rem; color: #241306; background: #ffba73;
    }
    .effectiveness-badge--enhanced { color: #241306; background: #ff9999; }
    .effectiveness-badge--icon { display: inline-flex; padding: 0; border: 0; background: transparent; }
    .effectiveness-badge--icon img { display: block; width: 1.5rem; height: 1.5rem; max-width: 100%; object-fit: contain; }
  `],
  host: { role: 'list', 'aria-label': 'Effectiveness' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EffectivenessBadgesComponent {
  readonly entries = input.required<ReturnType<typeof effectivenessOf>>();
}
