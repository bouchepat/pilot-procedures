import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { HoldMap } from './hold-map';
import type { Criterion, HoldEntry, HoldScenario, LapRecord } from './core/models';

/** What a debrief needs, whether it comes from a flight just flown or from history. */
export interface DebriefData {
  score: number;
  durationSec: number;
  lapsCompleted: number;
  entryAnswered: HoldEntry | null;
  entryRecommended: HoldEntry;
  entryFlown: HoldEntry | null;
  criteria: Criterion[];
  track: number[][];
  laps?: LapRecord[];
}

@Component({
  selector: 'app-hold-debrief',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HoldMap],
  template: `
    <div class="row g-4">
      <div class="col-lg-6">
        <app-hold-map [scenario]="scenario()" [track]="data().track" />
        <p class="small text-secondary mt-2 mb-0">
          Grey is the arrival, orange the entry, magenta the hold. The blue racetrack is the still-air pattern,
          so a good track in wind will not sit exactly on it.
        </p>
      </div>
      <div class="col-lg-6">
        <p class="debrief-score mb-1">
          <span class="debrief-score-value">{{ data().score }}</span> out of 100
        </p>
        <p class="text-secondary">
          {{ minutes() }} min flown, {{ data().lapsCompleted }} {{ data().lapsCompleted === 1 ? 'lap' : 'laps' }} completed after the entry.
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

        <dl class="row small mb-0">
          <dt class="col-5">Entry you chose</dt>
          <dd class="col-7">{{ data().entryAnswered ?? 'None' }}</dd>
          <dt class="col-5">Entry that fits</dt>
          <dd class="col-7">{{ data().entryRecommended }}</dd>
          <dt class="col-5">Entry detected</dt>
          <dd class="col-7">{{ data().entryFlown ?? 'Not completed' }}</dd>
        </dl>

        @if (data().laps?.length) {
          <table class="table table-sm mt-3 debrief-table">
            <thead>
              <tr>
                <th scope="col">Lap</th>
                <th scope="col" class="text-end">Outbound</th>
                <th scope="col" class="text-end">Inbound</th>
                <th scope="col" class="text-end">Off course</th>
              </tr>
            </thead>
            <tbody>
              @for (lap of data().laps; track $index) {
                <tr>
                  <td>{{ $index + 1 }}</td>
                  <td class="text-end">{{ seconds(lap.outboundSec) }}</td>
                  <td class="text-end">{{ seconds(lap.inboundSec) }}</td>
                  <td class="text-end">{{ lap.meanCrossTrackNm === null ? '–' : lap.meanCrossTrackNm.toFixed(2) + ' NM' }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
      </div>
    </div>
  `,
})
export class HoldDebrief {
  readonly scenario = input.required<HoldScenario>();
  readonly data = input.required<DebriefData>();

  protected readonly minutes = computed(() => (this.data().durationSec / 60).toFixed(1));

  protected seconds(value: number | null): string {
    return value === null ? '–' : `${Math.round(value)} s`;
  }
}
