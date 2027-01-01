import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CompactBreakdown } from '../models/stat-display';

@Component({
  selector: 'app-stat-tooltip',
  template: `
    @if (heading(); as title) {<span class="sheet-description stat-tooltip-heading">{{ title }}</span>}
    <span class="sheet-description">{{ description() }}</span>
    @let detail = breakdown();
    @if (showStats()) {
    <span class="sheet-description sheet-description--stats"><span class="stat-tooltip-pair">Base Value <span class="stat-tooltip-value">{{ detail?.base ?? '0' }}</span></span>@for (bonus of detail?.bonuses ?? []; track bonus.label) {{{ ' ' }}<span class="stat-tooltip-pair">{{ bonus.label + ' ' }}<span class="stat-tooltip-value" [class.stat-popover-bonus]="bonus.highlighted">{{ bonus.value }}</span></span>}@if (detail?.minimum) {{{ ' ' }}<span class="stat-tooltip-pair">Minimum <span class="stat-tooltip-value">0</span></span>}</span>
    }
  `,
  styles: [`
    :host {
      position: absolute;
      top: 100%;
      left: 0;
      z-index: 40;
      display: block;
      box-sizing: border-box;
      width: max-content;
      max-width: var(--stat-tooltip-max-width, min(26rem, calc(100vw - 2rem)));
      margin: 0;
      padding: 0.6rem 0.75rem;
      border: 1px solid var(--detail-panel-border);
      border-radius: 0;
      background: var(--detail-panel-fill);
      box-shadow: var(--detail-panel-shadow);
      visibility: hidden;
      white-space: normal;
      pointer-events: none;
    }
    :host::before {
      content: '';
      position: absolute;
      top: -0.34rem;
      left: 1rem;
      width: 0.6rem;
      height: 0.6rem;
      border-top: 1px solid var(--detail-panel-border);
      border-left: 1px solid var(--detail-panel-border);
      background: var(--detail-panel-pointer);
      transform: rotate(45deg);
    }
    .sheet-description {
      display: block;
      max-width: var(--stat-tooltip-text-width, 13rem);
      margin: 0 0 0.5rem;
      color: #fff;
      font-family: var(--font-sheet);
      font-size: 0.9rem;
      font-weight: 400;
      letter-spacing: normal;
      line-height: 1.35;
      text-align: left;
      text-transform: none;
    }
    .sheet-description:last-child { margin-bottom: 0; }
    .sheet-description--stats {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      column-gap: 0.75rem;
      row-gap: 0.1rem;
      max-width: none;
      font-variant-numeric: tabular-nums;
    }
    .stat-tooltip-pair { white-space: nowrap; }
    .stat-tooltip-heading { margin-bottom: 0.25rem; color: var(--metal-bright); font-family: var(--font-sheet); font-size: 0.82rem; font-weight: 700; }
    .stat-tooltip-value { margin-left: 0.3rem; font-size: 0.92rem; font-weight: 600; }
    .stat-popover-bonus { color: var(--accent); }
    :host(.stat-tooltip--stats) .sheet-description--stats {
      max-width: none;
      font-size: 0.85rem;
    }
    :host(.stat-tooltip--stats) .stat-tooltip-value {
      font-size: 1rem;
    }
    :host(.stat-tooltip--stats) .stat-popover-bonus { color: var(--accent); }
  `],
  host: { role: 'tooltip', '[attr.id]': 'id()', '[class.stat-tooltip--stats]': 'showStats()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatTooltipComponent {
  readonly id = input.required<string>();
  readonly description = input.required<string>();
  readonly breakdown = input<CompactBreakdown | null>();
  /** Optional title line, e.g. a Bloodmark name. */
  readonly heading = input<string | null>(null);
  /** Non-stat tooltips (such as Bloodmarks) omit the Base Value line. */
  readonly showStats = input(true);
}
