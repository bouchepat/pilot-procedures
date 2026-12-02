import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <nav class="app-nav" aria-label="Main">
      <a class="app-brand" routerLink="/">Pilot</a>
      <a routerLink="/ifr-procedures/holds" routerLinkActive="active">Holding</a>
      <a routerLink="/ifr-procedures/approaches" routerLinkActive="active">Approaches</a>
    </nav>
    <main>
      <router-outlet />
    </main>
  `,
})
export class App {}
