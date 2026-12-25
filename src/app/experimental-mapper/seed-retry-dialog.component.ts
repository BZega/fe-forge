import { ChangeDetectionStrategy, Component, HostListener, OnInit, input, output, signal } from '@angular/core';
import { STAT_KEYS, STAT_LABELS } from '../models/growth.models';
import { SeedRetryLevel } from './auto-seed-finder';

@Component({
  selector: 'app-seed-retry-dialog',
  template: `
    <div class="backdrop" (click)="closed.emit()"></div>
    <div class="dialog retry-dialog" role="dialog" aria-modal="true" aria-labelledby="retry-title" aria-describedby="retry-help">
      <header class="dialog-header">
        <div>
          <p class="dialog-eyebrow">Automatic seed search</p>
          <h2 id="retry-title">Select known good level-ups</h2>
        </div>
        <button type="button" class="dialog-close" aria-label="Close" (click)="closed.emit()">&times;</button>
      </header>
      <p id="retry-help" class="dialog-context">Select level-ups you know match your game. Exam results are not used in this search.</p>
      <div class="retry-table-wrap">
        <table class="retry-table">
          <thead><tr><th scope="col">Use</th><th scope="col">Timeline / Level</th>
            @for (stat of statKeys; track stat) { <th scope="col">{{ statLabels[stat] }}</th> }
          </tr></thead>
          <tbody>
            @for (level of levels(); track level.key) {
              <tr>
                <td><input type="checkbox" [checked]="selected().has(level.key)"
                  [attr.aria-label]="'Use ' + level.timeline + ' Lv ' + level.level"
                  (change)="toggle(level.key)" /></td>
                <th scope="row">{{ level.timeline }} · Lv {{ level.level }}</th>
                @for (stat of statKeys; track stat) { <td>{{ level.observed[stat] ? 1 : 0 }}</td> }
              </tr>
            } @empty {
              <tr><td [attr.colspan]="statKeys.length + 2">No recorded level-ups are available.</td></tr>
            }
          </tbody>
        </table>
      </div>
      @if (error()) { <p class="retry-error" role="alert">{{ error() }}</p> }
      <footer class="dialog-footer">
        <button type="button" class="button" (click)="closed.emit()">Cancel</button>
        <button type="button" class="button button--primary" (click)="confirm()">Search selected levels</button>
      </footer>
    </div>
  `,
  styleUrl: '../exam-dialog/exam-dialog.component.scss',
  styles: [`
    .retry-dialog { width: min(840px, 100%); }
    .retry-table-wrap { overflow-x: auto; margin-top: 1rem; }
    .retry-table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
    .retry-table th, .retry-table td { padding: 0.35rem; text-align: center; white-space: nowrap; }
    .retry-table tbody th { text-align: left; }
    .retry-error { color: #ff9a9a; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeedRetryDialogComponent implements OnInit {
  readonly levels = input.required<SeedRetryLevel[]>();
  readonly error = input<string | null>(null);
  readonly closed = output<void>();
  readonly confirmed = output<string[]>();
  readonly selected = signal(new Set<string>());
  readonly statKeys = STAT_KEYS;
  readonly statLabels = STAT_LABELS;

  ngOnInit(): void {
    const levels = this.levels();
    const previous = levels.filter((level) => level.selected);
    this.selected.set(new Set((previous.length ? previous : levels.slice(0, 5)).map((level) => level.key)));
  }

  toggle(key: string): void {
    this.selected.update((selected) => {
      const next = new Set(selected);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  confirm(): void {
    this.confirmed.emit(Array.from(this.selected()));
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.closed.emit();
  }
}
