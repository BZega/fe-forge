import { ChangeDetectionStrategy, Component } from '@angular/core';
import { SUPPORT_URL } from '../support.config';

@Component({
  selector: 'app-site-footer',
  template: `
    <footer>
      <span>FE Forge is a fan-made project and is not affiliated with Nintendo or Intelligent&ngsp;<span class="footer-end">Systems.&ngsp;<a [href]="supportUrl" target="_blank" rel="noopener noreferrer">Support the Developer</a></span></span>
    </footer>
  `,
  styles: `
    :host {
      display: block;
      flex: none;
      margin-top: auto;
    }

    footer {
      padding: 0.625rem 1rem;
      border-top: 1px solid var(--panel-border);
      color: rgb(236 228 204 / 65%);
      font-size: 0.78rem;
      text-align: center;
    }

    .footer-end {
      white-space: nowrap;
    }

    a {
      color: var(--accent);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SiteFooterComponent {
  readonly supportUrl = SUPPORT_URL;
}
