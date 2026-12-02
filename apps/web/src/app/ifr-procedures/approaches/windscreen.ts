import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { AircraftState } from '../holds/core/flight-model';
import { DEG, FT_PER_NM } from '../holds/core/hold-math';
import type { ApproachScenario } from './core/models';

const WIDTH = 600;
const HEIGHT = 110;
const CX = WIDTH / 2;
const CY = HEIGHT / 2;
/** Pixels per unit of tangent: about a 60-degree view across the strip. */
const FOCAL = 520;
/** Nearest distance ahead that is drawn, feet. */
const NEAR_FT = 40;

interface Px {
  x: number;
  y: number;
}

/**
 * The view ahead: solid cloud until the aircraft is below the overcast and
 * within the visibility, then the runway in perspective with its approach
 * lights. It is the cue to look up from the instruments, nothing more.
 */
@Component({
  selector: 'app-windscreen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="windscreen" [attr.viewBox]="'0 0 ' + width + ' ' + height" role="img" [attr.aria-label]="label()">
      <defs>
        <clipPath id="windscreen-clip"><rect [attr.width]="width" [attr.height]="height" rx="6" /></clipPath>
      </defs>
      <g clip-path="url(#windscreen-clip)">
        @if (view(); as v) {
          <g [attr.transform]="v.roll">
            <rect x="-300" y="-600" width="1200" [attr.height]="600 + v.horizon" class="ws-murk" />
            <rect x="-300" [attr.y]="v.horizon" width="1200" height="800" class="ws-ground" />
            @if (v.runway) {
              <polygon [attr.points]="v.runway" class="ws-runway" />
              <line [attr.x1]="v.centre.a.x" [attr.y1]="v.centre.a.y" [attr.x2]="v.centre.b.x" [attr.y2]="v.centre.b.y" class="ws-centreline" />
              <line [attr.x1]="v.bar.a.x" [attr.y1]="v.bar.a.y" [attr.x2]="v.bar.b.x" [attr.y2]="v.bar.b.y" class="ws-threshold" />
            }
            @for (light of v.lights; track $index) {
              <circle [attr.cx]="light.x" [attr.cy]="light.y" [attr.r]="light.r" class="ws-light" />
            }
          </g>
          <text x="14" y="20" class="ws-text ws-text-lit">Runway in sight</text>
        } @else {
          <rect [attr.width]="width" [attr.height]="height" [class]="inCloud() ? 'ws-cloud' : 'ws-murk'" />
          <text x="14" y="20" class="ws-text">{{ inCloud() ? 'In cloud' : 'Below the cloud, runway not in sight' }}</text>
        }
      </g>
      <rect [attr.width]="width" [attr.height]="height" rx="6" class="ws-frame" />
    </svg>
  `,
})
export class Windscreen {
  readonly scenario = input.required<ApproachScenario>();
  readonly aircraft = input.required<AircraftState>();
  readonly inSight = input.required<boolean>();

  protected readonly width = WIDTH;
  protected readonly height = HEIGHT;

  protected readonly inCloud = computed(() => {
    const s = this.scenario();
    return this.aircraft().altFt >= s.procedure.runway.elevationFt + s.weather.ceilingFt;
  });

  protected readonly label = computed(() =>
    this.inSight() ? 'View ahead: runway in sight' : this.inCloud() ? 'View ahead: in cloud' : 'View ahead: below the cloud, runway not in sight',
  );

  protected readonly view = computed(() => {
    if (!this.inSight()) return null;
    const ac = this.aircraft();
    const runway = this.scenario().procedure.runway;
    const horizon = CY + FOCAL * Math.tan(ac.pitch * DEG);
    const down = Math.max(ac.altFt - runway.elevationFt, 8);
    const hs = Math.sin(ac.heading * DEG);
    const hc = Math.cos(ac.heading * DEG);
    const rs = Math.sin(runway.bearing * DEG);
    const rc = Math.cos(runway.bearing * DEG);

    /** Screen position of a point on the ground, given feet along the runway from the threshold and feet right of the centreline. */
    const project = (alongFt: number, rightFt: number): Px | null => {
      const east = (alongFt * rs + rightFt * rc) / FT_PER_NM - ac.x;
      const north = (alongFt * rc - rightFt * rs) / FT_PER_NM - ac.y;
      const forward = (east * hs + north * hc) * FT_PER_NM;
      if (forward < NEAR_FT) return null;
      const right = (east * hc - north * hs) * FT_PER_NM;
      return { x: round(CX + (FOCAL * right) / forward), y: round(horizon + (FOCAL * down) / forward) };
    };

    const half = runway.widthFt / 2;
    const corners = [project(0, -half), project(0, half), project(runway.lengthFt, half), project(runway.lengthFt, -half)];
    const centre = { a: project(150, 0), b: project(runway.lengthFt - 150, 0) };
    const bar = { a: corners[0], b: corners[1] };
    const visible = corners.every((c) => c !== null) && centre.a && centre.b;

    // Approach lights: a bar every 200 ft for 2,400 ft before the threshold.
    const lights: (Px & { r: number })[] = [];
    for (let ft = 200; ft <= 2400; ft += 200) {
      const p = project(-ft, 0);
      if (p) lights.push({ ...p, r: round(Math.max(1, Math.min(2.6, (p.y - horizon) / 30))) });
    }

    return {
      roll: `rotate(${(-ac.bank).toFixed(1)} ${CX} ${CY})`,
      horizon: round(horizon),
      runway: visible ? corners.map((c) => `${c!.x},${c!.y}`).join(' ') : null,
      centre: centre as { a: Px; b: Px },
      bar: bar as { a: Px; b: Px },
      lights,
    };
  });
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}
