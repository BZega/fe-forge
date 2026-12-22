import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { AbilityCardComponent } from '../ability-card/ability-card.component';
import { ItemCardComponent } from '../item-card/item-card.component';
import { SkillGridComponent } from '../skill-grid/skill-grid.component';
import { StatTooltipComponent } from '../stat-tooltip/stat-tooltip.component';
import type { SectionView, SeedMapperPageComponent } from '../seed-mapper-page/seed-mapper-page.component';

/** The expanded character sheet. Desktop only: mobile always shows the collapsed character info. */
@Component({
  selector: 'app-character-detail',
  imports: [AbilityCardComponent, ItemCardComponent, NgTemplateOutlet, SkillGridComponent, StatTooltipComponent],
  templateUrl: './character-detail.component.html',
  styleUrls: ['../styles/character-sheet.scss', '../styles/game-sheet.scss', '../styles/stat-popover.scss', './character-detail.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CharacterDetailComponent {
  readonly mapper = input.required<SeedMapperPageComponent>();
  readonly focus = input.required<SectionView>();
}
