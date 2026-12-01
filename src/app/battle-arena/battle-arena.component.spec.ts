import { TestBed } from '@angular/core/testing';
import { BattleArenaComponent } from './battle-arena.component';

describe('BattleArenaComponent', () => {
  it('renders a work-in-progress 8x8 chessboard grid for team battles', () => {
    TestBed.configureTestingModule({ imports: [BattleArenaComponent] });
    const fixture = TestBed.createComponent(BattleArenaComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.textContent).toContain('Work in Progress');
    expect(host.querySelectorAll('.chessboard .tile').length).toBe(64);
    expect(host.querySelectorAll('.tile--ally').length).toBe(16);
    expect(host.querySelectorAll('.tile--enemy').length).toBe(16);
  });
});
