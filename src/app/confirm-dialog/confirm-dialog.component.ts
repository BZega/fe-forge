import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, input, output, viewChild } from '@angular/core';

@Component({
  selector: 'app-confirm-dialog',
  template: `
    <dialog #dialog class="warning-dialog" aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-message"
      (cancel)="cancel($event)" (keydown.escape)="$event.stopPropagation()">
      <header class="dialog-header">
        <h2 id="confirm-dialog-title">Confirm action</h2>
      </header>
      <p id="confirm-dialog-message">{{ message() }}</p>
      <footer class="dialog-footer">
        <button type="button" class="button" autofocus (click)="dismiss()">Cancel</button>
        <button type="button" class="button button--primary" (click)="accept()">Confirm</button>
      </footer>
    </dialog>
  `,
  styleUrls: ['../exam-dialog/exam-dialog.component.scss', '../ability-warning-dialog/ability-warning-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmDialogComponent implements AfterViewInit {
  readonly message = input.required<string>();
  readonly confirmed = output<void>();
  readonly closed = output<void>();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  ngAfterViewInit(): void {
    this.dialog().nativeElement.showModal();
  }

  cancel(event: Event): void {
    event.preventDefault();
    this.dismiss();
  }

  dismiss(): void {
    this.dialog().nativeElement.close();
    this.closed.emit();
  }

  accept(): void {
    this.dialog().nativeElement.close();
    this.confirmed.emit();
  }
}
