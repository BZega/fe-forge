import { Component, ChangeDetectionStrategy } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { SearchableSelectComponent, SelectItem } from './searchable-select.component';

@Component({
  imports: [SearchableSelectComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<app-searchable-select label="Unit" [keyboard]="false" [items]="items" />`,
})
class HostComponent {
  readonly items: SelectItem[] = [
    { id: 1, name: 'Alexandra' },
    { id: 2, name: 'Alecto' },
    { id: 3, name: 'Aleph' },
    { id: 4, name: 'Bertrand' },
  ];
}

describe('SearchableSelectComponent without the keyboard', () => {
  let fixture: ComponentFixture<HostComponent>;
  let input: HTMLInputElement;

  const options = () =>
    Array.from(fixture.nativeElement.querySelectorAll('.option:not(.option--clear)') as NodeListOf<HTMLElement>)
      .map((option) => option.textContent!.trim());
  const empty = () => (fixture.nativeElement.querySelector('.panel-empty') as HTMLElement | null)?.textContent!.trim();
  const tapInput = () => {
    input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    input.click();
    fixture.detectChanges();
  };
  const type = (text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    input = fixture.nativeElement.querySelector('input');
  });

  it('opens the full list on the first tap without the keyboard', () => {
    tapInput();

    expect(input.getAttribute('inputmode')).toBe('none');
    expect(options()).toEqual(['Alexandra', 'Alecto', 'Aleph', 'Bertrand']);
  });

  it('keeps the capped list height while following a field inside a modal', () => {
    const host = fixture.nativeElement as HTMLElement;
    host.setAttribute('role', 'dialog');
    tapInput();
    const select = host.querySelector<HTMLElement>('app-searchable-select')!;
    const component = fixture.debugElement.query(By.directive(SearchableSelectComponent)).componentInstance as SearchableSelectComponent;
    select.style.setProperty('--dropdown-room', '208px');

    component['followField']();

    expect(select.style.getPropertyValue('--dropdown-room')).toBe('208px');
  });

  it('switches to typing when the text box is tapped again, waiting for 2 letters and showing at most 2 results', () => {
    tapInput();
    tapInput();

    expect(input.hasAttribute('inputmode')).toBeFalse();
    expect(options()).toEqual([]);
    expect(empty()).toBe('Type at least 2 letters');

    type('a');
    expect(options()).toEqual([]);

    type('al');
    expect(options()).toEqual(['Alexandra', 'Alecto']);
  });

  it('goes back to tap-only after a pick', () => {
    tapInput();
    tapInput();
    type('ber');

    (fixture.nativeElement.querySelector('.option') as HTMLElement).click();
    fixture.detectChanges();

    expect(input.getAttribute('inputmode')).toBe('none');
  });

  it('reports keyboard-open state until selection or dismissal, not input blur', () => {
    const states: boolean[] = [];
    fixture.nativeElement.addEventListener('dropdownkeyboardchange', (event: CustomEvent<boolean>) => states.push(event.detail));
    tapInput();
    expect(states.at(-1)).toBeFalse();
    tapInput();
    expect(states.at(-1)).toBeTrue();
    type('al');
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    fixture.detectChanges();
    expect(states.at(-1)).toBeTrue();
    (fixture.nativeElement.querySelector('.option') as HTMLElement).click();
    fixture.detectChanges();
    expect(states.at(-1)).toBeFalse();
    tapInput();
    tapInput();
    expect(states.at(-1)).toBeTrue();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(states.at(-1)).toBeFalse();
  });

  it('keeps input focus through an option press and selects once on click', () => {
    tapInput();
    tapInput();
    type('al');
    const component = fixture.debugElement.query(By.directive(SearchableSelectComponent)).componentInstance as SearchableSelectComponent;
    const selected: (number | null)[] = [];
    component.valueChange.subscribe((id) => selected.push(id));
    const option = fixture.nativeElement.querySelector('.option') as HTMLButtonElement;
    const press = new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true, button: 0,
    });

    expect(document.activeElement).toBe(input);
    option.dispatchEvent(press);
    expect(press.defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(input);
    expect(selected).toEqual([]);

    option.click();
    fixture.detectChanges();
    expect(selected).toEqual([1]);
    expect(component.open()).toBeFalse();
  });

  it('does not select when an option gesture is cancelled for scrolling', () => {
    tapInput();
    const component = fixture.debugElement.query(By.directive(SearchableSelectComponent)).componentInstance as SearchableSelectComponent;
    const selected: (number | null)[] = [];
    component.valueChange.subscribe((id) => selected.push(id));
    const option = fixture.nativeElement.querySelector('.option:not(.option--clear)') as HTMLButtonElement;
    option.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true, button: 0,
    }));
    option.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' }));
    fixture.detectChanges();
    expect(selected).toEqual([]);
    expect(component.open()).toBeTrue();
  });
});
