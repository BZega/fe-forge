
import { inject, Injectable, DOCUMENT } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy, UrlSerializer } from '@angular/router';
import { RESOURCE_LINKS, TOOL_LINKS } from '../nav-links';

const SITE_URL = 'https://feforge.app';
const DEFAULT_DESCRIPTION = 'Fire Emblem tools for growth rates, class planning, recruitment, and projected stats.';

@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly document = inject(DOCUMENT);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);

  set(title: string, path: string, description = DEFAULT_DESCRIPTION): void {
    const pageTitle = title === 'Fire Emblem Forge' ? title : `${title} · Fire Emblem Forge`;
    const canonicalUrl = new URL(path, SITE_URL);
    canonicalUrl.search = '';
    canonicalUrl.hash = '';
    const url = canonicalUrl.toString();
    this.title.setTitle(pageTitle);
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:title', content: pageTitle });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ property: 'og:url', content: url });
    this.meta.updateTag({ property: 'og:type', content: 'website' });
    this.meta.updateTag({ name: 'twitter:card', content: 'summary' });
    this.meta.updateTag({ name: 'twitter:title', content: pageTitle });
    this.meta.updateTag({ name: 'twitter:description', content: description });

    let canonical = this.document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = this.document.createElement('link');
      canonical.rel = 'canonical';
      this.document.head.appendChild(canonical);
    }
    canonical.href = url;
  }
}

@Injectable()
export class SeoTitleStrategy extends TitleStrategy {
  private readonly seo = inject(SeoService);
  private readonly urls = inject(UrlSerializer);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    let route = snapshot.root;
    while (route.firstChild) route = route.firstChild;
    // Detail components supply the resolved character/class metadata.
    if (route.routeConfig?.path === 'characters/:id' || route.routeConfig?.path === 'classes/:id') return;

    const tree = this.urls.parse(snapshot.url);
    tree.queryParams = {};
    tree.fragment = null;
    let path = this.urls.serialize(tree);
    if (path === '/growth-mapper/experimental') path = '/growth-mapper';
    if (path === '/battle-simulator/arena') path = '/battle-simulator';
    const description = [...TOOL_LINKS, ...RESOURCE_LINKS].find((link) => link.path === path)?.description;
    this.seo.set(this.buildTitle(snapshot) ?? 'Fire Emblem Forge', path, description);
  }
}
