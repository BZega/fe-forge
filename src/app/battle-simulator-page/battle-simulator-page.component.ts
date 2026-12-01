import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { BattleRosterService } from '../services/battle-roster.service';

@Component({
  selector: 'app-battle-simulator-page',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './battle-simulator-page.component.html',
  styleUrl: './battle-simulator-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BattleSimulatorPageComponent {
  readonly roster = inject(BattleRosterService);
}
