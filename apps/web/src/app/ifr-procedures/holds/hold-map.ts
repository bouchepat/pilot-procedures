import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import {
  DEG,
  add,
  bearing3,
  fixLabel,
  fixPosition,
  legLengthNm,
  outboundCourse,
  racetrackPoints,
  sideSign,
  standardRateRadiusNm,
  vecFromBearing,
} from './core/hold-math';
import { trueAirspeed } from './core/flight-model';
import type { HoldScenario, Vec } from './core/models';

const SIZE = 600;
const HALF = SIZE / 2;
const RANGES = [3, 4, 6, 8, 10, 14, 20];
/** Closest the chart zooms by itself; a hold flown in wind still fits. */
const MIN_AUTO_RANGE = 4;
/** Pixels between a leg and its course label. */
const LABEL_OFFSET = 24;

interface Px {
  x: number;
  y: number;
}

/**
 * Chart-style plan view of the hold: navaid, fix, still-air racetrack,
 * entry sectors, wind and the track flown.
 */
@Component({
  selector: 'app-hold-map',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="hold-map">
      <svg [attr.viewBox]="'0 0 ' + size + ' ' + size" role="img" [attr.aria-label]="'Chart of the hold at ' + fixName()">
        <rect width="600" height="600" class="map-paper" />

        @for (ring of rings(); track ring.nm) {
          <circle [attr.cx]="navaid().x" [attr.cy]="navaid().y" [attr.r]="ring.r" class="map-ring" />
          <text [attr.x]="navaid().x + 4" [attr.y]="navaid().y - ring.r - 3" class="map-ring-label">{{ ring.nm }} NM</text>
        }

        <!-- Holding course line -->
        <line [attr.x1]="courseLine().a.x" [attr.y1]="courseLine().a.y" [attr.x2]="courseLine().b.x" [attr.y2]="courseLine().b.y" class="map-course" />
        <text [attr.x]="courseLine().label.x" [attr.y]="courseLine().label.y" class="map-label map-label-ink map-label-centre">{{ courseName() }}</text>

        @if (showSectors()) {
          @for (line of sectors().lines; track $index) {
            <line [attr.x1]="fix().x" [attr.y1]="fix().y" [attr.x2]="line.x" [attr.y2]="line.y" class="map-sector" />
          }
          @for (name of sectors().names; track name.text) {
            <text [attr.x]="name.x" [attr.y]="name.y" class="map-label map-label-sector">{{ name.text }}</text>
          }
        }

        @if (showPattern()) {
          <polyline [attr.points]="racetrack()" class="map-racetrack" />
          @for (arrow of arrows(); track $index) {
            <path d="M 0 -7 L 5 5 L 0 2 L -5 5 Z" class="map-arrow" [attr.transform]="'translate(' + arrow.x + ' ' + arrow.y + ') rotate(' + arrow.course + ')'" />
            <text [attr.x]="arrow.lx" [attr.y]="arrow.ly" class="map-label map-label-ink">{{ arrow.text }}</text>
          }
        }

        <!-- Navaid -->
        <g [attr.transform]="'translate(' + navaid().x + ' ' + navaid().y + ')'">
          @if (scenario().fix.kind === 'NDB') {
            <circle r="13" class="map-ndb" />
            <circle r="8" class="map-ndb" />
            <circle r="2.5" class="map-navaid-dot" />
          } @else {
            <path d="M -11 0 L -5.5 -9.5 L 5.5 -9.5 L 11 0 L 5.5 9.5 L -5.5 9.5 Z" class="map-vor" />
            <circle r="2.2" class="map-navaid-dot" />
          }
          <text [attr.x]="navaidLabel().x" [attr.y]="navaidLabel().y - 8" [attr.text-anchor]="navaidLabel().anchor" class="map-label map-label-ink map-label-strong">{{ scenario().fix.navaid.ident }}</text>
          <text [attr.x]="navaidLabel().x" [attr.y]="navaidLabel().y + 9" [attr.text-anchor]="navaidLabel().anchor" class="map-label map-label-ink">{{ scenario().fix.navaid.frequency }}</text>
        </g>

        @if (scenario().fix.kind === 'VOR_DME') {
          <path d="M 0 -9 L 8 6 L -8 6 Z" class="map-fix" [attr.transform]="'translate(' + fix().x + ' ' + fix().y + ')'" />
          <text [attr.x]="fix().x + 12" [attr.y]="fix().y + 18" class="map-label map-label-ink map-label-strong">D{{ scenario().fix.dmeNm }}</text>
        }

        <!-- Track flown -->
        @for (seg of trackSegments(); track $index) {
          <polyline [attr.points]="seg.points" [class]="'map-track map-track-' + seg.kind" />
        }

        @if (aircraft(); as ac) {
          <g [attr.transform]="'translate(' + ac.x + ' ' + ac.y + ') rotate(' + ac.heading + ')'">
            <path d="M 0 -12 L 2.5 -4 L 12 3 L 12 6 L 2.5 3 L 1.8 9 L 5 12 L 5 13.5 L 0 12 L -5 13.5 L -5 12 L -1.8 9 L -2.5 3 L -12 6 L -12 3 L -2.5 -4 Z" class="map-aircraft" />
          </g>
        }

        <!-- Wind -->
        <g transform="translate(540 62)">
          <circle r="30" class="map-wind-dial" />
          @if (scenario().weather.windKt > 0) {
            <g [attr.transform]="'rotate(' + (scenario().weather.windDir + 180) + ')'">
              <path d="M 0 22 V -16 M 0 -24 l -6 11 h 12 z" class="map-wind-arrow" />
            </g>
          }
          <text y="46" class="map-label map-label-centre">{{ windText() }}</text>
        </g>

        <!-- North and scale -->
        <g transform="translate(40 50)">
          <path d="M 0 22 V -14 M 0 -22 l -5 10 h 10 z" class="map-north" />
          <text y="38" class="map-label map-label-centre">N mag</text>
        </g>
        <g [attr.transform]="'translate(' + (size - 28 - scaleBar().px) + ' ' + (size - 24) + ')'">
          <path [attr.d]="'M 0 -5 V 0 H ' + scaleBar().px + ' V -5'" class="map-scale" />
          <text [attr.x]="scaleBar().px / 2" y="-8" class="map-label map-label-centre">{{ scaleBar().nm }} NM</text>
        </g>
      </svg>

      <div class="hold-map-tools btn-group btn-group-sm" role="group" aria-label="Map view">
        <button type="button" class="btn btn-paper" (click)="zoom(-1)" [disabled]="rangeIndex() === 0" aria-label="Zoom in">+</button>
        <button type="button" class="btn btn-paper" (click)="zoom(1)" [disabled]="rangeIndex() === lastRange" aria-label="Zoom out">−</button>
        @if (aircraftState()) {
          <button type="button" class="btn btn-paper" [class.active]="follow()" (click)="follow.set(!follow())" [attr.aria-pressed]="follow()">
            Follow aircraft
          </button>
        }
      </div>
    </div>
  `,
})
export class HoldMap {
  readonly scenario = input.required<HoldScenario>();
  /** Track as [xNm, yNm, altitudeFt, phaseIndex]. */
  readonly track = input<number[][]>([]);
  /** Live aircraft position and heading, or null when replaying. */
  readonly aircraftState = input<{ x: number; y: number; heading: number } | null>(null);
  readonly showPattern = input(true);
  readonly showSectors = input(true);

  protected readonly size = SIZE;
  protected readonly lastRange = RANGES.length - 1;
  protected readonly follow = signal(false);
  private readonly rangeOverride = signal<number | null>(null);

  private readonly fixNm = computed(() => fixPosition(this.scenario()));
  private readonly tas = computed(() => trueAirspeed(this.scenario().holdSpeedKt, this.scenario().altitudeFt));

  /**
   * Index into RANGES. Unless the user zoomed, the chart closes in as the
   * aircraft nears the fix; a replay frames the entry and hold.
   */
  protected readonly rangeIndex = computed(() => {
    const override = this.rangeOverride();
    if (override !== null) return override;
    const fix = this.fixNm();
    const ac = this.aircraftState();
    let reach: number;
    if (ac) {
      reach = Math.hypot(ac.x - fix.x, ac.y - fix.y);
    } else {
      const flown = this.track();
      const inHold = flown.filter((p) => p[3] > 0);
      const points = inHold.length ? inHold : flown;
      reach = points.length
        ? Math.max(...points.map((p) => Math.hypot(p[0] - fix.x, p[1] - fix.y)))
        : this.scenario().start.distanceNm;
    }
    const needed = Math.max(reach + 0.8, MIN_AUTO_RANGE);
    const index = RANGES.findIndex((r) => r >= needed);
    return index < 0 ? this.lastRange : index;
  });
  private readonly scale = computed(() => HALF / RANGES[this.rangeIndex()]);

  private readonly centre = computed<Vec>(() => {
    const ac = this.aircraftState();
    return this.follow() && ac ? { x: ac.x, y: ac.y } : this.fixNm();
  });

  /** Projects a position in nautical miles onto the chart. */
  private project(p: Vec): Px {
    const c = this.centre();
    const k = this.scale();
    return { x: round(HALF + (p.x - c.x) * k), y: round(HALF - (p.y - c.y) * k) };
  }

  protected readonly fix = computed(() => this.project(this.fixNm()));
  protected readonly navaid = computed(() => this.project({ x: 0, y: 0 }));
  protected readonly fixName = computed(() => fixLabel(this.scenario()));

  protected readonly rings = computed(() =>
    [5, 10, 15, 20].map((nm) => ({ nm, r: round(nm * this.scale()) })),
  );

  protected readonly courseLine = computed(() => {
    const s = this.scenario();
    const leg = legLengthNm(s, this.tas());
    const out = outboundCourse(s);
    const fix = this.fixNm();
    // Runs from a little past the fix to well beyond the outbound end.
    const far = add(fix, vecFromBearing(out, leg * 2 + 1.5));
    // The name sits beside the line beyond the racetrack, on the non-holding
    // side, where it stays clear of the pattern and the wind dial.
    const beside = this.project(add(fix, vecFromBearing(out, leg * 1.5 + 1.2)));
    const away = (s.inboundCourse - 90 * sideSign(s.turns)) * DEG;
    return {
      a: this.project(add(fix, vecFromBearing(s.inboundCourse, 1))),
      b: this.project(far),
      label: { x: round(beside.x + Math.sin(away) * 30), y: round(beside.y - Math.cos(away) * 16) },
    };
  });

  protected readonly courseName = computed(() => {
    const s = this.scenario();
    if (s.fix.kind === 'NDB') return `${bearing3(outboundCourse(s))}° from ${s.fix.navaid.ident}`;
    // A hold at the VOR itself lies on the radial that is its outbound course.
    return `R-${bearing3(s.fix.radial ?? outboundCourse(s))}`;
  });

  protected readonly racetrack = computed(() =>
    racetrackPoints(this.scenario(), this.tas())
      .map((p) => this.project(p))
      .map((p) => `${p.x},${p.y}`)
      .join(' '),
  );

  protected readonly arrows = computed(() => {
    const s = this.scenario();
    const fix = this.fixNm();
    const sign = sideSign(s.turns);
    const leg = legLengthNm(s, this.tas());
    const r = standardRateRadiusNm(this.tas());
    const out = outboundCourse(s);
    const across = s.inboundCourse + 90 * sign;
    const inboundMid = add(fix, vecFromBearing(out, leg / 2));
    const outboundMid = add(inboundMid, vecFromBearing(across, 2 * r));
    const make = (mid: Vec, course: number, labelSide: number) => {
      const p = this.project(mid);
      return {
        ...p,
        course,
        lx: round(p.x + Math.sin(across * DEG) * labelSide * LABEL_OFFSET),
        ly: round(p.y - Math.cos(across * DEG) * labelSide * LABEL_OFFSET),
        text: `${bearing3(course)}°`,
      };
    };
    // Labels sit outside the racetrack on each side.
    return [make(inboundMid, s.inboundCourse, -1), make(outboundMid, out, 1)];
  });

  /** Where the navaid's name goes: beyond the fix on the non-holding side, clear of the racetrack. */
  protected readonly navaidLabel = computed(() => {
    const s = this.scenario();
    const bearing = s.inboundCourse - 50 * sideSign(s.turns);
    const x = round(Math.sin(bearing * DEG) * 30);
    return { x, y: round(-Math.cos(bearing * DEG) * 30), anchor: x < -8 ? 'end' : x > 8 ? 'start' : 'middle' };
  });

  protected readonly sectors = computed(() => {
    const s = this.scenario();
    const sign = sideSign(s.turns);
    const c = s.inboundCourse;
    const fix = this.fix();
    const at = (bearing: number, len: number): Px => ({
      x: round(fix.x + Math.sin(bearing * DEG) * len),
      y: round(fix.y - Math.cos(bearing * DEG) * len),
    });
    // Seen from the fix: aircraft arriving from between the lines fly that entry.
    return {
      lines: [at(c, 170), at(c - 70 * sign, 170), at(c + 110 * sign, 170)],
      names: [
        { ...at(c - 35 * sign, 140), text: 'Teardrop' },
        { ...at(c + 55 * sign, 140), text: 'Parallel' },
        { ...at(c + 200 * sign, 140), text: 'Direct' },
      ],
    };
  });

  protected readonly trackSegments = computed(() => {
    const segments: { kind: string; points: string }[] = [];
    let kind = '';
    let points: string[] = [];
    for (const [x, y, , phase] of this.track()) {
      const k = phase === 0 ? 'approach' : phase === 1 ? 'entry' : 'hold';
      const p = this.project({ x, y });
      const text = `${p.x},${p.y}`;
      if (k !== kind) {
        // Start the next segment where the last one ended so the line is continuous.
        const joint = points[points.length - 1];
        if (points.length > 1) segments.push({ kind, points: points.join(' ') });
        points = joint ? [joint] : [];
        kind = k;
      }
      points.push(text);
    }
    if (points.length > 1) segments.push({ kind, points: points.join(' ') });
    return segments;
  });

  protected readonly aircraft = computed(() => {
    const ac = this.aircraftState();
    return ac ? { ...this.project(ac), heading: round(ac.heading) } : null;
  });

  protected readonly windText = computed(() => {
    const w = this.scenario().weather;
    return w.windKt === 0 ? 'Wind calm' : `${bearing3(w.windDir)}° at ${w.windKt} kt`;
  });

  protected readonly scaleBar = computed(() => {
    const nm = RANGES[this.rangeIndex()] >= 10 ? 5 : 1;
    return { nm, px: round(nm * this.scale()) };
  });

  protected zoom(step: number): void {
    this.rangeOverride.set(Math.max(0, Math.min(this.lastRange, this.rangeIndex() + step)));
  }
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}
