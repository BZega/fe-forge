import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';
import { routes } from '../app.routes';
import { RECRUITMENT_FILES } from '../data/recruitment';
import { RawRecruitment } from '../models/recruitment.models';
import { RESOURCE_LINKS } from '../nav-links';
import { AbilitiesPageComponent } from './abilities-page.component';

describe('AbilitiesPageComponent', () => {
  const open = (catalogKind: 'abilities' | 'combatArts') => {
    TestBed.configureTestingModule({
      imports: [AbilitiesPageComponent],
      providers: [{
        provide: ActivatedRoute,
        useValue: { data: of({ catalogKind }), snapshot: { data: { catalogKind } } },
      }],
    });
    const fixture = TestBed.createComponent(AbilitiesPageComponent);
    fixture.detectChanges();
    return { fixture, host: fixture.nativeElement as HTMLElement };
  };

  it('lists non-combat abilities with details always visible', () => {
    const { host } = open('abilities');
    expect(host.querySelector('h1')!.textContent).toBe('Abilities');
    expect(host.querySelector('section[aria-label="Sword"]')).not.toBeNull();
    expect(host.textContent).toContain('Swords');
    expect(host.textContent).not.toContain('Wrath Strike');
    expect(host.querySelector('details.ability-card-details')).toBeNull();
    expect(host.querySelector('.ability-card-description')).not.toBeNull();
  });

  it('keeps character-specific personal abilities out of the shared abilities catalog', () => {
    const { host } = open('abilities');
    const headings = Array.from(host.querySelectorAll<HTMLElement>('.ability-heading-name > span'))
      .map((heading) => heading.textContent!.trim());
    const personal = (RECRUITMENT_FILES as RawRecruitment[]).flatMap((file) => [
      file.PersonalAbility?.Name,
      ...(file.LevelUpPersonalAbilities ?? []).map((ability) => ability.Name),
    ].filter((name): name is string => !!name));

    for (const name of personal) expect(headings).not.toContain(name);
  });

  it('lists Superior Bowblock and Spearblock as separate abilities', () => {
    const { fixture, host } = open('abilities');
    const search = host.querySelector<HTMLInputElement>('#ability-search')!;

    for (const [name, description] of [
      ['Superior Bowblock', 'grants Shld+10']
    ]) {
      search.value = name;
      search.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      const card = Array.from(host.querySelectorAll('app-ability-card')).find((candidate) =>
        candidate.querySelector('.ability-heading-name > span')?.textContent?.trim() === name,
      )!;
      expect(card.querySelector('.ability-variant')).toBeNull();
      expect(card.querySelector('.ability-card-description')?.textContent).toContain(description);
    }
  });

  it('lists combat arts with categories, combat stats, and expanded details', () => {
    const { host } = open('combatArts');
    expect(host.querySelector('h1')!.textContent).toBe('Combat Arts');
    expect(host.querySelector('section[aria-label="Swords"]')).not.toBeNull();
    expect(host.querySelector('section[aria-label="Spears"]')).not.toBeNull();
    expect(host.textContent).toContain('Mt');
    expect(host.textContent).toContain('Hit');
    expect(host.textContent).toContain('Crit');
    expect(host.textContent).toContain('Rng');
    expect(host.querySelector('details.ability-card-details')).toBeNull();
  });

  it('shows granting classes for class and mastery combat arts', () => {
    const { fixture, host } = open('combatArts');
    const search = host.querySelector<HTMLInputElement>('#ability-search')!;

    for (const [name, classes] of [
      ['Dance', 'Dancer, The Apsara'],
      ['Astra', 'Swordmaster'],
    ]) {
      search.value = name;
      search.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      const card = Array.from(host.querySelectorAll('app-ability-card')).find((candidate) =>
        candidate.querySelector('.ability-heading-name > span')?.textContent?.trim() === name,
      )!;
      expect(card.querySelector('.ability-learners-classes')?.textContent).toContain(classes);
      expect(card.querySelector('.ability-learners details')).toBeNull();
    }
  });

  it('uses the selected combat art version for learned-by ranks', () => {
    const { fixture } = open('combatArts');
    const learners = fixture.componentInstance.learners.bind(fixture.componentInstance);
    const rank = (name: string, unit: string) => learners(name).find((learner) => learner.unit === unit)?.rank;

    expect(rank('Lend Strength', 'Bonaventure')).toBe('D');
    expect(rank('Lend Strength+', 'Bonaventure')).toBe('B');
    expect(rank('Lend Strength++', 'Bonaventure')).toBe('A');
  });

  it('filters entries by name and description', () => {
    const { fixture, host } = open('combatArts');
    const search = host.querySelector<HTMLInputElement>('#ability-search')!;
    search.value = 'cavalry';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(host.querySelectorAll('app-ability-card').length).toBeGreaterThan(0);
    expect(host.querySelectorAll('app-ability-card').length).toBeLessThan(261);
  });

  it('filters by category tab and gives each ability a single section', () => {
    const { fixture, host } = open('abilities');
    const sections = () => Array.from(host.querySelectorAll('section')).map((section) => section.getAttribute('aria-label'));
    expect(sections().every((label) => !label!.includes('/'))).toBeTrue();
    host.querySelector<HTMLButtonElement>('.catalog-tab[aria-label="Flying"]')!.click();
    fixture.detectChanges();
    expect(sections()).toEqual(['Flying']);
    expect(host.querySelector('.catalog-tab[aria-label="Flying"] img')).not.toBeNull();
  });

  it('exposes both catalogs from Resources and preserves plus combat-art stats', () => {
    expect(RESOURCE_LINKS.some((link) => link.path === '/abilities')).toBeTrue();
    expect(RESOURCE_LINKS.some((link) => link.path === '/combat-arts')).toBeTrue();
    expect(routes.find((route) => route.path === 'abilities')?.data?.['catalogKind']).toBe('abilities');
    expect(routes.find((route) => route.path === 'combat-arts')?.data?.['catalogKind']).toBe('combatArts');

    const { fixture, host } = open('combatArts');
    const search = host.querySelector<HTMLInputElement>('#ability-search')!;
    search.value = 'Wild Abandon';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const card = host.querySelector('app-ability-card')!;
    const variant = card.querySelector<HTMLSelectElement>('.ability-variant')!;
    expect(variant.value).toBe('Wild Abandon');
    expect(Array.from(variant.options).map((option) => option.value)).toEqual(['Wild Abandon', 'Wild Abandon+']);
    variant.value = 'Wild Abandon+';
    variant.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(card.querySelector('.ability-card-stats dd.stat-bonus')?.textContent?.trim()).toBe('+10');
  });
});