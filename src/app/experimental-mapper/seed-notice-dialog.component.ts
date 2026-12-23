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
          <h2 id="seed-notice-title">{{ found ? 'Seed found' : 'No candidates found' }}</h2>
        </div>
        <button type="button" class="dialog-close" aria-label="Close" (click)="closed.emit()">&times;</button>
      </header>
      <p id="seed-notice-message" class="dialog-context">
        @if (found) {
          Only seed <code>{{ seed() }}</code> matches every level entered, so the timelines now continue to Lv 99 from it.
        } @else {
          @if (notice().freshSearch) {
            No seed matches the saved entries. New levels will start a fresh search.
          } @else {
            Check your data entry: no seed matches every level entered. The search resumes after you change an earlier level and then add a level.
          }
        }
      </p>
      <footer class="dialog-footer">
        <button type="button" class="button button--primary" (click)="closed.emit()">OK</button>
      </footer>
    </div>
  `,
  styleUrl: '../exam-dialog/exam-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeedNoticeDialogComponent {
  readonly notice = input.required<SeedFinderNotice>();
  readonly closed = output<void>();

  seed(): string {
    const seed = this.notice().seed;
    return seed === undefined ? '' : `${formatSeed(seed)} (${seed >>> 0})`;
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.closed.emit();
  }
}
