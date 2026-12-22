import { ChangeDetectionStrategy, Component, computed, input, output, signal, viewChild } from '@angular/core';
import { EQUIPMENT_SLOTS, equippedItems, equipmentLimit, equipmentSlot, isUniversalSpell, ITEMS, Item, itemBaseName, itemVariants, MAX_INVENTORY_ITEMS } from '../models/equipment';
import { PickerDialogComponent, PickerGroup, PickerItem } from '../picker-dialog/picker-dialog.component';
import { ItemCardComponent } from '../item-card/item-card.component';
import { skillIconUrl, useFallbackIcon } from '../icon-links';
import { SKILL_KEYS, SKILL_LABELS, SkillKey } from '../models/growth.models';

const WEAPON_TABS = ['Sword', 'Spear', 'Axe', 'Bow', 'Gauntlets'];

function weaponTab(item: Item): string {
  const type = item.WeaponType.toLowerCase();
  return WEAPON_TABS.find((tab) => tab.toLowerCase() === type || (tab === 'Gauntlets' && type === 'gauntlet')) ?? item.WeaponType;
}

@Component({
  selector: 'app-equipment-dialog',
  imports: [ItemCardComponent, PickerDialogComponent],
  templateUrl: './equipment-dialog.component.html',
  styleUrl: './equipment-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EquipmentDialogComponent {
  readonly eyebrow = input('Growth Mapper');
  readonly selected = input<readonly string[]>([]);
  readonly items = input<readonly Item[]>(ITEMS);
  readonly maxItems = input(MAX_INVENTORY_ITEMS);
  readonly inventoryMode = input(false);
  readonly manageInventory = input(false);
  readonly itemLock = input<((item: Item) => string | null) | null>(null);
  readonly confirmed = output<string[]>();
  readonly closed = output<void>();
  readonly byName = computed(() => new Map(this.items().map((item) => [item.Name, item])));
  private readonly picker = viewChild(PickerDialogComponent);
  private readonly chosenVariants = signal<ReadonlyMap<string, string>>(new Map());
  readonly itemVariants = itemVariants;
  readonly useFallbackIcon = useFallbackIcon;
  readonly selectionLimit = (names: readonly string[]): number => {
    const items = names.flatMap((name) => {
      const item = this.itemForEntry(name);
      return item ? [item] : [];
    });
    if (this.manageInventory()) return this.maxItems() + items.filter(isUniversalSpell).length;
    return this.inventoryMode() ? this.maxItems() : equipmentLimit(items);
  };

  itemForEntry(id: string): Item | undefined {
    return this.byName().get(id.split('\0')[0]);
  }

  private familyKey(item: Item): string {
    return `${item.WeaponType}\0${itemBaseName(item.Name)}`;
  }

  confirm(ids: string[]): void {
    this.confirmed.emit(ids.map((id) => this.itemForEntry(id)!.Name));
  }

  unavailable(item: Item): string | null {
    return this.manageInventory() && equipmentSlot(item) === 'Weapon' ? this.itemLock()?.(item) ?? null : null;
  }

  toggleItem(entry: PickerItem, picker: PickerDialogComponent): void {
    if (picker.isDisabled(entry)) return;
    picker.toggle(entry);
    const item = this.itemForEntry(entry.id)!;
    this.chosenVariants.update((current) => {
      const next = new Map(current);
      next.delete(this.familyKey(item));
      return next;
    });
  }

  tabSkill(tab: string): SkillKey | null {
    if (tab === 'Equipment') return 'heavyArmor';
    if (tab === 'Gauntlets') return 'gauntlet';
    return SKILL_KEYS.find((key) => SKILL_LABELS[key] === tab) ?? null;
  }

  tabIcon(skill: SkillKey, selected: boolean): string {
    if (skill === 'heavyArmor') return 'icons/equipment/shield.png';
    return skillIconUrl(skill, selected ? 'good' : 'neutral') ?? this.fallbackIcon(skill);
  }

  fallbackIcon(skill: SkillKey): string {
    if (skill === 'heavyArmor') return 'icons/equipment/shield.png';
    return `icons/skills/black/${skill}.svg`;
  }
  private readonly displayItems = computed(() => {
    const seen = new Set<string>();
    return this.items().filter((item) => {
      const base = this.familyKey(item);
      if (seen.has(base)) return false;
      seen.add(base);
      return true;
    }).map((item) => {
      const variants = itemVariants(item, this.items());
      const base = this.familyKey(item);
      const name = this.chosenVariants().get(base) ??
        (this.manageInventory() ? undefined : this.selection().find((name) => variants.some((variant) => variant.Name === name)));
      return variants.find((variant) => variant.Name === name) ?? variants[0];
    });
  });

  changeVariant(item: Item, name: string, picker: PickerDialogComponent, id = item.Name): void {
    if (!this.manageInventory() || !picker.picked().includes(id)) {
      this.chosenVariants.update((current) => new Map(current).set(this.familyKey(item), name));
    }
    const variant = this.byName().get(name);
    if (!this.manageInventory() && variant && this.itemLock()?.(variant)) {
      picker.picked.update((names) => names.filter((current) => current !== id));
      return;
    }
    picker.picked.update((names) => {
      let replacement = name;
      let copy = 1;
      while (names.some((current) => current !== id && current === replacement)) replacement = `${name}\0${copy++}`;
      return names.map((current) => current === id ? replacement : current);
    });
  }

  readonly selection = computed(() => this.manageInventory()
    ? this.selected().filter((name) => this.byName().has(name)).map((name, index, names) =>
      names.indexOf(name) === index ? name : `${name}\0${index}`)
    : equippedItems(this.selected(), this.items()).map((item) => item.Name));
  readonly tabs = computed(() => [
    'ALL',
    ...new Set([...WEAPON_TABS, ...this.items().filter((item) => equipmentSlot(item) === 'Weapon').map(weaponTab)]),
    'Equipment',
  ]);
  readonly groups = computed<PickerGroup[]>(() => [
    ...this.tabs().filter((tab) => tab !== 'Equipment' && tab !== 'ALL').map((tab) => ({
      label: tab,
      tab,
      items: this.displayItems().filter((item) => equipmentSlot(item) === 'Weapon' && weaponTab(item) === tab),
    })),
    ...EQUIPMENT_SLOTS.filter((slot) => slot !== 'Weapon').map((slot) => ({
      label: slot,
      tab: 'Equipment',
      items: this.displayItems().filter((item) => equipmentSlot(item) === slot),
    })),
  ].map((group) => ({
    ...group,
    items: group.items.flatMap((item) => {
      const picked = this.picker()?.picked() ?? this.selection();
      const selected = this.manageInventory() ? picked.filter((id) => {
        const current = this.itemForEntry(id);
        return current && this.familyKey(current) === this.familyKey(item);
      }) : [];
      const repeatable = equipmentSlot(item) === 'Weapon'
        && !['Black Magic', 'White Magic'].includes(item.WeaponType);
      const ids = [...selected];
      if (!selected.length || repeatable) {
        let id = item.Name;
        let copy = 1;
        while (picked.includes(id)) id = `${item.Name}\0${copy++}`;
        ids.push(id);
      }
      return (this.manageInventory() ? ids : [item.Name]).map((id) => {
        const current = this.itemForEntry(id)!;
        return {
          id,
          name: current.Name,
          description: current.Description,
          family: this.manageInventory() ? undefined : equipmentSlot(current),
          locked: this.manageInventory() ? undefined : this.itemLock()?.(current) ?? undefined,
        };
      });
    }),
  })));
}
