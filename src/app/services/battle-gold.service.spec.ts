import { TestBed } from '@angular/core/testing';
import { BATTLE_GOLD_KEY, BattleGoldService } from './battle-gold.service';

describe('BattleGoldService', () => {
  beforeEach(() => {
    localStorage.removeItem(BATTLE_GOLD_KEY);
    TestBed.configureTestingModule({});
  });

  it('initializes once and spends or refunds without resetting the timestamp', () => {
    const gold = TestBed.inject(BattleGoldService);
    const initial = JSON.parse(localStorage.getItem(BATTLE_GOLD_KEY)!);
    expect(initial.balance).toBe(1000);
    for (let count = 0; count < 10; count++) expect(gold.spend(100)).toBeTrue();
    expect(gold.canSummon()).toBeFalse();
    expect(gold.spend(100)).toBeFalse();
    expect(gold.credit(100)).toBeTrue();
    expect(gold.canSummon()).toBeTrue();
    expect(JSON.parse(localStorage.getItem(BATTLE_GOLD_KEY)!).timestamp).toBe(initial.timestamp);
  });

  it('adds one grant after at least 24 hours and starts a new interval', () => {
    const now = Date.now();
    localStorage.setItem(BATTLE_GOLD_KEY, JSON.stringify({ balance: 500, timestamp: now }));
    const gold = TestBed.inject(BattleGoldService);
    gold.refresh(now + 24 * 60 * 60 * 1000 - 1);
    expect(gold.available()).toBe(500);
    gold.refresh(now + 24 * 60 * 60 * 1000);
    expect(gold.available()).toBe(1500);
    const saved = JSON.parse(localStorage.getItem(BATTLE_GOLD_KEY)!);
    expect(saved.timestamp).toBe(now + 24 * 60 * 60 * 1000);
    gold.refresh(now + 24 * 60 * 60 * 1000 + 1);
    expect(gold.available()).toBe(1500);
  });
});