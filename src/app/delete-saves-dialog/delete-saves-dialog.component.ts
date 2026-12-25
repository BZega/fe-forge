import { AfterViewInit, ChangeDetectionStrategy, Component, computed, ElementRef, input, OnInit, output, signal, viewChild } from '@angular/core';
import { SeedSave } from '../models/seed-save';

@Component({
  selector: 'app-delete-saves-dialog',
  template: `
    <dialog #dialog class="warning-dialog" aria-labelledby="delete-saves-title"
      (cancel)="cancel($event)" (keydown.escape)="$event.stopPropagation()">
      <header class="dialog-header"><h2 id="delete-saves-title">Delete multiple saves</h2></header>
      <div class="save-choices">
        <label class="save-choice select-all">
          <input type="checkbox" [checked]="allSelected()" [indeterminate]="someSelected()"
            (change)="toggleAll()" />
          <span>Select all</span>
        </label>
        @for (save of saves(); track save.id) {
          <label class="save-choice">
            <input type="checkbox" [checked]="selected().includes(save.id)" (change)="toggle(save.id)" />
            <span>{{ save.name }}</span>
          </label>
        }
      </div>
      <footer class="dialog-footer">
        <button type="button" class="button" autofocus (click)="requestCancel()">Cancel</button>
        <button type="button" class="button button--primary" [disabled]="selected().length === 0"
          (click)="deleteRequested.emit(selected())">Delete</button>
      </footer>
    </dialog>
  `,
  styles: [`
    .save-choices { max-height: 50vh; overflow-y: auto; margin-top: 1rem; }
    .save-choice { display: flex; align-items: center; gap: 0.6rem; padding: 0.5rem; overflow-wrap: anywhere; }
    .select-all { border-bottom: 1px solid var(--panel-border); font-weight: 600; }
    .dialog-footer { justify-content: space-between; }
  `],
  styleUrls: ['../exam-dialog/exam-dialog.component.scss', '../ability-warning-dialog/ability-warning-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DeleteSavesDialogComponent implements OnInit, AfterViewInit {
  readonly saves = input.required<readonly SeedSave[]>();
  readonly initialSelectedId = input<string | null>(null);
  readonly deleteRequested = output<string[]>();
  readonly cancelRequested = output<boolean>();
  readonly selected = signal<string[]>([]);
  readonly allSelected = computed(() => this.saves().length > 0 && this.selected().length === this.saves().length);
  readonly someSelected = computed(() => this.selected().length > 0 && !this.allSelected());
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  ngOnInit(): void {
    const id = this.initialSelectedId();
    if (id !== null && this.saves().some((save) => save.id === id)) this.selected.set([id]);
  }

  ngAfterViewInit(): void {
    this.dialog().nativeElement.showModal();
  }

  toggle(id: string): void {
    this.selected.update((ids) => ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id]);
  }

  toggleAll(): void {
    this.selected.set(this.allSelected() ? [] : this.saves().map((save) => save.id));
  }

  cancel(event: Event): void {
    event.preventDefault();
    this.requestCancel();
  }

  requestCancel(): void {
    this.cancelRequested.emit(this.selected().length > 0);
  }
}
