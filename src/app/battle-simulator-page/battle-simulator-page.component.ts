import { ChangeDetectionStrategy, Component } from '@angular/core';
import { BattleRosterComponent } from '../battle-roster/battle-roster.component';

@Component({
  selector: 'app-battle-simulator-page',
  imports: [BattleRosterComponent],
  templateUrl: './battle-simulator-page.component.html',
  styleUrl: './battle-simulator-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BattleSimulatorPageComponent {}
