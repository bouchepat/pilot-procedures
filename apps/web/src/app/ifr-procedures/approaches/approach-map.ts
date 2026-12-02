import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { DEG, FT_PER_NM, bearing3, bearingTo, distance, vecFromBearing } from '../holds/core/hold-math';
import { fafIndex, glidepathAltitude, legPath, pathLength } from './core/approach-nav';
import type { ApproachLeg, ApproachScenario, Vec } from './core/models';

const SIZE = 600;
const HALF = SIZE / 2;
const MARGIN = 55;
const ZOOMS = [1, 1.5, 2.25, 3.4, 5];
const TRACK_KINDS = ['initial', 'final', 'visual'];

const PROFILE_W = 600;
const PROFILE_H = 200;
const PROFILE_LEFT = 52;
const PROFILE_RIGHT = 16;
const PROFILE_TOP = 14;
const PROFILE_BOTTOM = 46;

interface Px {
  x: number;
  y: number;
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}

function points(list: Px[]): string {
  return list.map((p) => `${p.x},${p.y}`).join(' ');
}

/**
 * Chart of the approach: a plan view with the route, fixes, runway and the
 * track flown, and under it a profile of altitude against distance to go.
 */
@Component({
  selector: 'app-approach-map',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="hold-map">
      <svg [attr.viewBox]="'0 0 ' + size + ' ' + size" role="img" [attr.aria-label]="'Plan view of the ' + scenario().procedure.title + ' approach'">
        <rect width="600" height="600" class="map-paper" />

        @for (leg of legs(); track $index) {
          <polyline [attr.points]="leg.points" [class]="leg.extended ? 'map-route map-route-extended' : 'map-route'" />
        }
        <line [attr.x1]="runway().a.x" [attr.y1]="runway().a.y" [attr.x2]="runway().b.x" [attr.y2]="runway().b.y" class="map-runway" />

        @if (navaid(); as n) {
          <g [attr.transform]="'translate(' + n.x + ' ' + n.y + ')'">
            @if (n.kind === 'NDB') {
              <circle r="11" class="map-ndb" />
              <circle r="6.5" class="map-ndb" />
            } @else {
              <path d="M -10 0 L -5 -8.7 L 5 -8.7 L 10 0 L 5 8.7 L -5 8.7 Z" class="map-vor" />
            }
            <circle r="2.2" class="map-navaid-dot" />
            @if (n.label) {
              <text x="14" y="-12" class="map-label map-label-ink map-label-strong">{{ n.label }}</text>
            }
          </g>
        }

        @for (fix of fixes(); track fix.ident) {
          @if (fix.symbol === 'faf') {
            <path d="M 0 -10 L 3 -3 L 10 0 L 3 3 L 0 10 L -3 3 L -10 0 L -3 -3 Z" class="map-fix" [attr.transform]="'translate(' + fix.x + ' ' + fix.y + ')'" />
          } @else if (fix.symbol === 'waypoint') {
            <path d="M 0 -8 L 7 5 L -7 5 Z" class="map-fix map-fix-open" [attr.transform]="'translate(' + fix.x + ' ' + fix.y + ')'" />
          }
          <text [attr.x]="fix.lx" [attr.y]="fix.ly - 8" [attr.text-anchor]="fix.anchor" class="map-label map-label-ink map-label-strong">{{ fix.ident }}</text>
          <text [attr.x]="fix.lx" [attr.y]="fix.ly + 9" [attr.text-anchor]="fix.anchor" class="map-label map-label-ink">{{ fix.note }}</text>
        }

        @for (seg of trackSegments(); track $index) {
          <polyline [attr.points]="seg.points" [class]="'map-track map-track-' + seg.kind" />
        }

        @if (aircraft(); as ac) {
          <g [attr.transform]="'translate(' + ac.x + ' ' + ac.y + ') rotate(' + ac.heading + ')'">
            <path d="M 0 -12 L 2.5 -4 L 12 3 L 12 6 L 2.5 3 L 1.8 9 L 5 12 L 5 13.5 L 0 12 L -5 13.5 L -5 12 L -1.8 9 L -2.5 3 L -12 6 L -12 3 L -2.5 -4 Z" class="map-aircraft" />
          </g>
        }

        <g transform="translate(540 62)">
          <circle r="30" class="map-wind-dial" />
          @if (scenario().weather.windKt > 0) {
            <g [attr.transform]="'rotate(' + (scenario().weather.windDir + 180) + ')'">
              <path d="M 0 22 V -16 M 0 -24 l -6 11 h 12 z" class="map-wind-arrow" />
            </g>
          }
          <text y="46" class="map-label map-label-centre">{{ windText() }}</text>
        </g>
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
        <button type="button" class="btn btn-paper" (click)="zoom(1)" [disabled]="zoomIndex() === lastZoom" aria-label="Zoom in">+</button>
        <button type="button" class="btn btn-paper" (click)="zoom(-1)" [disabled]="zoomIndex() === 0" aria-label="Zoom out">−</button>
        @if (aircraftState()) {
          <button type="button" class="btn btn-paper" [class.active]="follow()" (click)="follow.set(!follow())" [attr.aria-pressed]="follow()">
            Follow aircraft
          </button>
        }
      </div>
    </div>

    <div class="hold-map approach-profile">
      <svg [attr.viewBox]="'0 0 ' + profileW + ' ' + profileH" role="img" aria-label="Profile: altitude against distance to the missed approach point">
        <rect [attr.width]="profileW" [attr.height]="profileH" class="map-paper" />
        <rect [attr.x]="profile().left" [attr.y]="profile().top" [attr.width]="profile().width" [attr.height]="profile().cloudHeight" class="profile-cloud" />
        <text [attr.x]="profile().left + 6" [attr.y]="profile().cloudBase - 9" class="map-label">Cloud base {{ profile().cloudBaseFt }} ft</text>

        @for (tick of profile().altTicks; track tick.ft) {
          <line [attr.x1]="profile().left" [attr.x2]="profile().right" [attr.y1]="tick.y" [attr.y2]="tick.y" class="profile-grid" />
          <text [attr.x]="profile().left - 6" [attr.y]="tick.y" text-anchor="end" class="map-label">{{ tick.ft }}</text>
        }
        @for (fix of profile().fixes; track fix.ident) {
          <line [attr.x1]="fix.x" [attr.x2]="fix.x" [attr.y1]="profile().top" [attr.y2]="profile().bottom" class="profile-grid" />
          <text [attr.x]="fix.x" [attr.y]="profile().bottom + 13" [attr.text-anchor]="fix.anchor" class="map-label map-label-ink">{{ fix.ident }}</text>
          <text [attr.x]="fix.x" [attr.y]="profile().bottom + 32" [attr.text-anchor]="fix.anchor" class="map-ring-label">{{ fix.nm }}</text>
        }

        @if (profile().glidepath; as gp) {
          <line [attr.x1]="gp.a.x" [attr.y1]="gp.a.y" [attr.x2]="gp.b.x" [attr.y2]="gp.b.y" class="profile-glidepath" />
        }
        @for (floor of profile().floors; track $index) {
          <line [attr.x1]="floor.a.x" [attr.y1]="floor.a.y" [attr.x2]="floor.b.x" [attr.y2]="floor.b.y" class="profile-floor" />
        }
        <line [attr.x1]="profile().minimums.a.x" [attr.y1]="profile().minimums.a.y" [attr.x2]="profile().minimums.b.x" [attr.y2]="profile().minimums.b.y" class="profile-minimums" />
        <text [attr.x]="profile().minimums.a.x + 4" [attr.y]="profile().minimums.a.y - 9" class="map-label map-label-minimums">{{ scenario().minimums.kind }} {{ profile().minimumsFt }}</text>
        <rect [attr.x]="profile().left" [attr.y]="profile().ground" [attr.width]="profile().width" [attr.height]="profile().bottom - profile().ground" class="profile-ground" />

        @for (seg of profileTrack(); track $index) {
          <polyline [attr.points]="seg.points" [class]="'map-track map-track-' + seg.kind" />
        }
        @if (profileAircraft(); as p) {
          <circle [attr.cx]="p.x" [attr.cy]="p.y" r="4.5" class="map-aircraft" />
        }
      </svg>
    </div>
  `,
})
export class ApproachMap {
  readonly scenario = input.required<ApproachScenario>();
  /** Track as [xNm, yNm, altitudeFt, phaseIndex, distanceToGoNm]. */
  readonly track = input<number[][]>([]);
  /** Live aircraft position, or null when replaying. */
  readonly aircraftState = input<{ x: number; y: number; heading: number; altFt: number; distanceToGoNm: number } | null>(null);
  /** Minimums to draw on the profile; the scenario's own when left out. */
  readonly minimumsFt = input<number | null>(null);

  protected readonly size = SIZE;
  protected readonly profileW = PROFILE_W;
  protected readonly profileH = PROFILE_H;
  protected readonly lastZoom = ZOOMS.length - 1;
  protected readonly follow = signal(false);
  protected readonly zoomIndex = signal(0);

  /** Everything the chart must show when not zoomed in. */
  private readonly frame = computed(() => {
    const s = this.scenario();
    const all: Vec[] = [{ x: s.start.x, y: s.start.y }, { x: 0, y: 0 }, this.runwayEnd()];
    for (const leg of s.route) all.push(...leg.path);
    // A replay of a flight that wandered still fits.
    if (!this.aircraftState()) for (const p of this.track()) all.push({ x: p[0], y: p[1] });
    const xs = all.map((p) => p.x);
    const ys = all.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const span = Math.max(maxX - minX, maxY - minY, 4);
    return { centre: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, scale: (SIZE - 2 * MARGIN) / span };
  });

  private readonly scale = computed(() => this.frame().scale * ZOOMS[this.zoomIndex()]);

  private readonly centre = computed<Vec>(() => {
    const ac = this.aircraftState();
    if (ac && (this.follow() || this.zoomIndex() > 0)) return { x: ac.x, y: ac.y };
    // Zoomed in on a replay, the runway end of the approach is the part worth seeing.
    if (!ac && this.zoomIndex() > 0) return { x: 0, y: 0 };
    return this.frame().centre;
  });

  private project(p: Vec): Px {
    const c = this.centre();
    const k = this.scale();
    return { x: round(HALF + (p.x - c.x) * k), y: round(HALF - (p.y - c.y) * k) };
  }

  private runwayEnd(): Vec {
    const r = this.scenario().procedure.runway;
    return vecFromBearing(r.bearing, r.lengthFt / FT_PER_NM);
  }

  protected readonly runway = computed(() => ({ a: this.project({ x: 0, y: 0 }), b: this.project(this.runwayEnd()) }));

  protected readonly legs = computed(() => {
    const s = this.scenario();
    return s.route.map((_, i) => ({
      points: points(legPath(s, i).map((p) => this.project(p))),
      // The first leg is a direct-to or the extended final course, not part of the published route.
      extended: i === 0,
    }));
  });

  protected readonly fixes = computed(() => {
    const s = this.scenario();
    return s.route.map((leg, i) => {
      const p = this.project(leg.fix);
      // Labels sit to one side of the route, square to the direction flown.
      const path = legPath(s, i);
      const along = bearingTo(path[path.length - 2], path[path.length - 1]);
      const side = (along + 90) * DEG;
      const dx = Math.sin(side);
      const lx = round(p.x + dx * 18);
      const ly = round(p.y - Math.cos(side) * 18);
      const isRunway = leg.fix.kind === 'runway';
      const isNavaid = leg.fix.kind === 'vor' || leg.fix.kind === 'ndb';
      return {
        ...p,
        ident: leg.fix.ident,
        note: leg.minAltFt !== null ? `${leg.minAltFt}` : leg.fix.role === 'MAP' ? 'MAP' : '',
        symbol: isRunway || isNavaid ? 'none' : leg.fix.role === 'FAF' ? 'faf' : 'waypoint',
        lx,
        ly,
        anchor: dx < -0.3 ? 'end' : dx > 0.3 ? 'start' : 'middle',
      };
    });
  });

  protected readonly navaid = computed(() => {
    const n = this.scenario().procedure.navaid;
    if (!n || n.kind === 'LOC') return null;
    // When the navaid is also a fix of the route, the fix label already names it.
    const isFix = this.scenario().route.some((leg) => distance(leg.fix, n) < 0.05);
    return { ...this.project(n), kind: n.kind, label: isFix ? '' : `${n.ident} ${n.frequency}` };
  });

  protected readonly trackSegments = computed(() => this.segments((p) => this.project({ x: p[0], y: p[1] })));

  protected readonly aircraft = computed(() => {
    const ac = this.aircraftState();
    return ac ? { ...this.project(ac), heading: round(ac.heading) } : null;
  });

  protected readonly windText = computed(() => {
    const w = this.scenario().weather;
    return w.windKt === 0 ? 'Wind calm' : `${bearing3(w.windDir)}° at ${w.windKt} kt`;
  });

  protected readonly scaleBar = computed(() => {
    const k = this.scale();
    const nm = [10, 5, 2, 1, 0.5].find((n) => n * k <= 130) ?? 0.5;
    return { nm, px: round(nm * k) };
  });

  protected zoom(step: number): void {
    this.zoomIndex.update((i) => Math.max(0, Math.min(this.lastZoom, i + step)));
  }

  // ---- Profile ---------------------------------------------------------------------

  /** Distance to go at each fix of the route, and where each leg begins. */
  private readonly stations = computed(() => {
    const s = this.scenario();
    const lengths = s.route.map((_, i) => pathLength(legPath(s, i)));
    const out: { leg: ApproachLeg; from: number; to: number }[] = [];
    let to = 0;
    for (let i = s.route.length - 1; i >= 0; i--) {
      out.unshift({ leg: s.route[i], from: to + lengths[i], to });
      to += lengths[i];
    }
    // The vectors leg is drawn longer than it is flown; start the profile at the aircraft.
    if (s.startMode === 'vectors') out[0].from = out[0].to + Math.min(lengths[0], distance(s.start, s.route[0].fix) + 0.5);
    return out;
  });

  protected readonly profile = computed(() => {
    const s = this.scenario();
    const stations = this.stations();
    const elevation = s.procedure.runway.elevationFt;
    const flown = this.track();
    const minimumsFt = this.minimumsFt() ?? s.minimums.altitudeFt;
    const farthest = Math.max(stations[0].from, ...flown.map((p) => p[4]));
    const top = Math.ceil((Math.max(s.start.altitudeFt, ...flown.map((p) => p[2])) + 250) / 500) * 500;
    const base = Math.floor((elevation - 100) / 100) * 100;

    const left = PROFILE_LEFT;
    const right = PROFILE_W - PROFILE_RIGHT;
    const yTop = PROFILE_TOP;
    const yBottom = PROFILE_H - PROFILE_BOTTOM;
    const x = (toGo: number) => round(right - (Math.max(toGo, 0) / farthest) * (right - left));
    const y = (ft: number) => round(yBottom - ((Math.min(Math.max(ft, base), top) - base) / (top - base)) * (yBottom - yTop));

    const faf = stations[fafIndex(s.route)];
    const cloudBaseFt = elevation + s.weather.ceilingFt;
    const step = top - base > 4000 ? 2000 : top - base > 2000 ? 1000 : 500;
    const altTicks: { ft: number; y: number }[] = [];
    for (let ft = Math.ceil(base / step) * step; ft <= top; ft += step) altTicks.push({ ft, y: y(ft) });

    const mapLeg = stations[stations.length - 1];
    const gpTop = glidepathAltitude(s, faf.to);
    return {
      toX: x,
      toY: y,
      left,
      right,
      top: yTop,
      bottom: yBottom,
      width: right - left,
      ground: y(elevation),
      cloudBase: y(cloudBaseFt),
      cloudHeight: Math.max(0, y(cloudBaseFt) - yTop),
      cloudBaseFt,
      minimumsFt: Math.round(minimumsFt),
      altTicks,
      fixes: stations.map((st, i) => ({
        ident: st.leg.fix.ident,
        nm: st.to > 0.05 ? `${st.to.toFixed(1)} NM` : '',
        x: x(st.to),
        anchor: i === stations.length - 1 ? 'end' : 'middle',
      })),
      floors: stations
        .filter((st) => st.leg.minAltFt !== null && st.leg.fix.role !== 'MAP')
        .map((st) => ({ a: { x: x(st.from), y: y(st.leg.minAltFt!) }, b: { x: x(st.to), y: y(st.leg.minAltFt!) } })),
      minimums: { a: { x: x(mapLeg.from), y: y(minimumsFt) }, b: { x: x(0), y: y(minimumsFt) } },
      glidepath: gpTop === null ? null : { a: { x: x(faf.to), y: y(gpTop) }, b: { x: x(0), y: y(glidepathAltitude(s, 0)!) } },
    };
  });

  protected readonly profileTrack = computed(() => {
    const { toX, toY } = this.profile();
    return this.segments((p) => ({ x: toX(p[4]), y: toY(p[2]) }));
  });

  protected readonly profileAircraft = computed(() => {
    const ac = this.aircraftState();
    const { toX, toY } = this.profile();
    return ac ? { x: toX(ac.distanceToGoNm), y: toY(ac.altFt) } : null;
  });

  /** Splits the track into runs of one phase, each drawn in its own colour. */
  private segments(place: (p: number[]) => Px): { kind: string; points: string }[] {
    const out: { kind: string; points: string }[] = [];
    let kind = '';
    let run: Px[] = [];
    for (const p of this.track()) {
      const k = TRACK_KINDS[p[3]] ?? 'initial';
      const at = place(p);
      if (k !== kind) {
        const joint = run[run.length - 1];
        if (run.length > 1) out.push({ kind, points: points(run) });
        run = joint ? [joint] : [];
        kind = k;
      }
      run.push(at);
    }
    if (run.length > 1) out.push({ kind, points: points(run) });
    return out;
  }
}
