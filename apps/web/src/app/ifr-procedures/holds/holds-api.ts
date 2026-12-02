import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AttemptDetail,
  AttemptSummary,
  Difficulty,
  FixKind,
  HoldResult,
  HoldScenario,
} from './core/models';

const BASE = '/api/ifr-procedures/holds';

@Injectable({ providedIn: 'root' })
export class HoldsApi {
  private readonly http = inject(HttpClient);

  /** Asks the server for a new random clearance and weather. */
  newScenario(options: { difficulty?: Difficulty; fixKind?: FixKind }): Observable<HoldScenario> {
    return this.http.post<HoldScenario>(`${BASE}/scenarios`, options);
  }

  saveAttempt(scenarioId: string, result: HoldResult): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${BASE}/attempts`, {
      scenarioId,
      score: result.score,
      durationSec: result.durationSec,
      lapsCompleted: result.lapsCompleted,
      entryAnswered: result.entryAnswered ?? undefined,
      entryRecommended: result.entryRecommended,
      entryFlown: result.entryFlown ?? undefined,
      criteria: result.criteria,
      track: result.track,
    });
  }

  listAttempts(limit = 30): Observable<AttemptSummary[]> {
    return this.http.get<AttemptSummary[]>(`${BASE}/attempts`, { params: { limit } });
  }

  getAttempt(id: string): Observable<AttemptDetail> {
    return this.http.get<AttemptDetail>(`${BASE}/attempts/${id}`);
  }
}
