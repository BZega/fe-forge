import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CompactBreakdown } from '../models/stat-display';
import { StatTooltipComponent } from '../stat-tooltip/stat-tooltip.component';

export interface StatRowItem {
  label: string;
  value: string;
  tone: 'positive' | 'negative' | 'zero' | 'base';
  wide?: boolean;
  detail?: string;
  description?: string;
  breakdown?: CompactBreakdown;
  boosted?: boolean;
}

@Component({
  selector: 'app-stat-rows',
  imports: [StatTooltipComponent],
  template: `
    <ul class="stat-rows" [class.stat-rows--split]="split()" [style.--split-rows]="splitRows()">
      @for (item of items(); track item.label) {
        <li class="stat-row" [class.stat-row--wide]="item.wide" [class.stat-with-popover]="!!item.breakdown" [class.stat-with-popover--right]="split() && $index >= splitRows()" [attr.tabindex]="item.breakdown ? 0 : null" [attr.aria-describedby]="item.breakdown ? tooltipId() + '-' + $index : null" (keydown.escape)="$any($event.currentTarget).blur()" [attr.data-tone]="item.tone" [attr.title]="item.breakdown ? null : item.detail ?? null">
          <span class="stat-row-label">{{ item.label }}</span>
          <span class="stat-row-value" [class.stat-bonus]="item.boosted">{{ item.value }}</span>
          @if (item.breakdown) {
            <app-stat-tooltip [id]="tooltipId() + '-' + $index" [description]="item.description ?? ''" [breakdown]="item.breakdown" />
          }
        </li>
      }
    </ul>
  `,
  styleUrls: ['../styles/stat-popover.scss', './stat-rows.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatRowsComponent {
  readonly tooltipId = input('stat-rows');
  readonly items = input.required<readonly StatRowItem[]>();
  readonly split = input(false);
  readonly splitRows = input(4);
}