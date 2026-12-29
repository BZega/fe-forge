import { ChangeDetectionStrategy, Component, computed, HostListener, input, output, signal } from '@angular/core';
import { UnitClass } from '../models/growth.models';

export interface ClassAction {
  mode: 'exam' | 'owned' | 'reclass';
  level: number | null;
}

@Component({
  selector: 'app-class-action-dialog',
  templateUrl: './class-action-dialog.component.html',
  styleUrls: ['../exam-dialog/exam-dialog.component.scss', './class-action-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClassActionDialogComponent {
  readonly unitClass = input.required<UnitClass>();
  readonly owned = input.required<boolean>();
  readonly initialLevel = input.required<number>();
  readonly error = input<string | null>(null);
  readonly confirmed = output<ClassAction>();
  readonly closed = output<void>();

  readonly mode = signal<'exam' | 'owned'>('exam');
  readonly reclass = signal(false);
  readonly levelText = signal<string | null>(null);
  readonly level = computed(() => {
    const text = this.levelText() ?? String(this.initialLevel());
    const value = Number(text);
    return text.trim() && Number.isInteger(value) && value >= 1 && value <= 98 ? value : null;
  });
  readonly needsLevel = computed(() => this.owned() || this.mode() === 'exam' || this.reclass());

  confirm(): void {
    if (this.needsLevel() && this.level() === null) return;
    this.confirmed.emit({
      mode: this.owned() ? 'reclass' : this.mode(),
      level: this.needsLevel() ? this.level() : null,
    });
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.closed.emit();
  }
}
