import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, input, OnInit, output, signal, viewChild } from '@angular/core';

export interface SavePlanChoice {
  mode: 'new' | 'overwrite';
  name: string;
}

@Component({
  selector: 'app-save-plan-dialog',
  template: `
    <dialog #dialog class="warning-dialog" aria-labelledby="save-plan-title"
      (cancel)="cancel($event)" (keydown.escape)="$event.stopPropagation()">
      <header class="dialog-header"><h2 id="save-plan-title">{{ planner() ? 'Save Plan' : 'Save Map' }}</h2></header>
      <div class="selection-tabs save-tabs" role="group" aria-label="Save type">
        <button type="button" [class.active]="mode() === 'new'" [attr.aria-pressed]="mode() === 'new'"
          (click)="mode.set('new')">New Save</button>
        @if (activeSaveName() !== null) {
          <button type="button" [class.active]="mode() === 'overwrite'" [attr.aria-pressed]="mode() === 'overwrite'"
            (click)="mode.set('overwrite')">Overwrite</button>
        }
      </div>
      @if (mode() === 'new') {
        <label class="save-name-field">
          <span>Save name</span>
          <input type="text" [value]="name()" [placeholder]="defaultName()" (input)="name.set($any($event.target).value)" />
        </label>
      } @else {
        <p>Overwrite “{{ activeSaveName() }}” with the current {{ planner() ? 'plan' : 'map' }}?</p>
      }
      @if (errors().length) {
        <div class="save-errors" role="alert">
          <p>Fix these before saving:</p>
          <ul>@for (error of errors(); track error) { <li>{{ error }}</li> }</ul>
        </div>
      }
      <footer class="dialog-footer">
        <button type="button" class="button" autofocus (click)="closed.emit()">Cancel</button>
        <button type="button" class="button button--primary" (click)="confirmed.emit({ mode: mode(), name: name() })">Confirm</button>
      </footer>
    </dialog>
  `,
  styles: [`
    .save-tabs { margin: 0.75rem 0 1rem; }
    .save-name-field { display: flex; flex-direction: column; gap: 0.4rem; font-size: 0.9rem; }
    .save-name-field input { padding: 0.5rem; border: 1px solid var(--panel-border); border-radius: 4px;
      background: #142c30; color: inherit; font: inherit; }
    .save-errors { margin-top: 1rem; color: #ffaaaa; }
    .save-errors p { margin: 0; }
  `],
  styleUrls: ['../exam-dialog/exam-dialog.component.scss', '../ability-warning-dialog/ability-warning-dialog.component.scss',
    '../styles/selection-tabs.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SavePlanDialogComponent implements OnInit, AfterViewInit {
  readonly planner = input.required<boolean>();
  readonly activeSaveName = input<string | null>(null);
  readonly defaultName = input.required<string>();
  readonly errors = input<readonly string[]>([]);
  readonly confirmed = output<SavePlanChoice>();
  readonly closed = output<void>();
  readonly mode = signal<'new' | 'overwrite'>('new');
  readonly name = signal('');
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  ngOnInit(): void {
    if (this.activeSaveName() !== null) this.mode.set('overwrite');
  }

  ngAfterViewInit(): void {
    this.dialog().nativeElement.showModal();
  }

  cancel(event: Event): void {
    event.preventDefault();
    this.closed.emit();
  }
}
