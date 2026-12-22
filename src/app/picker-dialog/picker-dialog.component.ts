import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, HostListener, input, OnInit, output, signal, TemplateRef } from '@angular/core';

let nextPickerId = 0;

export interface PickerItem {
  id: string;
  name: string;
  icon?: string | null;
  description?: string;
  fixed?: boolean;
  family?: string;
  locked?: string;
  usesWeapon?: boolean;
  upgrade?: string;
}

export interface PickerGroup {
  label: string;
  tab?: string;
  items: readonly PickerItem[];
}

@Component({
  selector: 'app-picker-dialog',
  imports: [NgTemplateOutlet],
  templateUrl: './picker-dialog.component.html',
  styleUrls: ['../exam-dialog/exam-dialog.component.scss', './picker-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PickerDialogComponent implements OnInit {
  readonly disclosureGroup = `picker-details-${nextPickerId++}`;
  readonly title = input.required<string>();
  readonly eyebrow = input('Growth Mapper');
  readonly context = input('');
  readonly groups = input<readonly PickerGroup[]>([]);
  readonly tabs = input<readonly string[]>([]);
  readonly allTab = input<string | null>(null);
  readonly tabTemplate = input<TemplateRef<{ $implicit: string; selected: boolean }> | null>(null);
  readonly selected = input<readonly string[]>([]);
  readonly max = input<number | null>(null);
  readonly maxForSelection = input<((ids: readonly string[]) => number) | null>(null);
  readonly weaponNeeded = input(false);
  readonly itemTemplate = input<TemplateRef<{ $implicit: PickerItem; picker: PickerDialogComponent }> | null>(null);

  readonly confirmed = output<string[]>();
  readonly closed = output<void>();
  readonly upgradeRequested = output<{ item: PickerItem; picker: PickerDialogComponent }>();

  readonly picked = signal<string[]>([]);
  readonly query = signal('');
  readonly activeTab = signal('');

  private readonly items = computed(() => this.groups().flatMap((group) => group.items));

  readonly count = computed(() => this.picked().length);
  readonly currentMax = computed(() => this.maxForSelection()?.(this.picked()) ?? this.max());
  readonly full = computed(() => {
    const max = this.currentMax();
    return max !== null && this.count() >= max;
  });

  readonly filtered = computed(() => {
    const needle = this.query().trim().toLowerCase();

    return this.groups()
      .filter((group) => this.tabs().length === 0 || this.activeTab() === this.allTab() || group.tab === this.activeTab())
      .map((group) => ({
        label: group.label,
        items: needle ? group.items.filter((item) => item.name.toLowerCase().includes(needle)) : group.items,
      }))
      .filter((group) => group.items.length > 0);
  });

  ngOnInit(): void {
    const fixed = this.items().filter((item) => item.fixed).map((item) => item.id);
    this.picked.set([...new Set([...fixed, ...this.selected()])]);
    this.activeTab.set(this.tabs()[0] ?? '');
  }

  onTabKeydown(event: KeyboardEvent): void {
    const tabs = this.tabs();
    const current = tabs.indexOf(this.activeTab());
    let next: number;

    switch (event.key) {
      case 'ArrowRight': next = (current + 1) % tabs.length; break;
      case 'ArrowLeft': next = (current - 1 + tabs.length) % tabs.length; break;
      case 'Home': next = 0; break;
      case 'End': next = tabs.length - 1; break;
      default: return;
    }

    event.preventDefault();
    this.activeTab.set(tabs[next]);
    if (event.currentTarget instanceof HTMLElement) {
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus();
    }
  }

  readonly showWeaponHint = computed(
    () => this.weaponNeeded() || this.items().some((item) => item.usesWeapon && this.isPicked(item)),
  );

  isPicked(item: PickerItem): boolean {
    return this.picked().includes(item.id);
  }

  isDisabled(item: PickerItem): boolean {
    if (item.fixed || (item.locked && !this.isPicked(item))) {
      return true;
    }

    if (this.isPicked(item)) return false;
    const swapped = this.familyMember(item);
    const next = swapped ? this.picked().map((id) => id === swapped ? item.id : id) : [...this.picked(), item.id];
    const max = this.maxForSelection()?.(next) ?? this.max();
    return max !== null && next.length > max;
  }

  toggle(item: PickerItem): void {
    if (this.isDisabled(item)) {
      return;
    }

    if (this.isPicked(item)) {
      this.picked.update((ids) => ids.filter((id) => id !== item.id));
      return;
    }

    const swapped = this.familyMember(item);

    this.picked.update((ids) =>
      swapped ? ids.map((id) => (id === swapped ? item.id : id)) : [...ids, item.id],
    );
  }

  private familyMember(item: PickerItem): string | null {
    if (!item.family) {
      return null;
    }

    return (
      this.items().find(
        (other) => other.id !== item.id && other.family === item.family && this.isPicked(other),
      )?.id ?? null
    );
  }

  confirm(): void {
    this.confirmed.emit(this.picked());
  }

  @HostListener('document:keydown.escape')
  close(): void {
    this.closed.emit();
  }
}
