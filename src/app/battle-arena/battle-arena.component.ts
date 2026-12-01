import { ChangeDetectionStrategy, Component } from '@angular/core';

interface ArenaTile {
  id: string;
  row: number;
  col: number;
  dark: boolean;
  zone: 'ally' | 'enemy' | 'neutral';
  coord: string;
}

const FILES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;

@Component({
  selector: 'app-battle-arena',
  templateUrl: './battle-arena.component.html',
  styleUrl: './battle-arena.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BattleArenaComponent {
  readonly files = FILES;
  readonly ranks = [8, 7, 6, 5, 4, 3, 2, 1] as const;

  readonly tiles: readonly ArenaTile[] = this.ranks.flatMap((rank, rowIndex) =>
    this.files.map((file, colIndex) => ({
      id: `${file}${rank}`,
      row: rowIndex,
      col: colIndex,
      dark: (rowIndex + colIndex) % 2 === 1,
      zone: rowIndex <= 1 ? 'enemy' : rowIndex >= 6 ? 'ally' : 'neutral',
      coord: `${file}${rank}`,
    })),
  );
}
