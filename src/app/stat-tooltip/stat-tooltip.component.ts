import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CompactBreakdown } from '../models/stat-display';

@Component({
  selector: 'app-stat-tooltip',
  template: `
    <span class="sheet-description">{{ description() }}</span>
    @let detail = breakdown();
    <span class="sheet-description sheet-description--stats">Base Value {{ detail?.base ?? '0' }}@for (bonus of detail?.bonuses ?? []; track bonus.label) {<span>{{ ' ' + bonus.label + ' ' }}<span [class.stat-popover-bonus]="bonus.highlighted">{{ bonus.value }}</span></span>}@if (detail?.minimum) {<span> Minimum 0</span>}</span>
  `,
  styles: [`
    :host {
      position: absolute;
      top: 100%;
      left: 0;
      z-index: 30;
      display: block;
      box-sizing: border-box;
      width: var(--stat-tooltip-width, calc(200% + 0.8rem));
      margin: 0;
      padding: 0.6rem 0.75rem;
      border: 1px solid var(--gold-line);
      border-radius: 6px;
      background: #102629;
      box-shadow: 0 12px 28px rgb(0 0 0 / 55%);
      visibility: hidden;
      white-space: normal;
      pointer-events: none;
    }
    .sheet-description {
      display: block;
      margin: 0 0 0.5rem;
      color: #fff;
      font-size: 0.76rem;
      line-height: 1.45;
    }
    .sheet-description:last-child { margin-bottom: 0; }
    .sheet-description--stats { font-variant-numeric: tabular-nums; }
    .stat-popover-bonus { color: var(--accent); }
  `],
  host: { role: 'tooltip', '[attr.id]': 'id()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatTooltipComponent {
  readonly id = input.required<string>();
  readonly description = input.required<string>();
  readonly breakdown = input<CompactBreakdown | null>();
}
