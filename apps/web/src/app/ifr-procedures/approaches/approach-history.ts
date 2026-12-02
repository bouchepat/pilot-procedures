import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApproachDebrief } from './approach-debrief';
import { ApproachesApi } from './approaches-api';
import { type ApproachAttemptDetail, type ApproachAttemptSummary, OUTCOME_TEXT } from './core/models';

@Component({
  selector: 'app-approach-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, ApproachDebrief],
  template: `
    <div class="container-fluid trainer">
      <header class="trainer-bar">
        <div>
          <h1 class="trainer-title">Past approaches</h1>
          <p class="trainer-sub mb-0">The 30 most recent flights. Select one to see its track and scoring.</p>
        </div>
        <a class="btn btn-sm btn-amber" routerLink="/ifr-procedures/approaches">Fly an approach</a>
      </header>

      <section class="kneeboard">
        @switch (state()) {
          @case ('loading') {
            <p class="mb-0" role="status">Loading flights…</p>
          }
          @case ('failed') {
            <div role="alert">
              <p>The flights could not be loaded because the API did not answer.</p>
              <button type="button" class="btn btn-ink" (click)="load()">Try again</button>
            </div>
          }
          @case ('ready') {
            @if (attempts().length === 0) {
              <p class="mb-0">No flights yet. <a routerLink="/ifr-procedures/approaches">Fly an approach</a> and it will appear here.</p>
            } @else {
              <div class="table-responsive">
                <table class="table table-sm table-hover align-middle debrief-table">
                  <thead>
                    <tr>
                      <th scope="col">Flown</th>
                      <th scope="col">Approach</th>
                      <th scope="col">Start</th>
                      <th scope="col">Weather</th>
                      <th scope="col">Ended</th>
                      <th scope="col" class="text-end">Score</th>
                      <th scope="col"><span class="visually-hidden">Open</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of attempts(); track a.id) {
                      <tr [class.table-active]="selected()?.id === a.id">
                        <td class="text-nowrap">{{ a.createdAt | date: 'MMM d, HH:mm' }}</td>
                        <td class="text-nowrap">{{ a.airport }} {{ a.title }}</td>
                        <td>{{ a.startMode === 'vectors' ? 'Vectors' : 'Full procedure' }}</td>
                        <td class="weather-report">{{ a.weatherReport }}</td>
                        <td>{{ outcomes[a.outcome] }}</td>
                        <td class="text-end fw-bold">{{ a.score }}</td>
                        <td class="text-end">
                          <button type="button" class="btn btn-sm btn-paper" (click)="open(a)">Review</button>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }
        }
      </section>

      @if (detailFailed()) {
        <p class="trainer-status" role="alert">That flight could not be loaded. Select it again to retry.</p>
      }
      @if (selected(); as d) {
        <section class="kneeboard debrief mt-3" aria-label="Flight review">
          <h2 class="kneeboard-heading">{{ d.scenario.procedure.airport.ident }} {{ d.scenario.procedure.title }}</h2>
          <p class="clearance-text">{{ d.scenario.clearance }}</p>
          <app-approach-debrief [scenario]="d.scenario" [data]="d" />
        </section>
      }
    </div>
  `,
})
export class ApproachHistory {
  private readonly api = inject(ApproachesApi);

  protected readonly outcomes = OUTCOME_TEXT;
  protected readonly state = signal<'loading' | 'failed' | 'ready'>('loading');
  protected readonly attempts = signal<ApproachAttemptSummary[]>([]);
  protected readonly selected = signal<ApproachAttemptDetail | null>(null);
  protected readonly detailFailed = signal(false);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.state.set('loading');
    this.api.listAttempts().subscribe({
      next: (attempts) => {
        this.attempts.set(attempts);
        this.state.set('ready');
      },
      error: () => this.state.set('failed'),
    });
  }

  protected open(attempt: ApproachAttemptSummary): void {
    this.detailFailed.set(false);
    this.api.getAttempt(attempt.id).subscribe({
      next: (detail) => this.selected.set(detail),
      error: () => this.detailFailed.set(true),
    });
  }
}
