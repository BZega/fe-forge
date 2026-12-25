import { AfterViewInit, ChangeDetectionStrategy, Component, computed, ElementRef, input, output, signal, viewChild } from '@angular/core';

@Component({
  selector: 'app-exam-level-dialog',
  template: `
    <dialog #dialog class="warning-dialog" aria-labelledby="exam-level-title"
      (cancel)="cancel($event)" (keydown.escape)="$event.stopPropagation()">
      <header class="dialog-header"><h2 id="exam-level-title">Exam / Reclass</h2></header>
      <p>Choose the level-up where the exam or reclass takes effect on {{ timeline() }}.</p>
      <form (submit)="submit($event)">
        <label class="level-field">
          <span>Level ({{ minLevel() }}–{{ maxLevel() }})</span>
          <input type="number" inputmode="numeric" step="1" [min]="minLevel()" [max]="maxLevel()"
            [value]="levelText()" (input)="levelText.set($any($event.target).value)" autofocus />
        </label>
        @if (levelText() !== '' && level() === null) {
          <p class="level-error" role="alert">Enter a whole level from {{ minLevel() }} to {{ maxLevel() }}.</p>
        }
        @if (error()) { <p class="level-error" role="alert">{{ error() }}</p> }
        <footer class="dialog-footer">
          <button type="button" class="button" (click)="closed.emit()">Cancel</button>
          <button type="submit" class="button button--primary" [disabled]="level() === null">Next</button>
        </footer>
      </form>
    </dialog>
  `,
  styles: [`
    .level-field { display: flex; flex-direction: column; gap: 0.4rem; font-size: 0.9rem; }
    .level-field input { padding: 0.5rem; border: 1px solid var(--panel-border); border-radius: 4px;
      background: #142c30; color: inherit; font: inherit; }
    .level-error { color: #ffaaaa; }
  `],
  styleUrls: ['../exam-dialog/exam-dialog.component.scss', '../ability-warning-dialog/ability-warning-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExamLevelDialogComponent implements AfterViewInit {
  readonly timeline = input.required<string>();
  readonly minLevel = input.required<number>();
  readonly maxLevel = input.required<number>();
  readonly error = input<string | null>(null);
  readonly selected = output<number>();
  readonly closed = output<void>();
  readonly levelText = signal('');
  readonly level = computed(() => {
    const text = this.levelText().trim();
    const value = Number(text);
    return text !== '' && Number.isInteger(value) && value >= this.minLevel() && value <= this.maxLevel() ? value : null;
  });
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  ngAfterViewInit(): void {
    this.dialog().nativeElement.showModal();
  }

  submit(event: Event): void {
    event.preventDefault();
    const level = this.level();
    if (level !== null) this.selected.emit(level);
  }

  cancel(event: Event): void {
    event.preventDefault();
    this.closed.emit();
  }
}
