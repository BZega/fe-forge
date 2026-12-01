import { isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';

export const BATTLE_GOLD_KEY = 'fe-forge.battle-gold';
export const SUMMON_PRICE = 100;
export const BOOSTER_PRICE = 10000;
const DAILY_GOLD = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

interface BattleGold {
  balance: number;
  timestamp: number;
}

@Injectable({ providedIn: 'root' })
export class BattleGoldService {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly account = signal<BattleGold>({ balance: DAILY_GOLD, timestamp: Date.now() });
  private timer: ReturnType<typeof setTimeout> | null = null;
  readonly available = computed(() => this.account().balance);
  readonly canSummon = computed(() => this.available() >= SUMMON_PRICE);
  readonly canBuyBooster = computed(() => this.available() >= BOOSTER_PRICE);

  constructor() {
    if (this.browser) {
      this.refresh();
      inject(DestroyRef).onDestroy(() => {
        if (this.timer !== null) clearTimeout(this.timer);
      });
    }
  }

  refresh(now = Date.now()): void {
    if (!this.browser) return;
    let account = this.account();
    try {
      const raw = localStorage.getItem(BATTLE_GOLD_KEY);
      if (raw) {
        const saved: unknown = JSON.parse(raw);
        if (validAccount(saved)) account = saved;
      }
      if (now - account.timestamp >= DAY_MS) account = { balance: account.balance + DAILY_GOLD, timestamp: now };
      localStorage.setItem(BATTLE_GOLD_KEY, JSON.stringify(account));
      this.account.set(account);
    } catch {
      this.account.set(account);
    }
    this.schedule(now);
  }

  spend(amount: number): boolean {
    if (!Number.isSafeInteger(amount) || amount <= 0 || !this.browser) return false;
    this.refresh();
    if (this.account().balance < amount) return false;
    return this.commit({ ...this.account(), balance: this.account().balance - amount });
  }

  credit(amount: number): boolean {
    if (!Number.isSafeInteger(amount) || amount <= 0 || !this.browser) return false;
    this.refresh();
    const balance = this.account().balance + amount;
    return Number.isSafeInteger(balance) && this.commit({ ...this.account(), balance });
  }

  private commit(account: BattleGold): boolean {
    try {
      localStorage.setItem(BATTLE_GOLD_KEY, JSON.stringify(account));
      this.account.set(account);
      return true;
    } catch {
      return false;
    }
  }

  private schedule(now: number): void {
    if (this.timer !== null) clearTimeout(this.timer);
    const delay = Math.max(1, this.account().timestamp + DAY_MS - now);
    this.timer = setTimeout(() => this.refresh(), Math.min(delay, DAY_MS));
  }
}

function validAccount(value: unknown): value is BattleGold {
  if (typeof value !== 'object' || value === null) return false;
  const account = value as Partial<BattleGold>;
  return Number.isSafeInteger(account.balance) && account.balance! >= 0
    && typeof account.timestamp === 'number' && Number.isFinite(account.timestamp) && account.timestamp >= 0;
}