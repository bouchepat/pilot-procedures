import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <div class="container-fluid trainer">
      <header class="trainer-bar">
        <div>
          <h1 class="trainer-title">Pilot</h1>
          <p class="trainer-sub mb-0">Practice tools for instrument flying.</p>
        </div>
      </header>

      <section class="kneeboard home">
        <h2 class="kneeboard-heading">IFR procedures</h2>
        <ul class="home-list">
          <li>
            <a routerLink="/ifr-procedures/holds">Holding</a>
            <span>
              Fly a random holding clearance on the instruments: pick the entry, time the legs and correct for wind
              over a VOR, a VOR/DME fix or an NDB.
            </span>
            <a class="home-more" routerLink="/ifr-procedures/holds/history">Past holding flights</a>
          </li>
          <li>
            <a routerLink="/ifr-procedures/approaches">Approaches</a>
            <span>
              Fly published US approaches from current FAA data: ILS, LOC, VOR, NDB and RNAV (GPS), from vectors or the
              full procedure, down to minimums in weather that may or may not let you land.
            </span>
            <a class="home-more" routerLink="/ifr-procedures/approaches/history">Past approaches</a>
          </li>
        </ul>
      </section>
    </div>
  `,
})
export class Home {}
