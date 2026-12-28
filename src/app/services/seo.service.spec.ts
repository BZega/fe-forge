import { Component, DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Meta, Title } from '@angular/platform-browser';
import { provideRouter, TitleStrategy } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { RESOURCE_LINKS, TOOL_LINKS } from '../nav-links';
import { SeoService, SeoTitleStrategy } from './seo.service';

@Component({ template: '' })
class SeoTestPage {}

describe('SEO metadata', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', title: 'Fire Emblem Forge', component: SeoTestPage },
          ...[...TOOL_LINKS, ...RESOURCE_LINKS].map((link) => ({
            path: link.path.slice(1), title: link.label, component: SeoTestPage,
          })),
          { path: 'growth-mapper/experimental', title: 'Growth Planner', component: SeoTestPage },
          { path: 'characters/:id', title: 'Character', component: SeoTestPage },
        ]),
        { provide: TitleStrategy, useClass: SeoTitleStrategy },
      ],
    });
  });

  it('gives every public page its own canonical URL, title and description', async () => {
    const harness = await RouterTestingHarness.create();
    const document = TestBed.inject(DOCUMENT);
    const meta = TestBed.inject(Meta);
    for (const link of [...TOOL_LINKS, ...RESOURCE_LINKS]) {
      await harness.navigateByUrl(link.path);
      expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')!.href)
        .withContext(link.path).toBe(`https://feforge.app${link.path}`);
      expect(TestBed.inject(Title).getTitle()).toBe(`${link.label} · Fire Emblem Forge`);
      expect(meta.getTag('name="description"')!.content).toBe(link.description);
      expect(meta.getTag('property="og:url"')!.content).toBe(`https://feforge.app${link.path}`);
      expect(meta.getTag('name="twitter:description"')!.content).toBe(link.description);
    }
    await harness.navigateByUrl('/');
    expect(TestBed.inject(Title).getTitle()).toBe('Fire Emblem Forge');
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')!.href).toBe('https://feforge.app/');
  });

  it('canonicalizes planner aliases and excludes query parameters and fragments', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/growth-mapper/experimental?seed=123#timeline');
    const document = TestBed.inject(DOCUMENT);
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')!.href)
      .toBe('https://feforge.app/growth-mapper');
    expect(TestBed.inject(Meta).getTag('name="description"')!.content).toBe(TOOL_LINKS[0].description);
  });

  it('preserves resolved detail metadata, then replaces it when leaving the detail page', async () => {
    const harness = await RouterTestingHarness.create();
    const seo = TestBed.inject(SeoService);
    seo.set('Mu', '/characters/mu', 'Mu recruitment and abilities.');
    await harness.navigateByUrl('/characters/mu');
    expect(TestBed.inject(Title).getTitle()).toBe('Mu · Fire Emblem Forge');
    await harness.navigateByUrl('/weapons');
    expect(TestBed.inject(Meta).getTag('name="description"')!.content)
      .toBe(RESOURCE_LINKS.find((link) => link.path === '/weapons')!.description);
  });
});
