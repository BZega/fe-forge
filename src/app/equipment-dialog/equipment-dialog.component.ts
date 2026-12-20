import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { EQUIPMENT_SLOTS, equippedItems, equipmentLimit, equipmentSlot, isUniversalSpell, ITEMS, Item, itemBaseName, itemVariants, MAX_INVENTORY_ITEMS } from '../models/equipment';
import { PickerDialogComponent, PickerGroup } from '../picker-dialog/picker-dialog.component';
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
  private readonly chosenVariants = signal<ReadonlyMap<string, string>>(new Map());
  readonly itemVariants = itemVariants;
  readonly useFallbackIcon = useFallbackIcon;
  readonly selectionLimit = (names: readonly string[]): number => {
    const items = names.flatMap((name) => {
      const item = this.byName().get(name);
      return item ? [item] : [];
    });
    if (this.manageInventory()) return this.maxItems() + items.filter(isUniversalSpell).length;
    return this.inventoryMode() ? this.maxItems() : equipmentLimit(items);
  };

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
    if (this.manageInventory()) return this.items();
    const seen = new Set<string>();
    return this.items().filter((item) => {
      const base = itemBaseName(item.Name);
      if (seen.has(base)) return false;
      seen.add(base);
      return true;
    }).map((item) => {
      const variants = itemVariants(item, this.items());
      const base = itemBaseName(item.Name);
      const name = this.chosenVariants().get(base) ??
        this.selection().find((name) => variants.some((variant) => variant.Name === name));
      return variants.find((variant) => variant.Name === name) ?? variants[0];
    });
  });

  changeVariant(item: Item, name: string, picker: PickerDialogComponent): void {
    this.chosenVariants.update((current) => new Map(current).set(itemBaseName(item.Name), name));
    const variant = this.byName().get(name);
    if (variant && this.itemLock()?.(variant)) {
      picker.picked.update((names) => names.filter((current) => current !== item.Name));
      return;
    }
    picker.picked.update((names) => names.map((current) => current === item.Name ? name : current));
  }

  readonly selection = computed(() => this.manageInventory()
    ? this.selected().filter((name) => this.byName().has(name))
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
    items: group.items.map((item) => ({
      id: item.Name,
      name: item.Name,
      description: item.Description,
      family: this.manageInventory() ? undefined : equipmentSlot(item),
      locked: this.itemLock()?.(item) ?? undefined,
    })),
  })));
}
