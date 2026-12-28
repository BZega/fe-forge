import { NgTemplateOutlet } from '@angular/common';
import { afterRenderEffect, ChangeDetectionStrategy, Component, ElementRef, HostListener, inject, input, output, signal } from '@angular/core';
import { skillIconUrl, useFallbackIcon } from '../icon-links';
import { SKILL_RANKS, SkillKey, SkillPreference, SkillRank } from '../models/growth.models';

const MENU_MARGIN = 4;

/** The visible area an element can paint into: the viewport narrowed by every clipping or scrolling ancestor. */
function visibleBounds(element: HTMLElement): { left: number; top: number; right: number; bottom: number } {
  const bounds = { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: window.innerHeight };
  for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node);
    const clipsX = style.clipPath !== 'none' || style.overflowX !== 'visible';
    const clipsY = style.clipPath !== 'none' || style.overflowY !== 'visible';
    if (!clipsX && !clipsY) continue;
    const rect = node.getBoundingClientRect();
    if (clipsX) {
      bounds.left = Math.max(bounds.left, rect.left + node.clientLeft);
      bounds.right = Math.min(bounds.right, rect.left + node.clientLeft + node.clientWidth);
    }
    if (clipsY) {
      bounds.top = Math.max(bounds.top, rect.top + node.clientTop);
      bounds.bottom = Math.min(bounds.bottom, rect.top + node.clientTop + node.clientHeight);
    }
  }
  return bounds;
}

export interface SkillGridItem {
  key: SkillKey;
  label: string;
  value: string;
  usable: boolean;
  preference?: SkillPreference;
  description?: string;
}

