import { fakeAsync, flushMicrotasks, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import unitClassData from '../data/unit-classes.json';
import unitData from '../data/units.json';
import { MAX_BASE_STATS, STAT_KEYS, toGrowth, Unit, UnitClass } from '../models/growth.models';
import { migrateSave } from '../models/seed-save';
import { ITEMS } from '../models/equipment';
import { boosterUsage, SeedMapperStateService } from '../services/seed-mapper-state.service';
import { SeedSerializerService } from '../services/seed-serializer.service';
import { SeedMapperPageComponent, STATUS_DISMISS_MS } from './seed-mapper-page.component';
import { SearchableSelectComponent } from '../searchable-select/searchable-select.component';
import { ProjectionSaveStorageService } from '../services/projection-save-storage.service';
import { ProjectedStatsPageComponent } from '../projected-stats-page/projected-stats-page.component';
import { ProjectionBuildComponent } from '../projection-build/projection-build.component';

const classes = unitClassData as UnitClass[];
const unitId = (name: string) => (unitData as Pick<Unit, 'id' | 'name'>[]).find((unit) => unit.name === name)!.id;

describe('SeedMapperPageComponent starting stats', () => {
  let component: SeedMapperPageComponent;
  let state: SeedMapperStateService;

  const noble = classes.find((unitClass) => unitClass.name === 'Noble/Commoner')!;
  const gladiator = classes.find((unitClass) => unitClass.name === 'Gladiator')!;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [SeedMapperPageComponent],
      providers: [provideRouter([])],
    });
    component = TestBed.createComponent(SeedMapperPageComponent).componentInstance;
    component.betaView.set(false);
    state = TestBed.inject(SeedMapperStateService);
    state.reset();
    STAT_KEYS.forEach((stat, index) => state.setStartStat(stat, 10 + index));
  });

  const baseStats = () => component.endStatsOf(component.sectionViews()[0]).map((total) => total.value);
  const allow = (...names: string[]) =>
    names.forEach((name) => state.addAvailableClass(classes.find((unitClass) => unitClass.name === name)!.id));

  describe('save confirmations', () => {
    it('creates named saves and defaults to confirmed overwrite for the active save', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      const host: HTMLElement = fixture.nativeElement;
      state.reset();
      mapper.onUnitChange(unitId('Cai'));
      fixture.detectChanges();
      const action = (name: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('.timeline-actions button'))
        .find((button) => button.textContent!.trim() === name);

      action('Save Plan')!.click();
      fixture.detectChanges();
      expect(host.querySelector('app-save-plan-dialog')!.textContent).not.toContain('Overwrite');
      const name = host.querySelector<HTMLInputElement>('app-save-plan-dialog input')!;
      name.value = 'First plan';
      name.dispatchEvent(new Event('input'));
      host.querySelector<HTMLButtonElement>('app-save-plan-dialog .button:not(.button--primary)')!.click();
      fixture.detectChanges();
      expect(mapper.saves().length).toBe(0);
      action('Save Plan')!.click();
      fixture.detectChanges();
      const newName = host.querySelector<HTMLInputElement>('app-save-plan-dialog input')!;
      newName.value = 'First plan';
      newName.dispatchEvent(new Event('input'));
      host.querySelector<HTMLButtonElement>('app-save-plan-dialog .button--primary')!.click();
      fixture.detectChanges();
      const saved = mapper.selectedSave()!;
      expect(saved.name).toBe('First plan');
      state.toggleStat(state.seedMap().sections[0].id, state.seedMap().sections[0].rows[0].id, 'str');
      action('Save Plan')!.click();
      fixture.detectChanges();
      const tabs = host.querySelectorAll<HTMLButtonElement>('app-save-plan-dialog .save-tabs button');
      expect(tabs[1].getAttribute('aria-pressed')).toBe('true');
      host.querySelector<HTMLButtonElement>('app-save-plan-dialog .button:not(.button--primary)')!.click();
      fixture.detectChanges();
      expect(mapper.selectedSave()!.seed.sections[0].rows[0].str).toBe(0);

      action('Save Plan')!.click();
      fixture.detectChanges();
      host.querySelector<HTMLButtonElement>('app-save-plan-dialog .button--primary')!.click();
      fixture.detectChanges();
      expect(mapper.saves().length).toBe(1);
      expect(mapper.selectedSave()!.id).toBe(saved.id);
      expect(mapper.selectedSave()!.seed.sections[0].rows[0].str).toBe(1);
      expect(mapper.changeCount()).toBe(0);

      action('Save Plan')!.click();
      fixture.detectChanges();
      host.querySelectorAll<HTMLButtonElement>('app-save-plan-dialog .save-tabs button')[0].click();
      fixture.detectChanges();
      const copyName = host.querySelector<HTMLInputElement>('app-save-plan-dialog input')!;
      copyName.value = 'Second plan';
      copyName.dispatchEvent(new Event('input'));
      host.querySelector<HTMLButtonElement>('app-save-plan-dialog .button--primary')!.click();
      fixture.detectChanges();
      expect(mapper.saves().map((entry) => entry.name)).toEqual(['First plan', 'Second plan']);

      mapper.requestReset();
      fixture.detectChanges();
      expect(action('Save Plan')).toBeDefined();
      action('Save Plan')!.click();
      fixture.detectChanges();
      expect(host.querySelector('app-save-plan-dialog')!.textContent).not.toContain('Overwrite');
    });

    it('uses Map labels and the same save prompt in Mapper mode', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      const host: HTMLElement = fixture.nativeElement;
      mapper.betaView.set(false);
      state.reset();
      state.setUnit(unitId('Cai'));
      fixture.detectChanges();
      const actions = Array.from(host.querySelectorAll<HTMLButtonElement>('.timeline-actions button'));
      expect(actions.some((button) => button.textContent!.trim() === '+ New Map')).toBeTrue();
      expect(host.querySelector('.timeline-actions app-stat-increase-menu')).not.toBeNull();
      actions.find((button) => button.textContent!.trim() === 'Save Map')!.click();
      fixture.detectChanges();
      expect(host.querySelector('#save-plan-title')!.textContent).toContain('Save Map');
      host.querySelector<HTMLButtonElement>('app-save-plan-dialog .button--primary')!.click();
      fixture.detectChanges();
      expect(mapper.selectedSave()).not.toBeNull();
    });

    it('confirms a manual character change and clears the old map only on acceptance', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      const host: HTMLElement = fixture.nativeElement;
      state.reset();
      mapper.onUnitChange(unitId('Cai'));
      mapper.saveToList();
      const saved = mapper.selectedSave()!;
      const section = state.seedMap().sections[0];
      state.toggleStat(section.id, section.rows[0].id, 'str');
      state.addLevel(section.id);
      state.setCharacterLoadout(section.id, { combatArts: ['Test art'] });
      mapper.updateDeterministicSettings({ part3Level: 20 });
      fixture.detectChanges();
      const before = state.snapshot();
      const picker = fixture.debugElement.queryAll(By.directive(SearchableSelectComponent))
        .find((entry) => entry.componentInstance.label() === 'Unit')!.componentInstance as SearchableSelectComponent;
      picker.openPanel();
      picker.pick(unitId('Klapka'));
      fixture.detectChanges();
      expect(mapper.pending()?.kind).toBe('unit');
      expect(host.querySelector('app-confirm-dialog')!.textContent).toContain('unsaved change');
      expect(state.snapshot()).toEqual(before);
      mapper.cancelPending();
      fixture.detectChanges();
      expect(state.snapshot()).toEqual(before);
      expect(host.querySelector<HTMLInputElement>('[aria-label="Unit"]')!.value).toBe('Cai');

      picker.openPanel();
      picker.pick(unitId('Klapka'));
      mapper.confirmPending();
      fixture.detectChanges();
      expect(state.seedMap().unitId).toBe(unitId('Klapka'));
      expect(state.seedMap().sections.length).toBe(1);
      expect(state.seedMap().sections[0].rows.length).toBe(1);
      expect(state.seedMap().sections[0].rows[0].marks.str).toBe(0);
      expect(state.seedMap().loadout).toBeUndefined();
      expect(state.seedMap().rng).toBeUndefined();
      expect(mapper.loadedSave()).toBeNull();
      expect(mapper.saves().find((entry) => entry.id === saved.id)).toEqual(saved);
    });

    it('switches an unchanged saved manual character without prompting or modifying the save', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      state.reset();
      mapper.onUnitChange(unitId('Cai'));
      mapper.saveToList();
      const saved = mapper.selectedSave()!;
      mapper.onUnitChange(unitId('Cai'));
      expect(mapper.pending()).toBeNull();
      expect(mapper.selectedSave()!.id).toBe(saved.id);
      mapper.onUnitChange(unitId('Klapka'));
      expect(mapper.pending()).toBeNull();
      expect(state.seedMap().unitId).toBe(unitId('Klapka'));
      expect(mapper.loadedSave()).toBeNull();
      expect(mapper.saves().find((entry) => entry.id === saved.id)).toEqual(saved);
    });

    it('preserves the map when opening Saves and confirms changes to starting modes', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      const host: HTMLElement = fixture.nativeElement;
      state.reset();
      fixture.detectChanges();
      mapper.setSetupSource('recruited');
      expect(mapper.setupSource()).toBe('recruited');
      expect(mapper.pending()).toBeNull();
      mapper.setSetupSource('manual');
      state.setUnit(unitId('Cai'));
      state.setStartStat('str', 42);
      fixture.detectChanges();
      const before = state.snapshot();
      mapper.setSetupSource('manual');
      expect(mapper.pending()).toBeNull();
      mapper.setSetupSource('saved');
      fixture.detectChanges();
      expect(mapper.setupSource()).toBe('saved');
      expect(state.snapshot()).toEqual(before);
      expect(mapper.pending()).toBeNull();
      mapper.setSetupSource('recruited');
      fixture.detectChanges();
      expect(host.querySelector('app-confirm-dialog')!.textContent).toContain('unsaved change');
      host.querySelector<HTMLButtonElement>('app-confirm-dialog .button:not(.button--primary)')!.click();
      fixture.detectChanges();
      expect(mapper.setupSource()).toBe('saved');
      expect(state.snapshot()).toEqual(before);

      mapper.setSetupSource('recruited');
      fixture.detectChanges();
      host.querySelector<HTMLButtonElement>('app-confirm-dialog .button--primary')!.click();
      fixture.detectChanges();
      expect(mapper.setupSource()).toBe('recruited');
      expect(state.seedMap().unitId).toBeNull();
      expect(state.seedMap().startStats.str).toBeNull();
      expect(mapper.changeCount()).toBe(0);
    });

    it('switches modes without a prompt for an unchanged saved map', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      state.setUnit(unitId('Cai'));
      mapper.saveToList();
      const save = mapper.selectedSave()!;
      mapper.setSetupSource('recruited');
      fixture.detectChanges();
      expect(mapper.pending()).toBeNull();
      expect(mapper.setupSource()).toBe('recruited');
      expect(state.seedMap().unitId).toBeNull();
      expect(mapper.saves().some((entry) => entry.id === save.id)).toBeTrue();
    });

    it('offers Saved selection without changing the map and keeps validation visible before saving', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const host: HTMLElement = fixture.nativeElement;
      state.reset();
      fixture.detectChanges();
      const before = state.snapshot();
      host.querySelectorAll<HTMLButtonElement>('.setup-mode button')[2].click();
      fixture.detectChanges();

      expect(state.snapshot()).toEqual(before);
      expect(host.querySelectorAll<HTMLButtonElement>('.setup-mode button')[2].getAttribute('aria-pressed')).toBe('true');
      expect(host.querySelector<HTMLInputElement>('.save-selector input')!.disabled).toBeTrue();
      expect(host.querySelector<HTMLInputElement>('input[type=file]')!.accept).toBe('application/json,.json');
      expect(host.querySelector('.saves')).toBeNull();
      const actions = Array.from(host.querySelectorAll<HTMLButtonElement>('.timeline-actions button'));
      expect(actions.find((button) => button.textContent!.trim() === '+ New Plan')!.disabled).toBeTrue();
      actions.find((button) => button.textContent!.trim() === 'Save Plan')!.click();
      fixture.detectChanges();
      host.querySelector<HTMLButtonElement>('app-save-plan-dialog .button--primary')!.click();
      fixture.detectChanges();
      expect(host.querySelector('app-save-plan-dialog [role=alert]')!.textContent).toContain('a unit');
      expect(host.querySelector('.saves')).toBeNull();
    });

    it('shows status in Seed setup instead of above the timeline and clears it after a few seconds', () => {
      jasmine.clock().install();
      try {
        const fixture = TestBed.createComponent(SeedMapperPageComponent);
        const mapper = fixture.componentInstance;
        const host: HTMLElement = fixture.nativeElement;
        mapper.betaView.set(true);
        state.setUnit(unitId('Cai'));
        fixture.detectChanges();
        mapper.status.set('Loaded “Benditz Growth Map”.');
        fixture.detectChanges();
        const message = () => host.querySelector('[aria-label="Seed setup"] .setup-status');
        expect(message()!.textContent).toContain('Loaded “Benditz Growth Map”.');
        expect(host.querySelector('.save-feedback')).toBeNull();
        jasmine.clock().tick(STATUS_DISMISS_MS - 1);
        fixture.detectChanges();
        expect(message()).not.toBeNull();
        jasmine.clock().tick(1);
        fixture.detectChanges();
        expect(mapper.status()).toBeNull();
        expect(message()).toBeNull();
      } finally {
        jasmine.clock().uninstall();
      }
    });

    it('shows only the active save below the timeline and hides it when starting a new map', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      const host: HTMLElement = fixture.nativeElement;
      mapper.betaView.set(true);
      state.setUnit(unitId('Cai'));
      fixture.detectChanges();
      const action = (name: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('.timeline-actions button'))
        .find((button) => button.textContent!.trim() === name)!;
      expect(host.querySelector('.saves')).toBeNull();
      action('Save Plan').click();
      fixture.detectChanges();
      host.querySelector<HTMLButtonElement>('app-save-plan-dialog .button--primary')!.click();
      fixture.detectChanges();

      const saved = mapper.selectedSave()!;
      expect(saved.name).toContain('Cai Growth Map');
      expect(host.querySelector('.saves-header [role=status]')!.textContent).toContain(`Saved “${saved.name}”.`);
      expect(host.querySelectorAll('.saves-status').length).toBe(1);
      expect(host.querySelector('.save-feedback .saves-status')).toBeNull();
      expect(host.querySelector('.setup-status')).toBeNull();
      expect(JSON.parse(localStorage.getItem('fe-forge.seed-saves')!)[0].id).toBe(saved.id);
      expect(Array.from(host.querySelectorAll<HTMLButtonElement>('.saves button')).map((button) => button.textContent!.trim()))
        .toEqual(['Overwrite', 'Rename', 'Download', 'Delete']);
      expect(host.querySelector('.saves .save-selector')).toBeNull();
      expect(host.querySelector('.saves input')).toBeNull();

      action('+ New Plan').click();
      fixture.detectChanges();
      expect(host.querySelector('.saves')).toBeNull();
      expect(mapper.setupSource()).toBe('manual');
      expect(mapper.saves().length).toBe(1);
      host.querySelectorAll<HTMLButtonElement>('.setup-mode button')[2].click();
      fixture.detectChanges();
      mapper.selectSave(0);
      fixture.detectChanges();
      expect(mapper.setupSource()).toBe('saved');
      expect(host.querySelector('.save-list-name')!.textContent).toContain(saved.name);
      expect(host.querySelector('.seed-header')!.textContent).toContain('Classes (');
    });

    it('uploads from Saved selection and shows file errors even when the Saves panel is hidden', async () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      const host: HTMLElement = fixture.nativeElement;
      state.setUnit(unitId('Cai'));
      mapper.saveToList();
      const save = mapper.selectedSave()!;
      mapper.requestReset();
      mapper.setSetupSource('saved');
      fixture.detectChanges();
      const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
      const upload = (file: File, content: string) => {
        spyOn(file, 'text').and.resolveTo(content);
        const files = new DataTransfer();
        files.items.add(file);
        input.files = files.files;
        input.dispatchEvent(new Event('change'));
      };
      upload(new File([], 'invalid.json'), 'invalid');
      await fixture.whenStable();
      fixture.detectChanges();
      expect(host.querySelector('[role=status]')!.textContent).toContain('not a valid JSON file');
      expect(host.querySelector('.saves')).toBeNull();

      upload(new File([], 'map.json'), JSON.stringify(save));
      await fixture.whenStable();
      fixture.detectChanges();
      expect(mapper.setupSource()).toBe('saved');
      expect(mapper.selectedSave()!.id).toBe(save.id);
      expect(host.querySelector('.save-list-name')!.textContent).toContain(save.name);
      expect(input.value).toBe('');
    });

    it('loads the chosen save only after confirming the discard of unsaved changes', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      state.setUnit(unitId('Cai'));
      mapper.saveName.set('First map');
      mapper.saveToList();
      state.setStartStat('str', 42);
      mapper.saveName.set('Second map');
      mapper.saveToList();
      mapper.setSetupSource('saved');
      mapper.requestLoad(mapper.saves().find((save) => save.name === 'Second map')!);
      state.setStartStat('str', 43);
      fixture.detectChanges();

      const input: HTMLInputElement = fixture.nativeElement.querySelector('.save-selector input');
      expect(input.closest('.seed-header')).not.toBeNull();
      input.focus();
      input.value = 'first';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll('.save-selector .option[role=option]').length).toBe(1);
      expect(fixture.nativeElement.querySelectorAll('.save-list-item').length).toBe(1);
      fixture.nativeElement.querySelector('.save-selector .option[role=option]').click();
      fixture.detectChanges();
      expect(state.seedMap().startStats.str).toBe(43);
      expect(fixture.nativeElement.querySelector('.save-list-name').textContent).toContain('Second map');
      fixture.nativeElement.querySelector('app-confirm-dialog .button:not(.button--primary)').click();
      fixture.detectChanges();
      expect(state.seedMap().startStats.str).toBe(43);

      input.focus();
      input.value = 'first';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      fixture.nativeElement.querySelector('.save-selector .option[role=option]').click();
      fixture.detectChanges();
      fixture.nativeElement.querySelector('app-confirm-dialog .button--primary').click();
      fixture.detectChanges();
      expect(state.seedMap().startStats.str).toBe(11);
      expect(fixture.nativeElement.querySelector('.save-list-name').textContent).toContain('First map');
    });

    it('selects saves in bulk and confirms both canceling and deletion', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      state.setUnit(unitId('Cai'));
      mapper.saveName.set('First map');
      mapper.saveToList();
      mapper.saveName.set('Second map');
      mapper.saveToList();
      mapper.setSetupSource('saved');
      mapper.requestLoad(mapper.saves().find((save) => save.name === 'Second map')!);
      state.setStartStat('str', 42);
      fixture.detectChanges();

      const input: HTMLInputElement = fixture.nativeElement.querySelector('.save-selector input');
      input.focus();
      input.value = 'First';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.save-selector .panel-action')).toBeNull();
      expect(fixture.nativeElement.querySelector('.save-selector').nextElementSibling.classList.contains('manage-saves')).toBeTrue();
      const manage: HTMLElement = fixture.nativeElement.querySelector('.manage-saves');
      manage.querySelector('summary')!.click();
      Array.from(manage.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent!.trim() === 'Delete')!.click();
      fixture.detectChanges();
      const bulk: HTMLElement = fixture.nativeElement.querySelector('app-delete-saves-dialog');
      const checkboxes = bulk.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
      expect(checkboxes[2].checked).toBeTrue();
      expect(checkboxes[1].checked).toBeFalse();
      checkboxes[0].click();
      fixture.detectChanges();
      expect(checkboxes[1].checked && checkboxes[2].checked).toBeTrue();
      checkboxes[1].click();
      fixture.detectChanges();
      expect(checkboxes[0].indeterminate).toBeTrue();
      bulk.querySelector<HTMLButtonElement>('.button:not(.button--primary)')!.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-confirm-dialog').textContent).toContain('cancel');
      fixture.nativeElement.querySelector('app-confirm-dialog .button:not(.button--primary)').click();
      fixture.detectChanges();
      expect(checkboxes[2].checked).toBeTrue();

      bulk.querySelector<HTMLButtonElement>('.button--primary')!.click();
      fixture.detectChanges();
      fixture.nativeElement.querySelector('app-confirm-dialog .button:not(.button--primary)').click();
      fixture.detectChanges();
      expect(mapper.saves().length).toBe(2);
      checkboxes[0].click();
      fixture.detectChanges();
      bulk.querySelector<HTMLButtonElement>('.button--primary')!.click();
      fixture.detectChanges();
      fixture.nativeElement.querySelector('app-confirm-dialog .button--primary').click();
      fixture.detectChanges();
      expect(mapper.saves().length).toBe(0);
      expect(fixture.nativeElement.querySelector('.saves')).toBeNull();
      expect(JSON.parse(localStorage.getItem('fe-forge.seed-saves')!)).toEqual([]);
      expect(mapper.loadedSave()).toBeNull();
      expect(state.seedMap().startStats.str).toBe(42);
      expect(fixture.nativeElement.querySelector('app-delete-saves-dialog')).toBeNull();
    });

    it('deletes only checked saves and retains the other active save', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      state.setUnit(unitId('Cai'));
      mapper.saveName.set('First map');
      mapper.saveToList();
      mapper.saveName.set('Second map');
      mapper.saveToList();
      const activeId = mapper.loadedSave()!.id;
      mapper.deletingMultiple.set(true);
      fixture.detectChanges();
      const inputs = fixture.nativeElement.querySelectorAll('app-delete-saves-dialog input');
      inputs[2].click();
      inputs[1].click();
      fixture.detectChanges();
      fixture.nativeElement.querySelector('app-delete-saves-dialog .button--primary').click();
      fixture.detectChanges();
      fixture.nativeElement.querySelector('app-confirm-dialog .button--primary').click();
      fixture.detectChanges();
      expect(mapper.saves().map((save) => save.id)).toEqual([activeId]);
      expect(mapper.loadedSave()!.id).toBe(activeId);
      expect(JSON.parse(localStorage.getItem('fe-forge.seed-saves')!).map((save: { id: string }) => save.id)).toEqual([activeId]);
    });

    it('closes bulk deletion without confirmation when nothing is selected', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      state.setUnit(unitId('Cai'));
      mapper.saveToList();
      mapper.deletingMultiple.set(true);
      fixture.detectChanges();
      fixture.nativeElement.querySelectorAll('app-delete-saves-dialog input')[1].click();
      fixture.detectChanges();
      fixture.nativeElement.querySelector('app-delete-saves-dialog .button:not(.button--primary)').click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-delete-saves-dialog')).toBeNull();
      expect(fixture.nativeElement.querySelector('app-confirm-dialog')).toBeNull();
      expect(mapper.saves().length).toBe(1);
    });

    it('confirms discarding a bulk selection without deleting any saves', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      state.setUnit(unitId('Cai'));
      mapper.saveToList();
      mapper.deletingMultiple.set(true);
      fixture.detectChanges();
      fixture.nativeElement.querySelector('app-delete-saves-dialog .button:not(.button--primary)').click();
      fixture.detectChanges();
      fixture.nativeElement.querySelector('app-confirm-dialog .button--primary').click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-delete-saves-dialog')).toBeNull();
      expect(mapper.saves().length).toBe(1);
    });

    it('keeps a deleted active map marked unsaved so another load cannot discard it silently', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      state.setUnit(unitId('Cai'));
      mapper.saveName.set('First map');
      mapper.saveToList();
      mapper.saveName.set('Second map');
      mapper.saveToList();
      expect(mapper.changeCount()).toBe(0);
      mapper.requestDelete(mapper.saves()[1]);
      fixture.detectChanges();
      fixture.nativeElement.querySelector('app-confirm-dialog .button--primary').click();
      fixture.detectChanges();
      expect(mapper.changeCount()).toBeGreaterThan(0);
      mapper.requestLoad(mapper.saves()[0]);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-confirm-dialog').textContent).toContain('unsaved change');
    });

    it('opens a modal for overwrite and only changes the save after confirmation', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      state.setUnit(unitId('Cai'));
      mapper.saveName.set('My map');
      mapper.saveToList();
      const original = mapper.saves()[0];
      state.setStartStat('str', 42);
      fixture.detectChanges();

      mapper.requestOverwrite(original);
      fixture.detectChanges();
      let dialog: HTMLDialogElement = fixture.nativeElement.querySelector('app-confirm-dialog dialog');
      expect(dialog.open).toBeTrue();
      expect(dialog.textContent).toContain('Are you sure you want to overwrite “My map”');
      expect(mapper.saves()[0]).toEqual(original);
      dialog.querySelector<HTMLButtonElement>('.button:not(.button--primary)')!.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-confirm-dialog')).toBeNull();
      expect(mapper.saves()[0]).toEqual(original);

      mapper.requestOverwrite(original);
      fixture.detectChanges();
      dialog = fixture.nativeElement.querySelector('app-confirm-dialog dialog');
      dialog.querySelector<HTMLButtonElement>('.button--primary')!.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-confirm-dialog')).toBeNull();
      expect(mapper.saves()[0].seed).not.toEqual(original.seed);
    });

    it('cancels a delete via Escape and deletes only on confirmation', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      state.setUnit(unitId('Cai'));
      mapper.saveToList();
      const save = mapper.saves()[0];
      mapper.requestDelete(save);
      fixture.detectChanges();
      const dialog: HTMLDialogElement = fixture.nativeElement.querySelector('app-confirm-dialog dialog');
      expect(dialog.textContent).toContain('Are you sure you want to delete');
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
      fixture.detectChanges();
      expect(mapper.saves().length).toBe(1);
      expect(fixture.nativeElement.querySelector('app-confirm-dialog')).toBeNull();

      mapper.requestDelete(save);
      fixture.detectChanges();
      fixture.nativeElement.querySelector('app-confirm-dialog .button--primary').click();
      fixture.detectChanges();
      expect(mapper.saves().length).toBe(0);
    });

    it('warns about unsaved changes before loading or starting a new map', () => {
      const fixture = TestBed.createComponent(SeedMapperPageComponent);
      const mapper = fixture.componentInstance;
      state.setUnit(unitId('Cai'));
      mapper.saveToList();
      const save = mapper.saves()[0];
      state.setStartStat('str', 42);

      mapper.requestLoad(save);
      fixture.detectChanges();
      let dialog: HTMLDialogElement = fixture.nativeElement.querySelector('app-confirm-dialog dialog');
      expect(dialog.textContent).toContain('Are you sure you want to load');
      expect(dialog.textContent).toContain('unsaved change');
      dialog.querySelector<HTMLButtonElement>('.button:not(.button--primary)')!.click();
      fixture.detectChanges();
      expect(state.seedMap().startStats.str).toBe(42);

      mapper.requestReset();
      fixture.detectChanges();
      dialog = fixture.nativeElement.querySelector('app-confirm-dialog dialog');
      expect(dialog.textContent).toContain('Are you sure you want to start a new growth map?');
      dialog.querySelector<HTMLButtonElement>('.button--primary')!.click();
      fixture.detectChanges();
      expect(state.seedMap().unitId).toBeNull();
    });
  });

  it('keeps the title and help in the scrolling content rather than the sticky header', () => {
    const fixture = TestBed.createComponent(SeedMapperPageComponent);
    fixture.componentInstance.betaView.set(true);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('.seeds .page-header-title h1')?.textContent).toContain('Growth Planner');
    expect(page.querySelector('.seeds .page-header-title app-help-dialog')).not.toBeNull();
    expect(page.querySelector('.page-header .page-header-title')).toBeNull();
    expect(page.querySelector('.page-header .timeline-actions')).toBeNull();
    const actions = page.querySelector('.timeline .timeline-actions');
    expect(actions?.textContent).not.toContain('Add levels');
    expect(actions?.textContent).toContain('Seed RNG');
    expect(actions?.textContent).toContain('Exam / Reclass');
    expect(page.querySelector('.seeds')?.firstElementChild?.classList.contains('page-header-title')).toBeTrue();
    expect(page.querySelector('.page-header-title')?.nextElementSibling?.classList.contains('seed--setup')).toBeTrue();
    expect(page.querySelector('.seeds > .page-header')).toBeNull();
    state.setUnit(unitId('Cai'));
    fixture.detectChanges();
    const setup = page.querySelector('.seed--setup')!;
    const header = page.querySelector('.seeds > .page-header')!;
    expect(setup.compareDocumentPosition(header) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the sticky toolbar backdrop inside the mapper scroll area', () => {
    const fixture = TestBed.createComponent(SeedMapperPageComponent);
    fixture.componentInstance.betaView.set(true);
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const seeds = host.querySelector<HTMLElement>('.seeds')!;

    for (const width of [1260, 960]) {
      host.style.width = `${width}px`;
      seeds.style.overflow = 'auto';
      expect(seeds.scrollWidth).withContext(`Mapper width ${width}`).toBe(seeds.clientWidth);
      seeds.scrollLeft = 100;
      expect(seeds.scrollLeft).withContext(`Mapper width ${width}`).toBe(0);
    }
  });

  it('shows selection tabs above each mode’s controls and puts Part 3 level with those controls', () => {
    const fixture = TestBed.createComponent(SeedMapperPageComponent);
    const mapper = fixture.componentInstance;
    const host: HTMLElement = fixture.nativeElement;
    host.style.width = '1260px';
    state.reset();

    for (const [source, control] of [
      ['manual', '[aria-label="Unit"]'],
      ['recruited', '[aria-label="Recruitment character"]'],
      ['saved', '[aria-label="Select Save"]'],
    ] as const) {
      mapper.setSetupSource(source);
      fixture.detectChanges();

      const titleRow = host.querySelector<HTMLElement>('.setup-heading')!;
      const controls = host.querySelector<HTMLElement>('.setup-controls')!;
      const modes = titleRow.querySelector<HTMLElement>('.setup-mode')!;
      expect(titleRow.querySelector('h2')).toBeNull();
      expect(modes.querySelectorAll('button').length).toBe(3);
      expect(modes.querySelectorAll('button[aria-pressed="true"]').length).toBe(1);
      expect(controls.querySelector(control)).not.toBeNull();
      expect(controls.querySelector('[aria-label="Starting Class"]')).not.toBeNull();
      expect(controls.querySelector('.part3-level button')!.textContent).toContain('+Set Lv');
      if (source !== 'recruited') {
        expect(controls.querySelector('.setup-class-controls .classes-button')).not.toBeNull();
      }

      if (window.matchMedia('(min-width: 721px)').matches) {
        const modesRect = modes.getBoundingClientRect();
        expect(controls.getBoundingClientRect().top).toBeGreaterThanOrEqual(modesRect.bottom);
        expect(controls.scrollWidth).toBe(controls.clientWidth);
      } else {
        expect(getComputedStyle(titleRow).display).toBe('flex');
        expect(getComputedStyle(controls).display).toBe('flex');
        if (source === 'saved') {
          const save = controls.querySelector<HTMLElement>('.save-selector')!.getBoundingClientRect();
          const manage = controls.querySelector<HTMLElement>('.manage-saves')!.getBoundingClientRect();
          expect(Math.abs(save.top - manage.top)).toBeLessThan(1);
        }
      }
    }
  });

  it('keeps the Part 3 level input compact on mobile and desktop', () => {
    const fixture = TestBed.createComponent(SeedMapperPageComponent);
    fixture.componentInstance.updateDeterministicSettings({ part3Level: 99 });
    fixture.detectChanges();
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:400px;border:0;visibility:hidden';
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      document.head.querySelectorAll('style').forEach((style) => doc.head.appendChild(style.cloneNode(true)));
      const header = fixture.nativeElement.querySelector('.seed-header').cloneNode(true) as HTMLElement;
      doc.body.appendChild(header);
      const input = header.querySelector<HTMLInputElement>('[aria-label="Part 3 begins at level"]')!;
      expect(input.value).toBe('99');
      for (const width of [320, 390, 1000]) {
        frame.style.width = `${width}px`;
        expect(input.getBoundingClientRect().width).withContext(`${width}px viewport`).toBeLessThanOrEqual(48);
        expect(input.scrollWidth).withContext(`${width}px viewport`).toBeLessThanOrEqual(input.clientWidth);
        expect(getComputedStyle(input).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      }
    } finally {
      frame.remove();
    }
  });

  it('manages imports, multiple deletions and the selected save download from one menu', () => {
    const fixture = TestBed.createComponent(SeedMapperPageComponent);
    const mapper = fixture.componentInstance;
    const host: HTMLElement = fixture.nativeElement;
    state.reset();
    mapper.setSetupSource('saved');
    fixture.detectChanges();
    const menu = () => host.querySelector<HTMLDetailsElement>('.manage-saves')!;
    const action = (name: string) => Array.from(menu().querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent!.trim() === name)!;
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    const upload = spyOn(input, 'click');
    expect(action('Import').disabled).toBeFalse();
    expect(action('Delete').disabled).toBeTrue();
    expect(action('Download').disabled).toBeTrue();
    menu().open = true;
    action('Import').click();
    expect(upload).toHaveBeenCalled();
    expect(menu().open).toBeFalse();

    state.setUnit(unitId('Cai'));
    mapper.saveToList();
    fixture.detectChanges();
    const saved = mapper.selectedSave()!;
    const download = spyOn(mapper, 'downloadSave');
    menu().open = true;
    action('Download').click();
    expect(download).toHaveBeenCalledOnceWith(saved);
    expect(menu().open).toBeFalse();
    menu().open = true;
    action('Delete').click();
    fixture.detectChanges();
    expect(mapper.deletingMultiple()).toBeTrue();
    expect(host.querySelector('app-delete-saves-dialog')).not.toBeNull();
    mapper.deletingMultiple.set(false);
    state.reset();
    fixture.detectChanges();
    expect(action('Delete').disabled).toBeFalse();
    expect(action('Download').disabled).toBeTrue();
    menu().open = true;
    action('Delete').click();
    fixture.detectChanges();
    expect(Array.from(host.querySelectorAll<HTMLInputElement>('app-delete-saves-dialog input[type="checkbox"]'))
      .every((checkbox) => !checkbox.checked)).toBeTrue();
    mapper.deletingMultiple.set(false);
    fixture.detectChanges();

    menu().open = true;
    menu().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(menu().open).toBeFalse();
    menu().open = true;
    document.body.click();
    expect(menu().open).toBeFalse();
  });

  it('keeps the recruitment dropdown above an overlapping timeline', () => {
    const fixture = TestBed.createComponent(SeedMapperPageComponent);
    const mapper = fixture.componentInstance;
    const host: HTMLElement = fixture.nativeElement;
    Object.assign(host.style, { position: 'fixed', top: '0', left: '0', width: '100%', height: '600px', zIndex: '10000' });
    document.body.appendChild(host);
    try {
      state.reset();
      mapper.setSetupSource('recruited');
      fixture.detectChanges();
      host.querySelector<HTMLInputElement>('[aria-label="Recruitment character"]')!.focus();
      fixture.detectChanges();
      const panel = host.querySelector<HTMLElement>('.unit-picker .panel')!;
      const timeline = host.querySelector<HTMLElement>('.timeline-bar')!;
      const timelineContainer = timeline.closest<HTMLElement>('app-seed-timeline')!.parentElement!;
      const panelRect = panel.getBoundingClientRect();
      const delta = timeline.getBoundingClientRect().top - panelRect.top - 10;
      timelineContainer.style.marginTop = `${-delta}px`;
      const barRect = timeline.getBoundingClientRect();
      const x = panelRect.left + 20;
      const y = Math.max(panelRect.top, barRect.top) + 10;
      expect(y).toBeLessThan(Math.min(panelRect.bottom, barRect.bottom));
      expect(panel.contains(document.elementFromPoint(x, y))).toBeTrue();
    } finally {
      fixture.destroy();
      host.remove();
    }
  });

  it('keeps compact mount and bond controls in the setup header and preserves their selections', () => {
    const fixture = TestBed.createComponent(SeedMapperPageComponent);
    const mapper = fixture.componentInstance;
    const host: HTMLElement = fixture.nativeElement;
    const rider = classes.find((unitClass) => unitClass.name === 'Ornius Rider')!;
    state.setUnit(unitId('Anatolia'));
    state.addAvailableClass(rider.id);
    state.setClass(state.seedMap().sections[0].id, rider.id);
    fixture.detectChanges();

    const controls = host.querySelector<HTMLElement>('.seed-header .setup-mount-controls')!;
    expect(controls).not.toBeNull();
    const mount = mapper.mountsForClass(rider.id).find((candidate) => candidate.name === 'Wild Ornius')!;
    const picker = fixture.debugElement.queryAll(By.directive(SearchableSelectComponent))
      .map((element) => element.componentInstance as SearchableSelectComponent)
      .find((select) => select.label() === 'Mount')!;
    picker.valueChange.emit(mount.id);
    fixture.detectChanges();
    const bond = controls.querySelector<HTMLSelectElement>('select[aria-label="Bond Level"]')!;
    bond.value = '3';
    bond.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(mapper.sectionViews()[0].mount?.name).toBe('Wild Ornius');
    expect(mapper.sectionViews()[0].mountLevel).toBe(3);

    state.setClass(state.seedMap().sections[0].id, noble.id);
    fixture.detectChanges();
    expect(host.querySelector('.setup-mount-controls')).toBeNull();
  });

  it('restores the exact scroll position captured before opening a dropdown', () => {
    const main = document.createElement('main');
    const select = document.createElement('app-searchable-select');
    main.append(select);
    const scroll = spyOn(main, 'scrollTo');
    component['dropdownScroll'] = { select, scroller: main, top: 275 };

    component['restoreDropdownPosition'](select);

    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.calls.mostRecent().args as unknown as [ScrollToOptions])
      .toEqual([{ top: 275, behavior: 'auto' }]);
  });

  describe('stat boosters', () => {
    const seed = () => component.sectionViews()[0];

    it('caps starting stats restored from older saves', () => {
      const snapshot = state.snapshot();
      snapshot.startStats.hp = 120;
      state.restore(snapshot, null);
      expect(component.startStatsOf(seed())[STAT_KEYS.indexOf('hp')].value).toBe(99);
    });

    it('adds permanent gains at their selected level without changing growth observations or the +10 bonus pool', () => {
      state.setUnit(unitId('Cai'));
      state.setStartStat('str', 10);
      state.addLevel(seed().section.id);
      const last = seed().section.rows.at(-1)!;
      const before = component.endStatsOf(seed())[STAT_KEYS.indexOf('str')].value!;
      const marks = { ...last.marks };
      expect(state.setBoosters(seed().section.id, [{ rowId: last.id, counts: { str: 3, mov: 3 } }])).toBeNull();
      expect(component.startStatsOf(seed())[STAT_KEYS.indexOf('str')].value).toBe(10);
      expect(component.endStatsOf(seed())[STAT_KEYS.indexOf('str')].value).toBe(before + 6);
      expect(seed().section.rows.at(-1)!.marks).toEqual(marks);
      expect(component.statTotalTitle(component.endStatsOf(seed())[STAT_KEYS.indexOf('str')])).toContain('stat boosters');
      component.openProjection(seed());
      expect(component.projection()!.start.stats.str).toBe(before + 6);
      expect(component.projection()!.usedBoosters.str).toBe(3);
      expect(component.projection()!.boosterHistory.at(-1)!.counts.str).toBe(3);
    });

    it('caps boosted stats at 99 and consumes boosters even at the cap', () => {
      state.setStartStat('hp', 119);
      state.setStartStat('str', 98);
      expect(state.setBoosters(seed().section.id, [{ rowId: null, counts: { hp: 5, str: 4 } }])).toBeNull();
      expect(component.endStatsOf(seed())[0].value).toBe(99);
      expect(component.endStatsOf(seed())[STAT_KEYS.indexOf('str')].value).toBe(99);
      component.openBoosters(seed());
      expect(component.boosterEditor()!.entries[0].counts).toEqual({ hp: 5, str: 4 });
    });

    it('inherits only uses before a fork, with independent remaining allowances and descendant-safe edits', () => {
      state.setUnit(unitId('Cai'));
      state.addLevel(seed().section.id);
      const anchor = seed().section.rows[0].id;
      const later = seed().section.rows[1].id;
      expect(state.setBoosters(seed().section.id, [
        { rowId: anchor, counts: { str: 1 } }, { rowId: later, counts: { str: 3 } },
      ])).toBeNull();
      const first = state.addBranch(seed().section.id, anchor, { classId: noble.id, chance: 0, passed: true, reclass: true })!;
      const second = state.addBranch(seed().section.id, anchor, { classId: noble.id, chance: 0, passed: true, reclass: true })!;
      const byId = (id: number) => state.seedMap().sections.find((section) => section.id === id)!;
      expect(state.setBoosters(first, [{ rowId: null, counts: { str: 3 } }])).toBeNull();
      expect(state.setBoosters(second, [{ rowId: null, counts: { str: 2 } }])).toBeNull();
      expect(boosterUsage(state.seedMap().sections, byId(first)).str).toBe(4);
      expect(boosterUsage(state.seedMap().sections, byId(second)).str).toBe(3);
      const changes = state.changeCount();
      expect(state.setBoosters(first, [{ rowId: null, counts: { str: 4 } }])).toContain('Energy Drop');
      expect(state.changeCount()).toBe(changes);
      expect(state.setBoosters(seed().section.id, [{ rowId: anchor, counts: { str: 2 } }])).toContain('inherited');
      expect(boosterUsage(state.seedMap().sections, byId(first)).str).toBe(4);
      component.openBoosters(component.sectionViews().find((view) => view.section.id === first)!);
      expect(component.boosterEditor()!.inherited.str).toBe(1);
    });

    it('accounts for boosters before exam floors so permanent gains are not added twice', () => {
      state.setUnit(unitId('Cai'));
      state.setStartStat('str', 0);
      allow('Gladiator');
      const floor = gladiator.classFloorStats.str;
      expect(state.setBoosters(seed().section.id, [{ rowId: null, counts: { str: 3 } }])).toBeNull();
      state.addLevel(seed().section.id);
      const branchId = state.addBranch(seed().section.id, seed().section.rows[0].id, {
        classId: gladiator.id, chance: 100, passed: true,
      })!;
      const branch = component.sectionViews().find((view) => view.section.id === branchId)!;
      expect(component.examBoostOf(branch).str).toBe(Math.max(0, floor - 6));
    });

    it('round-trips booster levels and rejects malformed or over-limit imported counts', () => {
      state.setBoosters(seed().section.id, [
        { rowId: null, counts: { str: 1 } }, { rowId: seed().section.rows[0].id, counts: { str: 2, mov: 3 } },
      ]);
      const serializer = TestBed.inject(SeedSerializerService);
      const dto = serializer.toDto(state.snapshot());
      const wrap = () => ({ version: 2, seed: dto });
      const loaded = migrateSave(wrap());
      state.reset();
      state.restore(serializer.fromDto(loaded.seed), null);
      expect(boosterUsage(state.seedMap().sections, seed().section).str).toBe(3);
      expect(seed().section.boosters![1].rowId).toBe(seed().section.rows[0].id);
      dto.sections[0].boosters![1].counts.str = 4;
      expect(() => migrateSave(wrap())).toThrowError(/Energy Drop/);
      dto.sections[0].boosters![1].counts.str = -1;
      expect(() => migrateSave(wrap())).toThrowError(/Energy Drop/);
      dto.sections[0].boosters![1].counts.str = 2;
      dto.sections[0].boosters![1].row = 999;
      expect(() => migrateSave(wrap())).toThrowError(/missing level/);
    });

    it('removes uses attached to a removed row and refunds its allowance', () => {
      state.addLevel(seed().section.id);
      const row = seed().section.rows.at(-1)!;
      state.setBoosters(seed().section.id, [{ rowId: row.id, counts: { str: 4 } }]);
      state.removeLevel(seed().section.id, row.id);
      expect(seed().section.boosters).toEqual([]);
      expect(boosterUsage(state.seedMap().sections, seed().section).str).toBe(0);
    });
  });

  describe('draft level entry', () => {
    const seed = () => component.sectionViews()[0];

    it('does not change the map or dirty count when opened or cancelled', () => {
      const before = state.snapshot();
      const changes = state.changeCount();
      component.openLevelEntry(seed());
      expect(component.levelEntry()!.rows[0].level).toBe(3);
      component.levelEntry.set(null);
      expect(state.snapshot()).toEqual(before);
      expect(state.changeCount()).toBe(changes);
    });

    it('adds a batch atomically, matches comparator row IDs, and round-trips its marks', () => {
      state.addComparator(seed().section.id);
      const before = state.changeCount();
      component.openLevelEntry(seed());
      component.onLevelsConfirmed([{ ...toGrowth(null), str: 1 }, { ...toGrowth(null), hp: 1 }]);
      expect(seed().section.rows.length).toBe(3);
      expect(state.changeCount()).toBe(before + 1);
      expect(seed().section.rows.slice(1).map((row) => row.marks)).toEqual([
        { ...toGrowth(null), str: 1 }, { ...toGrowth(null), hp: 1 },
      ]);
      expect(seed().section.comparators[0].rows.map((row) => row.id)).toEqual(seed().section.rows.map((row) => row.id));
      expect(seed().section.comparators[0].rows.every((row) => row.marks.str === 0)).toBeTrue();
      const serializer = TestBed.inject(SeedSerializerService);
      const saved = serializer.toDto(state.snapshot());
      state.reset();
      state.restore(serializer.fromDto(saved), null);
      expect(seed().section.rows[1].marks.str).toBe(1);
      expect(seed().section.rows[2].marks.hp).toBe(1);
    });

    it('only appends to the explicitly selected branch, not the latest branch', () => {
      state.setUnit(unitId('Cai'));
      state.addLevel(seed().section.id);
      const anchor = seed().section.rows[0].id;
      const first = state.addBranch(seed().section.id, anchor, { classId: gladiator.id, chance: 100, passed: true })!;
      const latest = state.addBranch(seed().section.id, anchor, { classId: noble.id, chance: 0, passed: false })!;
      component.timelineFocusId.set(first);
      component.openLevelEntry(component.focusedTimeline());
      component.onLevelsConfirmed([{ ...toGrowth(null), str: 1 }]);
      const byId = (id: number) => state.seedMap().sections.find((section) => section.id === id)!;
      expect(byId(first).rows.length).toBe(2);
      expect(byId(latest).rows.length).toBe(1);
      expect(seed().section.rows.length).toBe(2);
    });

    it('previews shared observations and updates identical roll/growth rows on confirmation', () => {
      state.setUnit(unitId('Cai'));
      const anchor = seed().section.rows[0].id;
      state.addLevel(seed().section.id);
      state.addLevel(seed().section.id);
      state.toggleStat(seed().section.id, seed().section.rows[2].id, 'str');
      const branchId = state.addBranch(seed().section.id, anchor, { classId: noble.id, chance: 0, passed: true, reclass: true })!;
      const branch = () => component.sectionViews().find((view) => view.section.id === branchId)!;
      component.openLevelEntry(branch());
      expect(component.levelEntry()!.rows[0].sharedWith).toBe('Seed Lv 4');
      expect(component.levelEntry()!.rows[0].marks.str).toBe(1);
      component.onLevelsConfirmed([{ ...toGrowth(null), hp: 1 }]);
      expect(seed().section.rows[2].marks).toEqual({ ...toGrowth(null), hp: 1 });
      expect(branch().section.rows[1].marks).toEqual(seed().section.rows[2].marks);
    });

    it('bounds batches at Lv 99, disables reopening there, and rejects oversized batches', () => {
      state.setStatsLevel(96);
      component.openLevelEntry(seed());
      expect(component.levelEntry()!.rows.map((row) => row.level)).toEqual([98, 99]);
      component.onLevelsConfirmed([toGrowth(null), toGrowth(null), toGrowth(null)]);
      expect(component.levelEntryError()).toContain('valid number');
      expect(seed().section.rows.length).toBe(1);
      component.onLevelsConfirmed([toGrowth(null), toGrowth(null)]);
      expect(component.endLevelOf(seed())).toBe(99);
      expect(component.canAddLevel(seed())).toBeFalse();
      component.openLevelEntry(seed());
      expect(component.levelEntry()).toBeNull();
    });

    it('reports a stale draft without appending to a changed timeline', () => {
      component.openLevelEntry(seed());
      state.addLevel(seed().section.id);
      component.onLevelsConfirmed([toGrowth(null)]);
      expect(component.levelEntryError()).toContain('timeline changed');
      expect(seed().section.rows.length).toBe(2);
    });

    it('carries forward the last inline class and mount and previews class growth gates correctly', () => {
      state.setUnit(unitId('Cai'));
      state.setStatsLevel(33);
      allow('Charioteer');
      state.setReclass(seed().section.id, seed().section.rows[0].id, classes.find((unitClass) => unitClass.name === 'Charioteer')!.id);
      component.openLevelEntry(seed());
      const preview = component.levelEntry()!.rows.slice(0, 2);
      expect(preview.map((row) => row.level)).toEqual([35, 36]);
      expect(preview.map((row) => row.className)).toEqual(['Charioteer', 'Charioteer']);
      component.onLevelsConfirmed([toGrowth(null), toGrowth(null)]);
      expect(preview.map((row) => row.growth)).toEqual([component.rowGrowth(seed(), 1), component.rowGrowth(seed(), 2)]);
    });
  });

  it('adds battalions to the shared +10 bonus cap and names the source', () => {
    const section = () => component.sectionViews()[0];
    const battalion = component.battalions().find((candidate) => candidate.spd > 0)!;
    const spd = STAT_KEYS.indexOf('spd');
    component.onBattalionChange(section(), String(battalion.id));
    let total = component.endStatsOf(section())[spd];
    expect(total.value).toBe(13 + battalion.spd);
    expect(component.statTotalTitle(total)).toContain(battalion.name);
    allow('The Blade');
    state.setAbilities(section().section.id, ['Divine Insight']);
    total = component.endStatsOf(section())[spd];
    expect(total.value).toBe(23);
    expect(total.capped).toBe(battalion.spd);
    expect(total.assignedBonus).toBe(battalion.spd);
    expect(total.modifierBonus).toBe(10 - battalion.spd);
    expect(component.statTotalTitle(total)).toContain(`Assigned +${battalion.spd}; Modifier +${10 - battalion.spd}`);
    expect(component.statHasBonus(total)).toBeTrue();
    component.onBattalionChange(section(), '');
    expect(component.battalionOf(section())).toBeNull();
  });

  it('inherits and saves battalions, warns about missing names, and accepts older saves', () => {
    state.setUnit(unitId('Cai'));
    const section = state.seedMap().sections[0];
    const battalion = component.battalions()[0];
    state.setBattalion(section.id, battalion.id);
    state.addLevel(section.id);
    state.addBranch(section.id, section.rows[0].id, { classId: gladiator.id, chance: 100, passed: true });
    const serializer = TestBed.inject(SeedSerializerService);
    const dto = serializer.toDto(state.snapshot());
    expect(dto.sections.map((entry) => entry.battalion)).toEqual([battalion.name, battalion.name]);
    state.restore(serializer.fromDto(migrateSave({ version: 2, seed: dto }).seed), null);
    expect(state.seedMap().sections.map((entry) => entry.battalionId)).toEqual([battalion.id, battalion.id]);
    component.openProjection(component.sectionViews().at(-1)!);
    expect(component.projection()!.battalion?.id).toBe(battalion.id);
    dto.sections[0].battalion = 'Missing battalion';
    expect(serializer.missingNames(dto)).toContain('Missing battalion');
    dto.sections.forEach((entry) => delete entry.battalion);
    state.restore(serializer.fromDto(migrateSave({ version: 2, seed: dto }).seed), null);
    expect(component.sectionViews().every((view) => component.battalionOf(view) === null)).toBeTrue();
  });

  it('caps base and level gains before adding class and non-class bonuses', () => {
    state.setUnit(unitId('Lysander'));
    allow('Gladiator');
    const section = () => component.sectionViews()[0];
    state.setClass(section().section.id, gladiator.id);
    for (const stat of STAT_KEYS) {
      state.setStartStat(stat, MAX_BASE_STATS[stat] - 1 + noble.bonusStats[stat]);
    }
    const battalion = component.battalions().find((candidate) => candidate.str > 0)!;
    state.setBattalion(section().section.id, battalion.id);
    allow('The Blade');
    state.setAbilities(section().section.id, ['Divine Insight']);
    state.addLevel(section().section.id);
    for (const row of section().section.rows) {
      for (const stat of STAT_KEYS) {
        state.toggleStat(section().section.id, row.id, stat);
      }
    }
    const totals = component.endStatsOf(section());
    for (const [index, stat] of STAT_KEYS.entries()) {
      expect(totals[index].baseValue).toBe(MAX_BASE_STATS[stat]);
      expect(totals[index].value).toBe(MAX_BASE_STATS[stat] + gladiator.bonusStats[stat] +
        totals[index].assignedBonus + totals[index].modifierBonus);
      expect(totals[index].gained).toBe(1);
    }
    expect(totals[STAT_KEYS.indexOf('str')].value).toBeGreaterThan(99);
    component.openProjection(section());
    expect(component.projection()!.start.stats).toEqual(MAX_BASE_STATS);
    expect(component.projection()!.actuals.at(-1)!.stats).toEqual(MAX_BASE_STATS);
  });

  describe('equipment', () => {
    const sword = ITEMS.find((item) => item.Name === 'Wooden Sword')!;
    const original = sword.BonusStats;
    beforeEach(() => { sword.BonusStats = [{ Spd: 4, Str: 2 }]; });
    afterEach(() => { sword.BonusStats = original; });

    it('floors class-penalized stats after applying equipment and preserves the breakdown', () => {
      state.setStartStat('spd', 1);
      allow('Dreadnought');
      const section = state.seedMap().sections[0];
      state.setReclass(section.id, section.rows[0].id, classes.find((entry) => entry.name === 'Dreadnought')!.id);
      const speed = () => component.endStatsOf(component.sectionViews()[0])[STAT_KEYS.indexOf('spd')];
      expect(speed().value).toBe(0);
      expect(component.statTotalTitle(speed())).toContain('Base Value 1; Class -5; Assigned +0; Modifier +0; Minimum 0');
      expect(component.statHasBonus(speed())).toBeFalse();

      sword.BonusStats = [{ Spd: 4 }];
      state.setEquipment(section.id, [sword.Name]);
      expect(speed().value).toBe(0);
      expect(component.statHasBonus(speed())).toBeTrue();
      sword.BonusStats = [{ Spd: 6 }];
      state.setEquipment(section.id, []);
      state.setEquipment(section.id, [sword.Name]);
      expect(speed().value).toBe(2);
      expect(component.statHasBonus(speed())).toBeTrue();
    });

    it('shares the stat cap with abilities and names equipment in the bonus tooltip', () => {
      const id = state.seedMap().sections[0].id;
      const spd = STAT_KEYS.indexOf('spd');
      const str = STAT_KEYS.indexOf('str');
      state.setEquipment(id, [sword.Name]);
      let totals = component.endStatsOf(component.sectionViews()[0]);
      expect(totals[spd].value).toBe(10 + spd + 4);
      expect(totals[str].value).toBe(10 + str + 2);
      expect(component.statTotalTitle(totals[spd])).toContain('Wooden Sword');
      allow('The Blade');
      state.setAbilities(id, ['Divine Insight']);
      totals = component.endStatsOf(component.sectionViews()[0]);
      expect(totals[spd].value).toBe(10 + spd + 10);
      expect(totals[spd].capped).toBe(4);
      expect(component.statTotalTitle(totals[spd])).toContain('Class +0; Assigned +0; Modifier +10');
      expect(component.statHasBonus(totals[spd])).toBeTrue();
      state.setEquipment(id, []);
      expect(component.endStatsOf(component.sectionViews()[0])[str].value).toBe(10 + str);
    });

    it('retains equipment through exams, serialization, migration and restoration', () => {
      const id = state.seedMap().sections[0].id;
      component.equipmentSectionId.set(id);
      component.onEquipmentConfirmed([sword.Name]);
      expect(component.equipmentSectionId()).toBeNull();
      state.addLevel(id);
      state.addExam(id, state.seedMap().sections[0].rows[0].id, {
        classId: gladiator.id, chance: 100, passed: true,
      });
      const serializer = TestBed.inject(SeedSerializerService);
      const seed = serializer.toDto(state.snapshot());
      const loaded = migrateSave({ version: 2, seed });
      state.reset();
      state.restore(serializer.fromDto(loaded.seed), null);
      expect(state.seedMap().sections.map((section) => section.equipment)).toEqual([[sword.Name], [sword.Name]]);
      expect(state.seedMap().sections.map((section) => section.weapon)).toEqual(['sword', 'sword']);
      expect(serializer.missingNames(seed)).toEqual([]);
      seed.sections[0].equipment = ['Missing item'];
      expect(serializer.missingNames(seed)).toContain('Missing item');
    });

    it('loads older saves without equipment', () => {
      const serializer = TestBed.inject(SeedSerializerService);
      const seed = serializer.toDto(state.snapshot());
      seed.sections.forEach((section) => delete section.equipment);
      const loaded = migrateSave({ version: 2, seed });
      state.restore(serializer.fromDto(loaded.seed), null);
      expect(state.seedMap().sections[0].equipment).toEqual([]);
    });

    it('preserves the exact upgrade name through serialization and restoration', () => {
      state.setEquipment(state.seedMap().sections[0].id, ['Wooden Sword+1']);
      const serializer = TestBed.inject(SeedSerializerService);
      const seed = serializer.toDto(state.snapshot());
      expect(serializer.missingNames(seed)).toEqual([]);
      state.reset();
      state.restore(serializer.fromDto(seed), null);
      expect(state.seedMap().sections[0].equipment).toEqual(['Wooden Sword+1']);
      expect(state.seedMap().sections[0].weapon).toBe('sword');
    });

    it('passes equipment to projections and hides the legacy ability weapon picker', () => {
      component.onUnitChange(unitId('Cai'));
      const id = state.seedMap().sections[0].id;
      state.setEquipment(id, [sword.Name]);
      component.openAbilityPicker(component.sectionViews()[0]);
      expect(component.pickerConfig()!.weaponNeeded).toBeFalse();
      state.addLevel(id);
      component.openProjection(component.sectionViews()[0]);
      expect(component.projection()!.equipment).toEqual([sword.Name]);
    });
  });

  it('shows the entered stats as-is while the base section is Noble/Commoner', () => {
    state.setClass(state.seedMap().sections[0].id, noble.id);

    expect(baseStats()).toEqual(STAT_KEYS.map((_, index) => 10 + index));
  });

  it('sets the fixed class as the Growth Mapper section and only available class', () => {
    const guardian = classes.find((unitClass) => unitClass.name === 'Guardian')!;
    const battlemaster = classes.find((unitClass) => unitClass.name === 'Battlemaster')!;

    component.onUnitChange(unitId('Klapka'));
    expect(component.sectionViews()[0].classId).toBe(guardian.id);
    expect(component.availableClasses(component.sectionViews()[0]).map((unitClass) => unitClass.name)).toEqual(['Guardian']);

    component.onUnitChange(unitId('Tahonia'));
    component.confirmPending();
    expect(component.sectionViews()[0].classId).toBe(battlemaster.id);
    expect(component.availableClasses(component.sectionViews()[0]).map((unitClass) => unitClass.name)).toEqual(['Battlemaster']);
  });

  it("fills the starting stats with the character's Lv 1 base stats, but not from another starting level", () => {
    component.onUnitChange(unitId('Cai'));
    expect(state.seedMap().startStats).toEqual({ hp: 27, str: 10, mag: 7, spd: 8, dex: 8, def: 6, res: 5, lck: 6, cha: 5 });

    component.onUnitChange(unitId('Eshmel (F)'));
    component.confirmPending();
    expect(state.seedMap().startStats.str).toBe(12);

    state.reset();
    state.setStatsLevel(10);
    state.setStartStat('str', 20);
    component.onUnitChange(unitId('Peter'));
    expect(state.seedMap().startStats.str).toBe(20);
  });

  it('adds the class bonus stats when the base section switches from Noble/Commoner to Gladiator', () => {
    state.addAvailableClass(gladiator.id);
    state.setClass(state.seedMap().sections[0].id, gladiator.id);

    expect(component.sectionViews()[0].classId).toBe(gladiator.id);
    expect(baseStats()).toEqual(
      STAT_KEYS.map((stat, index) => 10 + index + gladiator.bonusStats[stat] - noble.bonusStats[stat]),
    );
    expect(gladiator.bonusStats.str).toBeGreaterThan(0);
  });

  it('adds equipped stat abilities to the shown stats and removes them when unequipped', () => {
    const section = () => state.seedMap().sections[0];
    const spd = STAT_KEYS.indexOf('spd');
    const str = STAT_KEYS.indexOf('str');
    const mag = STAT_KEYS.indexOf('mag');

    allow('The Blade', 'Ornius Rider');
    state.setAbilities(section().id, ['Divine Insight', 'Offense Basics']);
    const totals = component.endStatsOf(component.sectionViews()[0]);

    expect(totals[spd].value).toBe(10 + spd + 10);
    expect(totals[str].value).toBe(10 + str + 1);
    expect(totals[mag].value).toBe(10 + mag + 1);
    expect(totals[spd].abilitySources).toEqual(['Divine Insight']);
    expect(component.statTotalTitle(totals[spd])).toContain('+10 from Divine Insight');

    component.openAbilityPicker(component.sectionViews()[0]);
    component.onPickerConfirmed(['Offense Basics']);

    expect(component.pickerDialog()).toBeNull();
    expect(baseStats()[spd]).toBe(10 + spd);
    expect(baseStats()[str]).toBe(10 + str + 1);
  });

  it('projects from the starting stats, with every mapped level as an actual to compare', () => {
    component.onUnitChange(unitId('Cai'));
    const seedId = state.seedMap().sections[0].id;
    state.setClass(seedId, noble.id);
    state.addLevel(seedId);
    state.addLevel(seedId);
    component.openProjection(component.sectionViews()[0]);
    const projected = component.projection()!;
    const start = state.seedMap().statsLevel;
    const rows = state.seedMap().sections[0].rows.length;
    const levels = Array.from({ length: rows }, (_, index) => start + index);

    expect(projected.history.start.level).toBe(start);
    expect(projected.history.steps.map((step) => step.fromLevel)).toEqual(levels);
    expect(projected.actuals.map((actual) => actual.level)).toEqual(levels.map((level) => level + 1));
    expect(projected.history.start.stats).toEqual(jasmine.objectContaining({ str: state.seedMap().startStats.str! }));
    expect(projected.start.level).toBe(start + rows);
  });

  it('opens Projected Stats at Lv 99 while still requiring all starting stats', () => {
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    component.onUnitChange(unitId('Cai'));
    state.setStatsLevel(98);
    const view = () => component.sectionViews()[0];
    expect(component.endLevelOf(view())).toBe(99);
    expect(component.canProject(view())).toBeTrue();
    expect(component.projectionHint(view())).toContain('completed build');
    component.openProjection(view());
    expect(component.projection()).toBeNull();
    const transferred = TestBed.inject(ProjectionSaveStorageService).pendingTransfers()[0];
    expect(transferred.options.level).toBe(99);
    expect(transferred.actuals!.at(-1)!.level).toBe(99);
    expect(navigate).toHaveBeenCalledWith(['/projected-stats']);
    state.setStartStat('str', null);
    expect(component.canProject(view())).toBeFalse();
    expect(component.projectionHint(view())).toBe('Enter every starting stat first');
  });

  it('transfers only the focused completed branch and displays it as a full Projected Stats build', () => {
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    component.onUnitChange(unitId('Cai'));
    state.setStatsLevel(97);
    const parent = component.sectionViews()[0];
    state.addLevel(parent.section.id);
    const branchId = state.addBranch(parent.section.id, parent.section.rows[0].id, {
      classId: gladiator.id, chance: 100, passed: true,
    })!;
    state.toggleStat(parent.section.id, state.seedMap().sections[0].rows[1].id, 'str');
    const branch = component.sectionViews().find((view) => view.section.id === branchId)!;
    state.toggleStat(branchId, branch.section.rows[0].id, 'mag');
    state.setEquipment(branchId, ['Wooden Sword']);
    component.openProjection(component.sectionViews().find((view) => view.section.id === branchId)!);
    const storage = TestBed.inject(ProjectionSaveStorageService);
    const transferred = storage.pendingTransfers()[0];
    expect(transferred.actuals!.map((actual) => actual.level)).toEqual([98, 99]);
    expect(transferred.actual!.stats.str).toBe(state.seedMap().startStats.str);
    expect(transferred.actual!.stats.mag).toBe(state.seedMap().startStats.mag! + 1);
    expect(transferred.steps.at(-1)!.unitClass.name).toBe('Gladiator');
    expect(transferred.equipment).toEqual(['Wooden Sword']);
    expect(transferred.name).toContain(branch.title);
    const fixture = TestBed.createComponent(ProjectedStatsPageComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    const build = fixture.debugElement.query(By.directive(ProjectionBuildComponent)).componentInstance as ProjectionBuildComponent;
    expect(storage.pendingTransfers()).toEqual([]);
    expect(page.builds().length).toBe(1);
    expect(build.level()).toBe(99);
    expect(build.start()!.actuals).toEqual(transferred.actuals);
    expect(build.rows().find((row) => row.stat === 'mag')!.actual).not.toBeNull();
  });

  it('reports cancelled navigation and removes the unconsumed transfer before retrying', fakeAsync(() => {
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(false);
    component.onUnitChange(unitId('Cai'));
    state.setStatsLevel(98);
    component.openProjection(component.sectionViews()[0]);
    flushMicrotasks();
    expect(component.status()).toContain('Could not open Projected Stats');
    expect(TestBed.inject(ProjectionSaveStorageService).pendingTransfers()).toEqual([]);
    navigate.and.resolveTo(true);
    component.openProjection(component.sectionViews()[0]);
    flushMicrotasks();
    expect(TestBed.inject(ProjectionSaveStorageService).pendingTransfers().length).toBe(1);
  }));

  it('carries equipped abilities into a new exam and keeps them through save and load', () => {
    const seedId = state.seedMap().sections[0].id;
    state.setAbilities(seedId, ['Divine Might']);
    state.addLevel(seedId);
    const examId = state.addExam(seedId, state.seedMap().sections[0].rows[0].id, {
      classId: gladiator.id,
      chance: 100,
      passed: true,
    })!;

    expect(state.seedMap().sections.find((section) => section.id === examId)!.abilities).toEqual(['Divine Might']);

    const snapshot = state.snapshot();
    state.reset();
    state.restore(snapshot, null);

    expect(state.seedMap().sections.map((section) => section.abilities)).toEqual([['Divine Might'], ['Divine Might']]);
  });

  it('opens the ability dialog with the equipped abilities ticked and a limit of five', () => {
    allow('The Trident');
    state.setAbilities(state.seedMap().sections[0].id, ['Divine Wall']);
    component.openAbilityPicker(component.sectionViews()[0]);
    const config = component.pickerConfig()!;

    expect(config.selected).toEqual(['Divine Wall']);
    expect(config.max).toBe(5);
    expect(config.groups.map((group) => group.label)).toEqual(['Class abilities']);
    expect(config.groups[0].items.map((item) => item.name)).not.toContain('Divine Law');
  });

  it('adds and removes available classes when the class dialog is confirmed, keeping Noble/Commoner', () => {
    const hunter = classes.find((unitClass) => unitClass.name === 'Hunter')!;
    state.addAvailableClass(gladiator.id);
    component.openClassPicker();
    const items = component.pickerConfig()!.groups.flatMap((group) => group.items);

    expect(items.find((item) => item.name === noble.name)!.fixed).toBeTrue();
    expect(component.pickerConfig()!.selected).toEqual([String(gladiator.id)]);

    component.onPickerConfirmed([String(noble.id), String(hunter.id)]);

    expect(state.seedMap().availableClassIds).toEqual([hunter.id]);
    expect(component.availableClassNames(component.sectionViews()[0])).toEqual(
      jasmine.arrayContaining([noble.name, hunter.name]),
    );
  });

  it('leaves everything unchanged when the dialog is closed without confirming', () => {
    component.openClassPicker();
    component.closePicker();

    expect(component.pickerConfig()).toBeNull();
    expect(state.seedMap().availableClassIds).toEqual([]);
  });

  describe("Mu's Warrior's Blood", () => {
    const view = () => component.sectionViews()[0];
    const sectionId = () => state.seedMap().sections[0].id;
    const options = () => {
      component.openAbilityPicker(view());
      return component.pickerConfig()!.groups.flatMap((group) => group.items.map((item) => item.name));
    };
    const stat = (key: (typeof STAT_KEYS)[number]) => baseStats()[STAT_KEYS.indexOf(key)]!;
    const base = (key: (typeof STAT_KEYS)[number]) => 10 + STAT_KEYS.indexOf(key);
    const reach = (level: number) => state.setStatsLevel(level - 1);

    it('offers Mu class abilities and one Warrior’s Blood entry at the appropriate levels', () => {
      expect(options()).not.toContain("Warrior's Blood");

      state.setUnit(unitId('Mu'));
      allow('Gladiator');
      reach(19);
      expect(options()).toContain('Attack Basics');
      expect(options()).not.toContain("Warrior's Blood");
      expect(options()).not.toContain("Warrior's Blood+");
      const item = (name: string) => component.pickerConfig()!.groups.flatMap((group) => group.items).find((candidate) => candidate.name === name)!;

      reach(20);
      expect(options()).toContain("Warrior's Blood");
      expect(item("Warrior's Blood").locked).toBeUndefined();
      expect(options()).not.toContain("Warrior's Blood+");

      state.setAbilities(sectionId(), ["Warrior's Blood"]);
      reach(35);
      expect(options()).not.toContain("Warrior's Blood");
      expect(item("Warrior's Blood+").locked).toBeUndefined();
      expect(item("Warrior's Blood+").id).toBe("Warrior's Blood");
      expect(component.pickerConfig()!.selected).toEqual(["Warrior's Blood"]);
      component.onPickerConfirmed(component.pickerConfig()!.selected);
      expect(component.equippedAbilities(view()).map((ability) => ability.name)).toEqual(["Warrior's Blood+"]);
      reach(34);
      expect(component.equippedAbilities(view()).map((ability) => ability.name)).toEqual(["Warrior's Blood"]);
    });

    it('lists Mu, not Mu*, among the units', () => {
      const names = component.units().map((unit) => unit.name);

      expect(names).toContain('Mu');
      expect(names).not.toContain('Mu*');
    });

    it('uses the Inventory weapon only once learned and upgrades the bonus at Lv 35', () => {
      state.setUnit(unitId('Mu'));
      state.setAbilities(sectionId(), ["Warrior's Blood"]);
      component.equipmentSectionId.set(sectionId());
      component.onEquipmentConfirmed(['Wooden Sword']);
      reach(19);
      expect(stat('spd')).toBe(base('spd'));

      reach(20);
      expect(stat('spd')).toBe(base('spd') + 2);
      expect(stat('dex')).toBe(base('dex'));

      reach(35);
      expect(component.equippedAbilities(view()).map((ability) => ability.name)).toEqual(["Warrior's Blood+"]);
      expect(stat('spd')).toBe(base('spd') + 2);
      expect(stat('dex')).toBe(base('dex') + 2);

      state.setEquipment(sectionId(), ['Wooden Gauntlets']);
      expect(stat('str')).toBe(base('str') + 2);
      expect(stat('spd')).toBe(base('spd') + 2);
      expect(stat('dex')).toBe(base('dex'));

      state.setEquipment(sectionId(), []);
      expect(stat('str')).toBe(base('str'));
      expect(stat('spd')).toBe(base('spd'));
      expect(stat('dex')).toBe(base('dex'));
    });

    it("does not activate Warrior's Blood without the ability equipped", () => {
      state.setUnit(unitId('Mu'));
      reach(35);
      state.setEquipment(sectionId(), ['Answerer Huang']);
      expect(stat('spd')).toBe(base('spd'));
      expect(stat('dex')).toBe(base('dex'));
    });

    it('ignores a saved weapon type without Inventory and retains the association after loading', () => {
      state.setUnit(unitId('Mu'));
      reach(35);
      state.setAbilities(sectionId(), ["Warrior's Blood"]);
      state.setEquipment(sectionId(), ['Answerer Huang']);
      const serializer = TestBed.inject(SeedSerializerService);
      const seed = serializer.toDto(state.snapshot());
      state.reset();
      state.restore(serializer.fromDto(seed), null);
      expect(stat('spd')).toBe(base('spd') + 2);
      expect(stat('dex')).toBe(base('dex') + 2);

      delete seed.sections[0].equipment;
      state.restore(serializer.fromDto(seed), null);
      expect(stat('spd')).toBe(base('spd'));
      expect(stat('dex')).toBe(base('dex'));
    });
  });

  it('adds Blaze and personal bonuses, but no more than +10 to a stat from everything but the class', () => {
    const def = STAT_KEYS.indexOf('def');
    state.setUnit(unitId('Orchel'));
    expect(baseStats()[def]).toBe(10 + def + 5 + 5);

    allow('The Trident');
    state.setAbilities(state.seedMap().sections[0].id, ['Divine Wall']);
    expect(baseStats()[def]).toBe(10 + def + 10);
    expect(component.statTotalTitle(component.endStatsOf(component.sectionViews()[0])[def])).toContain('limit');
  });

  it('allows at most five equipped abilities', () => {
    const sectionId = state.seedMap().sections[0].id;
    state.setAbilities(sectionId, ['Divine Might', 'Divine Wall', 'Divine Law', 'Piety', 'Bolster Health', 'Divine Will']);

    expect(state.seedMap().sections[0].abilities).toEqual(['Divine Might', 'Divine Wall', 'Divine Law', 'Piety', 'Bolster Health']);
  });

  describe('class-taught abilities', () => {
    const view = () => component.sectionViews()[0];
    const item = (name: string) => {
      component.openAbilityPicker(view());
      return component.pickerConfig()!.groups.flatMap((group) => group.items).find((candidate) => candidate.name === name)!;
    };
    const str = () => baseStats()[STAT_KEYS.indexOf('str')];

    it('enables abilities only when a qualifying class is available', () => {
      state.setUnit(unitId('Cai'));
      expect(component.hasAvailableAbilities(view())).toBeFalse();
      allow('Gladiator');
      expect(component.hasAvailableAbilities(view())).toBeTrue();
    });

    it('offers mastery abilities only when their class is available', () => {
      expect(item('Attack Basics')).toBeUndefined();
      expect(item('Hunting Basics')).toBeUndefined();

      allow('Gladiator');

      expect(item('Attack Basics').locked).toBeUndefined();
      expect(item('Hunting Basics')).toBeUndefined();
    });

    it('stops counting an equipped ability once its class leaves the pool', () => {
      allow('Gladiator');
      state.setAbilities(view().section.id, ['Attack Basics']);
      expect(str()).toBe(10 + STAT_KEYS.indexOf('str') + 1);

      component.openClassPicker();
      component.onPickerConfirmed([String(noble.id)]);

      expect(component.equippedAbilities(view())).toEqual([]);
      expect(str()).toBe(10 + STAT_KEYS.indexOf('str'));
    });

    it("unlocks an exam's class abilities from the class it passed into", () => {
      const seedId = state.seedMap().sections[0].id;
      const examId = state.addExam(seedId, state.seedMap().sections[0].rows[0].id, {
        classId: gladiator.id,
        chance: 100,
        passed: true,
      })!;
      const exam = () => component.sectionViews().find((candidate) => candidate.section.id === examId)!;

      component.openAbilityPicker(exam());
      const attack = component.pickerConfig()!.groups.flatMap((group) => group.items).find((candidate) => candidate.name === 'Attack Basics')!;

      expect(attack.locked).toBeUndefined();
      expect(item('Attack Basics')).toBeUndefined();
    });

    it('never locks character abilities by class, which no class teaches', () => {
      state.setUnit(unitId('Mu'));
      state.setStatsLevel(40);

      expect(item("Warrior's Blood+").locked).toBeUndefined();
    });
  });

  describe('reclass', () => {
    const seed = () => component.sectionViews()[0];
    const rows = () => state.seedMap().sections[0].rows;
    const seedId = () => state.seedMap().sections[0].id;
    const str = STAT_KEYS.indexOf('str');
    const hunter = () => classes.find((unitClass) => unitClass.name === 'Hunter')!;
    const reclassDraft = (classId: number) => ({ classId, chance: 100, passed: true, reclass: true });

    beforeEach(() => {
      state.setUnit(unitId('Hong Hua'));
      allow('Gladiator', 'Hunter');
      state.setClass(seedId(), gladiator.id);
      state.addLevel(seedId());
      state.toggleStat(seedId(), rows()[0].id, 'str');
    });

    it('uses the class grid to add an owned class and reclass from the following level', () => {
      state.removeAvailableClass(hunter().id);
      component.openSheetClass(hunter(), seed());
      expect(component.sheetClassDialog()?.owned).toBeFalse();
      component.confirmSheetClass({ mode: 'owned', level: 2 });

      expect(state.seedMap().availableClassIds).toContain(hunter().id);
      expect(component.rowClassId(seed(), 0)).toBe(gladiator.id);
      expect(component.rowClassId(seed(), 1)).toBe(hunter().id);
      expect(component.rowGrowth(seed(), 1)!.spd).toBe(seed().growth.spd - gladiator.spd + hunter().spd);
    });

    it('changes the starting class when an owned reclass is before the starting level', () => {
      state.setStatsLevel(5);
      state.removeAvailableClass(hunter().id);
      component.openSheetClass(hunter(), seed());
      component.confirmSheetClass({ mode: 'owned', level: 4 });

      expect(state.seedMap().sections[0].classId).toBe(hunter().id);
      expect(state.seedMap().availableClassIds).toContain(hunter().id);
      expect(component.rowClassId(seed(), 0)).toBe(hunter().id);
    });

    it('isolates a starting class change from a later first-row reclass', () => {
      state.setStatsLevel(5);
      state.setReclass(seedId(), rows()[0].id, noble.id);
      component.openSheetClass(hunter(), seed());
      component.confirmSheetClass({ mode: 'reclass', level: 4 });

      const fork = component.focusedTimeline()!;
      expect(seed().section.classId).toBe(gladiator.id);
      expect(rows()[0].reclassTo).toBe(noble.id);
      expect(fork.section.rows[0].reclassTo).toBeUndefined();
      expect(component.rowClassId(fork, 0)).toBe(hunter().id);
    });

    it('isolates a starting class change from an immediate branch', () => {
      state.setStatsLevel(5);
      const branchId = state.addBranch(seedId(), null, reclassDraft(noble.id))!;
      const branch = component.sectionViews().find((entry) => entry.section.id === branchId)!;
      component.openSheetClass(hunter(), branch);
      component.confirmSheetClass({ mode: 'reclass', level: 4 });

      const fork = component.sectionViews().find((entry) => entry.section.id === component.timelineFocusId())!;
      expect(seed().section.classId).toBe(gladiator.id);
      expect(fork.section.exam?.parentId).toBe(seedId());
      expect(fork.section.exam?.classId).toBe(hunter().id);
      expect(component.rowClassId(fork, 0)).toBe(hunter().id);
      expect(state.seedMap().sections.find((section) => section.id === branchId)!.exam?.classId).toBe(noble.id);
    });

    it('records a class-grid exam at the chosen level and changes the next level', () => {
      state.removeAvailableClass(hunter().id);
      component.openSheetClass(hunter(), seed());
      component.confirmSheetClass({ mode: 'exam', level: 2 });
      expect(component.examDialog()?.sheetClassAction?.level).toBe(2);
      component.onExamConfirmed({ classId: hunter().id, chance: 100, passed: true });

      expect(rows()[1].exam?.classId).toBe(hunter().id);
      expect(component.rowClassId(seed(), 0)).toBe(gladiator.id);
      expect(component.rowClassId(seed(), 1)).toBe(hunter().id);
      expect(component.availableClasses(seed()).map((entry) => entry.id)).toContain(hunter().id);
    });

    it('forks an earlier class change without copying later events on the selected branch', () => {
      state.addLevel(seedId());
      state.addLevel(seedId());
      const originalRows = rows().map((row) => ({ ...row, marks: { ...row.marks } }));
      const branchId = state.addBranch(seedId(), rows()[2].id, {
        classId: noble.id, chance: 100, passed: true, reclass: true,
      })!;
      expect(state.setBoosters(seedId(), [{ rowId: rows()[2].id, counts: { str: 2 } }])).toBeNull();
      expect(state.setBoosters(branchId, [{ rowId: null, counts: { str: 1 } }])).toBeNull();
      const originalBranch = state.seedMap().sections.find((section) => section.id === branchId)!;
      state.toggleStat(branchId, originalBranch.rows[0].id, 'dex');
      const branch = component.sectionViews().find((entry) => entry.section.id === branchId)!;

      component.openSheetClass(hunter(), branch);
      component.confirmSheetClass({ mode: 'reclass', level: 2 });
      const fork = component.sectionViews().find((entry) => entry.section.id === component.timelineFocusId())!;
      expect(rows()).toEqual(originalRows);
      expect(fork.section.exam?.parentId).toBe(seedId());
      expect(fork.section.exam?.classId).toBe(hunter().id);
      expect(component.rowClassId(fork, 0)).toBe(hunter().id);
      expect(fork.section.rows.at(-1)!.marks.dex).toBe(1);
      expect(fork.section.boosters!.length).toBe(1);
      expect(fork.section.boosters![0].rowId).toBe(fork.section.rows[1].id);
      expect(fork.section.boosters![0].counts.str).toBe(3);
      expect(state.seedMap().sections.find((section) => section.id === branchId)!.rows[0].marks.dex).toBe(1);

      const serializer = TestBed.inject(SeedSerializerService);
      state.restore(serializer.fromDto(serializer.toDto(state.snapshot())), null);
      const restored = state.seedMap().sections.find((section) => section.exam?.classId === hunter().id)!;
      expect(restored.exam?.parentId).toBe(state.seedMap().sections[0].id);
      expect(restored.rows.every((row) => !row.exam && row.reclassTo === undefined)).toBeTrue();
      expect(restored.boosters![0].counts.str).toBe(3);
    });

    it('forks before a later inline exam without changing the original timeline', () => {
      state.addLevel(seedId());
      state.addLevel(seedId());
      state.setInlineExam(seedId(), rows()[2].id, { classId: noble.id, chance: 60, passed: true });
      const originalRows = structuredClone(rows());

      component.openSheetClass(hunter(), seed());
      component.confirmSheetClass({ mode: 'reclass', level: 1 });

      const fork = component.focusedTimeline()!;
      expect(rows()).toEqual(originalRows);
      expect(fork.section.exam?.parentId).toBe(seedId());
      expect(fork.section.exam?.classId).toBe(hunter().id);
      expect(fork.section.rows.length).toBe(originalRows.length);
      expect(fork.section.rows.every((row) => !row.exam && row.reclassTo === undefined)).toBeTrue();
    });

    it('switches class from the + level on, inside the same section, without skipping a level', () => {
      const levels = rows().map((_, index) => component.levelOf(seed(), index));

      component.openExamAt(seed(), 1);
      component.onExamConfirmed(reclassDraft(noble.id));

      expect(state.seedMap().sections.length).toBe(1);
      expect(rows()[1].reclassTo).toBe(noble.id);
      expect(rows().map((_, index) => component.levelOf(seed(), index))).toEqual(levels);
      expect(component.rowClassId(seed(), 0)).toBe(gladiator.id);
      expect(component.rowClassId(seed(), 1)).toBe(noble.id);
    });

    it('uses the new class growth rates for the reclassed levels', () => {
      state.setReclass(seedId(), rows()[1].id, hunter().id);

      expect(component.rowGrowth(seed(), 0)).toEqual(seed().growth);
      expect(component.rowGrowth(seed(), 1)!.spd).toBe(seed().growth.spd - gladiator.spd + hunter().spd);
    });

    it('ends with the stats and class bonus of the class the section finishes in', () => {
      state.setReclass(seedId(), rows()[1].id, noble.id);
      const end = component.endStatsOf(seed());

      expect(end[str].value).toBe(10 + str + 1);
      expect(end[str].classBonus).toBe(0);
    });

    it('offers the other available classes, leaving out the one being left', () => {
      component.openExamAt(seed(), 1);
      const names = component.examDialog()!.reclassGroups.flatMap((group) => group.items.map((item) => item.name));

      expect(names).toEqual(jasmine.arrayWithExactContents([noble.name, 'Hunter']));
    });

    it('adds a new level that starts with the reclass from Exam / Reclass', () => {
      component.openAppendExam(seed());
      component.onExamConfirmed(reclassDraft(hunter().id));

      expect(rows().length).toBe(3);
      expect(rows()[2].reclassTo).toBe(hunter().id);
      expect(state.seedMap().sections.length).toBe(1);
    });

    it('lets a reclass be changed or removed in place', () => {
      state.setReclass(seedId(), rows()[1].id, noble.id);

      component.onReclassChange(seed(), rows()[1], hunter().id);
      expect(component.rowClassId(seed(), 1)).toBe(hunter().id);

      component.removeReclass(seed(), rows()[1]);
      expect(rows()[1].reclassTo).toBeUndefined();
      expect(component.rowClassId(seed(), 1)).toBe(gladiator.id);
    });

    it('keeps the reclassed class for a failed exam taken after it', () => {
      state.setReclass(seedId(), rows()[1].id, noble.id);
      const examId = state.addExam(seedId(), rows()[1].id, { classId: hunter().id, chance: 10, passed: false })!;

      expect(component.sectionViews().find((view) => view.section.id === examId)!.classId).toBe(noble.id);
    });

    it('drops a reclass whose class leaves the available classes', () => {
      state.setReclass(seedId(), rows()[1].id, hunter().id);
      state.removeAvailableClass(hunter().id);

      expect(rows()[1].reclassTo).toBeUndefined();
    });

    it('keeps reclasses through save and load, and reads older saves without them', () => {
      state.setReclass(seedId(), rows()[1].id, noble.id);
      const serializer = TestBed.inject(SeedSerializerService);
      const saved = JSON.parse(
        JSON.stringify({ version: 2, id: 'x', name: 'x', savedAt: '', seed: serializer.toDto(state.snapshot()) }),
      );

      state.reset();
      state.restore(serializer.fromDto(migrateSave(saved).seed), null);
      expect(rows().map((row) => row.reclassTo)).toEqual([undefined, noble.id]);

      delete saved.seed.sections[0].reclasses;
      expect(migrateSave(saved).seed.sections[0].reclasses).toEqual([]);
    });
  });

  describe('inline exams', () => {
    const seed = () => component.sectionViews()[0];
    const rows = () => state.seedMap().sections[0].rows;
    const seedId = () => state.seedMap().sections[0].id;
    const str = STAT_KEYS.indexOf('str');
    const eternal = classes.find((unitClass) => unitClass.name === 'The Eternal')!;
    const hunter = () => classes.find((unitClass) => unitClass.name === 'Hunter')!;
    const examDraft = (classId: number, passed = true, chance = 40) => ({ classId, chance, passed, reclass: false });

    it('adds a level that starts with the exam from Exam / Reclass, in the same section', () => {
      state.setUnit(unitId('Hong Hua'));
      component.openAppendExam(seed());
      component.onExamConfirmed(examDraft(hunter().id));

      expect(state.seedMap().sections.length).toBe(1);
      expect(rows().length).toBe(2);
      expect(rows()[1].exam).toEqual({ classId: hunter().id, chance: 40, passed: true });
      expect(component.rowClassId(seed(), 0)).toBe(noble.id);
      expect(component.rowClassId(seed(), 1)).toBe(hunter().id);
      expect(component.levelOf(seed(), 1)).toBe(component.levelOf(seed(), 0) + 1);
    });

    it('still branches into its own section from the + button', () => {
      state.setUnit(unitId('Hong Hua'));
      state.addLevel(seedId());
      component.openExamAt(seed(), 1);
      component.onExamConfirmed(examDraft(hunter().id));

      expect(state.seedMap().sections.length).toBe(2);
      expect(rows().some((row) => row.exam)).toBeFalse();
    });

    it('uses a roll of its own, so the level after it moves to the next roll', () => {
      state.addExamLevel(seedId(), { classId: hunter().id, chance: 40, passed: true });
      const rng = component.rngSections()[0].rows;

      expect(component.slotOf(seed(), 1)).toBe(component.slotOf(seed(), 0) + 2);
      expect(rng.map((row) => row.label)).toEqual(['Lv 2', 'Exam', 'Lv 3']);
      expect(rng[1].passChance).toBe(40);
    });

    it("raises stats below the exam class's base stats, from that level on", () => {
      state.addExamLevel(seedId(), { classId: eternal.id, chance: 40, passed: true });
      const boost = eternal.classFloorStats.str - (10 + str);
      const end = component.endStatsOf(seed());

      expect(component.inlineBoostOf(seed(), 1).str).toBe(boost);
      expect(end[str].floorBoost).toBe(boost);
      expect(end[str].value).toBe(eternal.classFloorStats.str + eternal.bonusStats.str - noble.bonusStats.str);
    });

    it('applies passed exam floors without switching class, and retains them after a later failed exam', () => {
      state.addExamLevel(seedId(), { classId: eternal.id, chance: 100, passed: true, keepClass: true });
      const boost = eternal.classFloorStats.str - (10 + str);
      expect(component.rowClassId(seed(), 1)).toBe(noble.id);
      expect(component.inlineBoostOf(seed(), 1).str).toBe(boost);
      expect(component.endStatsOf(seed())[str].value).toBe(eternal.classFloorStats.str);
      state.addExamLevel(seedId(), { classId: hunter().id, chance: 0, passed: false });
      expect(component.inlineBoostOf(seed(), 2).str).toBe(0);
      expect(component.endStatsOf(seed())[str].floorBoost).toBe(boost);
      expect(component.endStatsOf(seed())[str].value).toBe(eternal.classFloorStats.str);
    });

    it('applies branch exam floors while preserving the current class, but not for a reclass', () => {
      state.addLevel(seedId());
      const branchId = state.addBranch(seedId(), rows()[0].id, {
        classId: eternal.id, chance: 100, passed: true, keepClass: true,
      })!;
      const branch = component.sectionViews().find((view) => view.section.id === branchId)!;
      expect(component.examBoostOf(branch).str).toBe(eternal.classFloorStats.str - (10 + str));
      expect(branch.classId).toBe(noble.id);
      expect(component.startStatsOf(branch)[str].value).toBe(eternal.classFloorStats.str);
      const reclassId = state.addBranch(seedId(), rows()[0].id, {
        classId: eternal.id, chance: 100, passed: true, reclass: true,
      })!;
      const reclass = component.sectionViews().find((view) => view.section.id === reclassId)!;
      expect(component.examBoostOf(reclass)).toEqual(toGrowth(null));
    });

    for (const [unitName, className] of [
      ['Cai', 'Ornius Rider'], ['Dietrich', 'Gladiator'], ['Leda', 'Hunter'],
      ['Theodora', 'Soldier'], ['Leda', 'Dancer'],
    ]) {
      it(`excludes ${unitName}'s ${className} floors for inline and branch exams without blocking other exams`, () => {
        state.setUnit(unitId(unitName));
        STAT_KEYS.forEach((stat) => state.setStartStat(stat, 0));
        const excluded = classes.find((unitClass) => unitClass.name === className)!;
        state.addExamLevel(seedId(), { classId: excluded.id, chance: 100, passed: true, keepClass: true });
        expect(component.inlineBoostOf(seed(), 1)).toEqual(toGrowth(null));
        expect(component.rowClassId(seed(), 1)).toBe(noble.id);
        const branchId = state.addBranch(seedId(), rows()[0].id, {
          classId: excluded.id, chance: 100, passed: true,
        })!;
        const branch = component.sectionViews().find((view) => view.section.id === branchId)!;
        expect(component.examBoostOf(branch)).toEqual(toGrowth(null));
        expect(branch.classId).toBe(excluded.id);
        state.addExamLevel(seedId(), { classId: eternal.id, chance: 100, passed: true, keepClass: true });
        expect(component.inlineBoostOf(seed(), 2).str).toBe(eternal.classFloorStats.str);
      });
    }

    it('keeps the class and adds no boost when failed, but still counts as a Str roll', () => {
      state.addExamLevel(seedId(), { classId: eternal.id, chance: 40, passed: false });

      expect(component.rowClassId(seed(), 1)).toBe(noble.id);
      expect(component.inlineBoostOf(seed(), 1).str).toBe(0);
      expect(component.rollsAt(component.slotOf(seed(), 1) - 1)[str]).not.toEqual(component.rollsAt(999)[str]);
    });

    it('adds a passed exam class to the classes available for reclasses and abilities', () => {
      state.addExamLevel(seedId(), { classId: hunter().id, chance: 40, passed: true });

      expect(component.availableClassNames(seed())).toContain('Hunter');
    });

    it('can be changed and removed in the grid, keeping the level', () => {
      state.addExamLevel(seedId(), { classId: hunter().id, chance: 40, passed: true });

      component.onInlineExamPassed(seed(), rows()[1], false);
      expect(component.rowClassId(seed(), 1)).toBe(noble.id);

      component.removeInlineExam(seed(), rows()[1]);
      expect(rows().length).toBe(2);
      expect(rows()[1].exam).toBeUndefined();
    });

    it('keeps inline exams through save and load', () => {
      state.addExamLevel(seedId(), { classId: hunter().id, chance: 40, passed: true });
      const serializer = TestBed.inject(SeedSerializerService);
      const saved = JSON.parse(
        JSON.stringify({ version: 2, id: 'x', name: 'x', savedAt: '', seed: serializer.toDto(state.snapshot()) }),
      );

      state.reset();
      state.restore(serializer.fromDto(migrateSave(saved).seed), null);

      expect(rows()[1].exam).toEqual({ classId: hunter().id, chance: 40, passed: true });
    });

    it('folds an old exam section that carried on from the last level into the seed', () => {
      state.addLevel(seedId());
      const lastRowId = rows()[1].id;
      state.addExam(seedId(), lastRowId, { classId: hunter().id, chance: 40, passed: true });
      state.addExam(seedId(), rows()[0].id, { classId: eternal.id, chance: 30, passed: false });

      state.restore(state.snapshot(), null);

      const sections = state.seedMap().sections;
      expect(sections.length).toBe(2);
      expect(sections[0].rows.length).toBe(3);
      expect(sections[0].rows[2].exam).toEqual({ classId: hunter().id, chance: 40, passed: true });
      expect(sections[1].exam!.afterRowId).toBe(sections[0].rows[0].id);
    });
  });
});
