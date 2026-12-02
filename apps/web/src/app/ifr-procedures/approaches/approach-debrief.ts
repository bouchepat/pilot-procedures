import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ApproachMap } from './approach-map';
import { type ApproachScenario, type Criterion, OUTCOME_TEXT, type Outcome } from './core/models';

/** What a debrief needs, whether it comes from a flight just flown or from history. */
export interface ApproachDebriefData {
  score: number;
  durationSec: number;
  outcome: Outcome;
  minimumsFt: number;
  criteria: Criterion[];
  track: number[][];
}

@Component({
  selector: 'app-approach-debrief',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ApproachMap],
  template: `
    <div class="row g-4">
      <div class="col-lg-6">
        <app-approach-map [scenario]="scenario()" [track]="data().track" [minimumsFt]="data().minimumsFt" />
        <p class="small text-secondary mt-2 mb-0">
          Grey is the flight to the final approach fix, magenta the final approach on instruments, green the part flown
          with the runway in sight. On the profile, blue bars are minimum altitudes and the dashed line is the glidepath.
        </p>
      </div>
      <div class="col-lg-6">
        <p class="debrief-score mb-1">
          <span class="debrief-score-value">{{ data().score }}</span> out of 100
        </p>
        <p class="mb-1 fw-bold">{{ outcomeText() }}</p>
        <p class="text-secondary">
          {{ minutes() }} min flown. Weather {{ scenario().weather.report }}. {{ scenario().minimums.kind }} set to
          {{ data().minimumsFt }} ft.
        </p>

        <table class="table table-sm align-middle debrief-table">
          <thead>
            <tr>
              <th scope="col">Criterion</th>
              <th scope="col" class="text-end">Points</th>
            </tr>
          </thead>
          <tbody>
            @for (c of data().criteria; track c.key) {
              <tr>
                <td>
                  <span class="fw-bold">{{ c.label }}</span>
                  <span class="d-block small text-secondary">{{ c.detail }}</span>
                </td>
                <td class="text-end text-nowrap" [class.debrief-full]="c.points === c.maxPoints" [class.debrief-none]="c.points === 0">
                  {{ c.points }} / {{ c.maxPoints }}
                </td>
              </tr>
            }
          </tbody>
        </table>

        <p class="small mb-0"><span class="fw-bold">Missed approach as published:</span> {{ scenario().procedure.missed }}</p>
      </div>
    </div>
  `,
})
export class ApproachDebrief {
  readonly scenario = input.required<ApproachScenario>();
  readonly data = input.required<ApproachDebriefData>();

  protected readonly minutes = computed(() => (this.data().durationSec / 60).toFixed(1));
  protected readonly outcomeText = computed(() => OUTCOME_TEXT[this.data().outcome] ?? this.data().outcome);
}