@Component({
  selector: 'app-skill-grid',
  imports: [NgTemplateOutlet],
  template: `
    <ul class="skill-grid" [class.skill-grid--editable]="editable()" [class.skill-grid--game]="!interactive()">
      @for (skill of items(); track skill.key) {
        @if (editable()) {
          <li class="skill-rank" [class.skill-rank--usable]="skill.usable" [class.skill-rank--open]="openSkill() === skill.key"
            [attr.title]="openSkill() === skill.key ? null : skill.label + (skill.usable ? '' : ' (not usable)')">
            <img class="skill-rank-icon" [src]="icon(skill)" [attr.data-skill]="skill.key" alt="" referrerpolicy="no-referrer"
              (error)="useFallbackIcon($event, fallback(skill))" />
            <span class="skill-rank-label">{{ skill.label }}</span>
            <span class="skill-rank-anchor">
              <button type="button" class="skill-rank-value skill-rank-trigger" aria-haspopup="menu"
                [attr.aria-label]="skill.label + ' rank ' + skill.value" [attr.aria-expanded]="openSkill() === skill.key"
                (click)="toggleMenu(skill.key)"><ng-container [ngTemplateOutlet]="rankValue" [ngTemplateOutletContext]="{ $implicit: skill.value }" /></button>
              @if (openSkill() === skill.key) {
                <div class="skill-rank-menu" role="menu" [attr.aria-label]="skill.label + ' rank'">
                  @for (rank of ranks; track rank) {
                    <button type="button" role="menuitemradio" class="skill-rank-value skill-rank-option" [attr.aria-label]="rank"
                      [class.skill-rank-option--current]="rank === skill.value" [attr.aria-checked]="rank === skill.value"
                      (click)="changeRank(skill.key, rank)"><ng-container [ngTemplateOutlet]="rankValue" [ngTemplateOutletContext]="{ $implicit: rank }" /></button>
                  }
                </div>
              }
            </span>
          </li>
        } @else if (interactive()) {
          <li>
            <button type="button" class="skill-rank skill skill-rank--usable" [attr.aria-label]="skill.description ?? skill.label"
              [title]="skill.label" (click)="selected.emit(skill.key)">
              <ng-container [ngTemplateOutlet]="content" [ngTemplateOutletContext]="{ $implicit: skill }" />
              @if (active() === skill.key) {
                <span class="skill-tip" aria-hidden="true">{{ skill.label }}</span>
              }
            </button>
          </li>
        } @else {
          <li class="skill-rank" [class.skill-rank--usable]="skill.usable" [title]="skill.label + (skill.usable ? '' : ' (not usable)')">
            <ng-container [ngTemplateOutlet]="content" [ngTemplateOutletContext]="{ $implicit: skill }" />
          </li>
        }
      }
    </ul>
    <ng-template #content let-skill>
      <img class="skill-rank-icon" [src]="icon(skill)" [attr.data-skill]="skill.key" alt="" referrerpolicy="no-referrer"
        (error)="useFallbackIcon($event, fallback(skill))" />
      <span class="skill-rank-label">{{ skill.label }}</span>
      <span class="skill-rank-value"><ng-container [ngTemplateOutlet]="rankValue" [ngTemplateOutletContext]="{ $implicit: skill.value }" /></span>
    </ng-template>
    <ng-template #rankValue let-value>{{ rankLetter(value) }}@if (hasPlus(value)) {<span class="skill-rank-plus">+</span>}</ng-template>
  `,
  styleUrl: './skill-grid.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SkillGridComponent {
  readonly items = input.required<readonly SkillGridItem[]>();
  readonly interactive = input(false);
  readonly editable = input(false);
  readonly ranks = SKILL_RANKS;
  readonly rankChanged = output<{ skill: SkillKey; rank: SkillRank }>();
  readonly active = input<SkillKey | null>(null);
  readonly selected = output<SkillKey>();
  readonly useFallbackIcon = useFallbackIcon;
  readonly openSkill = signal<SkillKey | null>(null);
  readonly rankLetter = (rank: string) => rank.replace(/\+$/, '');
  readonly hasPlus = (rank: string) => rank.endsWith('+');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // The menu is centered on its rank, so near an edge it is pushed back inside, and flipped above when there is no room below.
    afterRenderEffect(() => {
      if (!this.openSkill()) return;
      const menu = this.host.nativeElement.querySelector<HTMLElement>('.skill-rank-menu');
      if (!menu) return;
      menu.classList.remove('skill-rank-menu--above');
      const bounds = visibleBounds(menu);
      const rect = menu.getBoundingClientRect();
      const anchor = menu.parentElement!.getBoundingClientRect();
      const left = Math.max(bounds.left + MENU_MARGIN,
        Math.min(anchor.left + (anchor.width - rect.width) / 2, bounds.right - MENU_MARGIN - rect.width));
      menu.style.setProperty('--menu-left', `${left - anchor.left}px`);
      const gap = rect.top - anchor.bottom;
      if (rect.bottom > bounds.bottom - MENU_MARGIN && anchor.top - gap - rect.height >= bounds.top + MENU_MARGIN) {
        menu.classList.add('skill-rank-menu--above');
      }
    });
  }

  toggleMenu(skill: SkillKey): void {
    this.openSkill.update((current) => current === skill ? null : skill);
  }

  changeRank(skill: SkillKey, rank: SkillRank): void {
    this.openSkill.set(null);
    this.rankChanged.emit({ skill, rank });
  }

  @HostListener('document:click', ['$event'])
  closeOnOutsideClick(event: MouseEvent): void {
    if (this.openSkill() && !(event.target instanceof Node && this.host.nativeElement.contains(event.target))) {
      this.openSkill.set(null);
    }
  }

  @HostListener('document:keydown.escape')
  closeOnEscape(): void {
    this.openSkill.set(null);
  }

  fallback(skill: SkillGridItem): string {
    const color = skill.preference === 'good' ? 'gold' : skill.preference === 'bad' ? 'silver' : 'black';
    return `icons/skills/${color}/${skill.key}.svg`;
  }

  icon(skill: SkillGridItem): string {
    return skillIconUrl(skill.key, skill.preference) ?? this.fallback(skill);
  }
}