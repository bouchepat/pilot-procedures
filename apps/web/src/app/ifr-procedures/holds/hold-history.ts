import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AttemptDetail, AttemptSummary } from './core/models';
import { HoldDebrief } from './hold-debrief';
import { HoldsApi } from './holds-api';

@Component({
  selector: 'app-hold-history',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, HoldDebrief],
  template: `
    <div class="container-fluid trainer">
      <header class="trainer-bar">
        <div>
          <h1 class="trainer-title">Past holding flights</h1>
          <p class="trainer-sub mb-0">The 30 most recent flights. Select one to see its track and scoring.</p>
        </div>
        <a class="btn btn-sm btn-amber" routerLink="/ifr-procedures/holds">Fly a hold</a>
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
              <p class="mb-0">No flights yet. <a routerLink="/ifr-procedures/holds">Fly a hold</a> and it will appear here.</p>
            } @else {
              <div class="table-responsive">
                <table class="table table-sm table-hover align-middle debrief-table">
                  <thead>
                    <tr>
                      <th scope="col">Flown</th>
                      <th scope="col">Clearance</th>
                      <th scope="col">Wind</th>
                      <th scope="col">Entry</th>
                      <th scope="col" class="text-end">Laps</th>
                      <th scope="col" class="text-end">Score</th>
                      <th scope="col"><span class="visually-hidden">Open</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of attempts(); track a.id) {
                      <tr [class.table-active]="selected()?.id === a.id">
                        <td class="text-nowrap">{{ a.createdAt | date: 'MMM d, HH:mm' }}</td>
                        <td class="history-clearance">{{ a.clearance }}</td>
                        <td class="text-nowrap">{{ a.windKt === 0 ? 'Calm' : a.windDir + '° at ' + a.windKt + ' kt' }}</td>
                        <td class="text-capitalize">{{ a.entryFlown ?? '–' }}</td>
                        <td class="text-end">{{ a.lapsCompleted }}</td>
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
          <h2 class="kneeboard-heading">Review</h2>
          <p class="clearance-text">{{ d.scenario.clearance }}</p>
          <app-hold-debrief [scenario]="d.scenario" [data]="d" />
        </section>
      }
    </div>
  `,
})
export class HoldHistory {
  private readonly api = inject(HoldsApi);

  protected readonly state = signal<'loading' | 'failed' | 'ready'>('loading');
  protected readonly attempts = signal<AttemptSummary[]>([]);
  protected readonly selected = signal<AttemptDetail | null>(null);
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

  protected open(attempt: AttemptSummary): void {
    this.detailFailed.set(false);
    this.api.getAttempt(attempt.id).subscribe({
      next: (detail) => this.selected.set(detail),
      error: () => this.detailFailed.set(true),
    });
  }
}
