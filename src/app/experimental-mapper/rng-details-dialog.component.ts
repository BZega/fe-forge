import { ChangeDetectionStrategy, Component, computed, HostListener, input, output } from '@angular/core';
import { DeterministicExamResult, DeterministicGrowthResult, formatSeed, RNG_STAT_ORDER, rollPercent } from '../models/deterministic-growth';
import { STAT_LABELS, StatKey } from '../models/growth.models';

export interface RngDetails {
  title: string;
  growth?: DeterministicGrowthResult;
  exam?: { result: DeterministicExamResult; chance: number; recordedPassed?: boolean };
  /** Recorded rises, when the level-up was observed. */
  observed?: Record<StatKey, boolean> | null;
  canFix?: boolean;
}

/** Diagnostic detail for one deterministic event: every attempt's rolls, rerolls, fallback picks and seeds. */
@Component({
  selector: 'app-rng-details-dialog',
  template: `
    @let details = this.details();
    <div class="backdrop" (click)="closed.emit()"></div>
    <div class="dialog dialog--rng" role="dialog" aria-modal="true" aria-labelledby="rng-details-title">
      <header class="dialog-header">
        <div>
          <p class="dialog-eyebrow">Experimental RNG details</p>
          <h2 id="rng-details-title">{{ details.title }}</h2>
        </div>
        <button type="button" class="dialog-close" aria-label="Close" (click)="closed.emit()">&times;</button>
      </header>
      @if (details.growth; as growth) {
        <dl class="rng-facts">
          <div><dt>Seed before</dt><dd>{{ seed(growth.seedBefore) }}</dd></div>
          <div><dt>Seed after</dt><dd>{{ seed(growth.seedAfter) }}</dd></div>
          <div><dt>Required increases</dt><dd>{{ growth.minimum }}</dd></div>
          <div><dt>Rerolls</dt><dd>{{ growth.rerollCount }}</dd></div>
          <div><dt>Exam roll here</dt><dd>{{ percent(growth.examRoll) }}%</dd></div>
          <div><dt>Fallback stats</dt><dd>{{ fallbackLabel() }}</dd></div>
        </dl>
        <div class="rng-table-wrap">
          <table class="rng-table">
            <thead>
              <tr><th scope="col">Stat</th><th scope="col">Growth</th>
                @for (attempt of growth.attempts; track $index) {
                  <th scope="col" [class.accepted]="attempt.accepted">Attempt {{ $index + 1 }}<small>{{ attempt.accepted ? 'accepted' : 'discarded' }}</small></th>
                }
                <th scope="col">Final</th>
                @if (details.observed) {<th scope="col">Recorded</th>}
              </tr>
            </thead>
            <tbody>
              @for (stat of order; track stat) {
                <tr [class.conflict]="details.observed && (growth.finalGains[stat] > 0) !== details.observed[stat]">
                  <th scope="row">{{ labels[stat] }}</th>
                  <td>{{ growth.effectiveGrowthRates[stat] }}%</td>
                  @for (attempt of growth.attempts; track $index) {
                    <td [class.accepted]="attempt.accepted" [class.hit]="attempt.gains[stat] > 0">
                      {{ attempt.rolls[stat] === undefined ? '—' : percent(attempt.rolls[stat]!) + '%' }}
                      @if (attempt.gains[stat] > 0) {<b>+{{ attempt.gains[stat] }}</b>}
                    </td>
                  }
                  <td [class.hit]="growth.finalGains[stat] > 0">
                    {{ growth.finalGains[stat] > 0 ? '+' + growth.finalGains[stat] : '—' }}
                    @if (growth.guaranteedGains[stat] > 0) {<small>fallback</small>}
                  </td>
                  @if (details.observed) {<td>{{ details.observed[stat] ? 'Rose' : '—' }}</td>}
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="hint">Rolls are shown in the game's internal stat order. A stat rises when its roll is below its growth (after any guaranteed point). "—" marks a stat that drew no roll.</p>
      }
      @if (details.exam; as exam) {
        <dl class="rng-facts">
          <div><dt>Seed before</dt><dd>{{ seed(exam.result.seedBefore) }}</dd></div>
          <div><dt>Seed after</dt><dd>{{ seed(exam.result.nextSeed) }}</dd></div>
          <div><dt>Exam roll</dt><dd>{{ percent(exam.result.roll) }}%</dd></div>
          <div><dt>Success rate</dt><dd>{{ exam.chance }}%</dd></div>
          <div><dt>Predicted</dt><dd>{{ exam.result.passed ? 'Pass' : 'Fail' }}</dd></div>
          @if (exam.recordedPassed !== undefined) {
            <div [class.conflict]="exam.recordedPassed !== exam.result.passed"><dt>Recorded</dt><dd>{{ exam.recordedPassed ? 'Pass' : 'Fail' }}</dd></div>
          }
        </dl>
        <p class="hint">An exam passes only when its roll is strictly below the success rate. Passing or failing advances the seed once.</p>
      }
      <footer class="dialog-footer">
        @if (details.canFix) {
          <button type="button" class="button button--primary" (click)="fixAll.emit()">Fix all timelines</button>
        }
        <button type="button" class="button button--primary" (click)="closed.emit()">Close</button>
      </footer>
      @if (details.canFix) {
        <p class="hint">Fix replaces mismatched recorded level-ups across all timelines with predictions. Exams are not changed.</p>
      }
      @if (error(); as message) {
        <p class="hint" role="alert">{{ message }}</p>
      }
    </div>
  `,
  styleUrls: ['../exam-dialog/exam-dialog.component.scss', './rng-details-dialog.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RngDetailsDialogComponent {
  readonly details = input.required<RngDetails>();
  readonly error = input<string | null>(null);
  readonly closed = output<void>();
  readonly fixAll = output<void>();
  readonly order = RNG_STAT_ORDER;
  readonly labels = STAT_LABELS;
  readonly seed = (value: number) => `${formatSeed(value)} (${value >>> 0})`;
  readonly percent = (roll: number) => rollPercent(roll).toFixed(4);
  readonly fallbackLabel = computed(() => {
    const stats = this.details().growth?.guaranteedStats ?? [];
    return stats.length ? stats.map((stat) => STAT_LABELS[stat]).join(', ') : 'None';
  });

  @HostListener('document:keydown.escape')
  close(): void {
    this.closed.emit();
  }
}
