import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AirportMatch,
  ApproachAttemptDetail,
  ApproachAttemptSummary,
  ApproachResult,
  ApproachScenario,
  ApproachType,
  Difficulty,
  NavDataStatus,
  ProcedureSummary,
  StartMode,
} from './core/models';

const BASE = '/api/ifr-procedures/approaches';

export interface ScenarioRequest {
  difficulty?: Difficulty;
  type?: ApproachType;
  airport?: string;
  /** A specific procedure, for example KBLI:I16. */
  procedure?: string;
  start?: StartMode;
}

@Injectable({ providedIn: 'root' })
export class ApproachesApi {
  private readonly http = inject(HttpClient);

  /** Which FAA data cycle the server has loaded. */
  navData(): Observable<NavDataStatus> {
    return this.http.get<NavDataStatus>(`${BASE}/nav-data`);
  }

  searchAirports(text: string): Observable<AirportMatch[]> {
    return this.http.get<AirportMatch[]>(`${BASE}/airports`, { params: { q: text } });
  }

  procedures(airport: string): Observable<ProcedureSummary[]> {
    return this.http.get<ProcedureSummary[]>(`${BASE}/airports/${encodeURIComponent(airport)}/procedures`);
  }

  /** Asks the server for a published approach with a random start, weather and clearance. */
  newScenario(request: ScenarioRequest): Observable<ApproachScenario> {
    return this.http.post<ApproachScenario>(`${BASE}/scenarios`, request);
  }

  saveAttempt(scenarioId: string, result: ApproachResult): Observable<{ id: string }> {
    return this.http.post<{ id: string }>(`${BASE}/attempts`, { scenarioId, ...result });
  }

  listAttempts(limit = 30): Observable<ApproachAttemptSummary[]> {
    return this.http.get<ApproachAttemptSummary[]>(`${BASE}/attempts`, { params: { limit } });
  }

  getAttempt(id: string): Observable<ApproachAttemptDetail> {
    return this.http.get<ApproachAttemptDetail>(`${BASE}/attempts/${id}`);
  }
}
