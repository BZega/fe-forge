import { ChangeDetectionStrategy, Component, HostListener, input, output } from '@angular/core';
import { formatSeed } from '../models/deterministic-growth';
import { SeedFinderNotice } from './auto-seed-finder';

/** Announces the end of an automatic seed search: the seed found, or that no seed matches. */
@Component({
  selector: 'app-seed-notice-dialog',
  template: `
    @let found = notice().kind === 'found';
    <div class="backdrop" (click)="closed.emit()"></div>
    <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="seed-notice-title" aria-describedby="seed-notice-message">
      <header class="dialog-header">
        <div>
          <p class="dialog-eyebrow">Automatic seed search</p>
          <h2 id="seed-notice-title">{{ found ? 'Seed found' : notice().kind === 'ambiguous' ? 'Multiple candidates found' : 'No candidates found' }}</h2>
        </div>
        <button type="button" class="dialog-close" aria-label="Close" (click)="closed.emit()">&times;</button>
      </header>
      <p id="seed-notice-message" class="dialog-context">
        @if (found) {
          Seed <code>{{ seed() }}</code> matches the searched entries. Apply it to populate the timelines through Lv 99?
        } @else if (notice().kind === 'ambiguous') {
          Keep adding level-ups to narrow the search. Your selected good levels will remain the basis for future searches.
        } @else if (notice().kind === 'retry-none') {
          No candidates match the selected levels. Make sure the character's stats match your in-game character, then try again.
        } @else {
          No seed matches the entered data. Would you like to narrow the search using known good level-ups?
        }
      </p>
      <footer class="dialog-footer">
        @if (found) {
          <button type="button" class="button" (click)="closed.emit()">Cancel</button>
          <button type="button" class="button button--primary" (click)="confirmed.emit()">Confirm</button>
        } @else if (notice().kind === 'ambiguous') {
          <button type="button" class="button button--primary" (click)="closed.emit()">OK</button>
        } @else {
          <button type="button" class="button" (click)="closed.emit()">Cancel</button>
          <button type="button" class="button button--primary" (click)="retryRequested.emit()">Select level-ups</button>
        }
      </footer>
    </div>
  `,
  styleUrl: '../exam-dialog/exam-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeedNoticeDialogComponent {
  readonly notice = input.required<SeedFinderNotice>();
  readonly closed = output<void>();
  readonly confirmed = output<void>();
  readonly retryRequested = output<void>();

  seed(): string {
    const seed = this.notice().seed;
    return seed === undefined ? '' : `${formatSeed(seed)} (${seed >>> 0})`;
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.closed.emit();
  }
}
