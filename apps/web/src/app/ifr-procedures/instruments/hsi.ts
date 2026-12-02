import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { label, range, tick } from './gauge-geometry';

/** TO and FROM are a VOR's; ON is a valid localizer or GPS course, which has neither. */
export type NavFlag = 'TO' | 'FROM' | 'ON' | 'OFF';

const CARD_LABELS: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
/** Pixels between deviation dots. Five dots is full scale (10 degrees). */
const DOT_SPACING = 9;

/**
 * Horizontal situation indicator: rotating compass card, course pointer
 * with deviation bar and TO/FROM arrow, heading bug, and a single bearing
 * pointer that works as an RMI needle (to the VOR) or ADF needle (to the NDB).
 * A glidepath scale appears on the right when the approach has one.
 */
@Component({
  selector: 'app-hsi',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="gauge" viewBox="0 0 200 200" role="img"
      [attr.aria-label]="'HSI: heading ' + round(heading()) + ', course ' + round(course()) + ', ' + flagText()">
      <circle cx="100" cy="100" r="99" class="g-bezel" />
      <circle cx="100" cy="100" r="91" class="g-face" />

      <g [attr.transform]="card()">
        @for (t of ticks; track $index) {
          <line [attr.x1]="t.x1" [attr.y1]="t.y1" [attr.x2]="t.x2" [attr.y2]="t.y2" [class]="t.major ? 'g-tick g-tick-major' : 'g-tick'" />
        }
        @for (l of labels; track l.text) {
          <text [attr.x]="l.x" [attr.y]="l.y" class="g-num hsi-num" [attr.transform]="'rotate(' + l.angle + ' ' + l.x + ' ' + l.y + ')'">{{ l.text }}</text>
        }

        <!-- Heading bug rides the rim of the card. -->
        <path d="M 91 9 h 18 v 8 h -5 l -4 -5 l -4 5 h -5 z" class="hsi-bug" [attr.transform]="rotate(headingBug())" />

        <!-- Bearing pointer to the station. -->
        @if (bearing() !== null) {
          <g [attr.transform]="rotate(bearing()!)" class="hsi-bearing">
            <path d="M 100 22 V 52 M 100 148 V 178" />
            <path d="M 100 20 l -6 11 h 12 z" class="hsi-bearing-head" />
          </g>
        }

        <!-- Course pointer, deviation scale and bar. -->
        <g [attr.transform]="rotate(course())">
          @for (x of dots; track x) {
            <circle [attr.cx]="x" cy="100" r="2" class="hsi-dot" />
          }
          <path d="M 100 30 V 62 M 100 138 V 172" class="hsi-course" />
          <path d="M 100 26 l -8 14 h 16 z" class="hsi-course-head" />
          @if (flag() === 'TO') {
            <path d="M 100 68 l -7 11 h 14 z" class="hsi-tofrom" />
          }
          @if (flag() === 'FROM') {
            <path d="M 100 132 l -7 -11 h 14 z" class="hsi-tofrom" />
          }
          @if (flag() !== 'OFF') {
            <line [attr.x1]="barX()" [attr.x2]="barX()" y1="64" y2="136" class="hsi-course hsi-bar" />
          }
        </g>
      </g>

      <!-- Fixed: lubber line, aircraft symbol, flags. -->
      <path d="M 100 4 l -6 -1 v 5 l 6 9 l 6 -9 v -5 z" class="hsi-lubber" />
      <path d="M 100 86 V 116 M 86 98 H 114 M 94 113 H 106" class="hsi-aircraft" />
      @if (flag() === 'OFF') {
        <rect x="124" y="118" width="30" height="14" rx="2" class="hsi-flag" />
        <text x="139" y="125.5" class="hsi-flag-text">NAV</text>
      }

      <!-- Glidepath: the pointer shows where the path is, so fly toward it. -->
      @if (glidepath() !== undefined) {
        <rect x="174" y="58" width="19" height="84" rx="3" class="hsi-gs-slot" />
        @for (y of gsDots; track y) {
          <circle cx="183.5" [attr.cy]="y" r="1.8" class="hsi-dot" />
        }
        <line x1="177" x2="190" y1="100" y2="100" class="hsi-gs-centre" />
        @if (glidepath() === null) {
          <rect x="175.5" y="93" width="16" height="14" rx="2" class="hsi-flag" />
          <text x="183.5" y="100.5" class="hsi-flag-text">GS</text>
        } @else {
          <path d="M 176 0 L 191 -6 V 6 Z" class="hsi-gs-pointer" [attr.transform]="'translate(0 ' + gsY() + ')'" />
        }
      }
    </svg>
  `,
})
export class Hsi {
  readonly heading = input.required<number>();
  /** Selected course (OBS). */
  readonly course = input.required<number>();
  readonly headingBug = input.required<number>();
  /** Course deviation, -1 to 1; positive puts the bar right of centre. */
  readonly deviation = input.required<number>();
  readonly flag = input.required<NavFlag>();
  /** Magnetic bearing to the station for the bearing pointer, or null to hide it. */
  readonly bearing = input<number | null>(null);

  /**
   * Glidepath deviation, -1 to 1; positive means the path is above the
   * aircraft. Null shows the flag, and leaving it out hides the scale.
   */
  readonly glidepath = input<number | null | undefined>(undefined);

  protected readonly gsDots = [-2, -1, 1, 2].map((n) => 100 + n * 17);
  protected readonly gsY = computed(() => 100 - (this.glidepath() ?? 0) * 34);
  protected readonly card = computed(() => `rotate(${(-this.heading()).toFixed(2)} 100 100)`);
  protected readonly barX = computed(() => 100 + this.deviation() * DOT_SPACING * 5);
  protected readonly flagText = computed(() => {
    const flag = this.flag();
    if (flag === 'OFF') return 'navigation flag showing';
    if (flag === 'ON') return `course ${Math.abs(this.deviation() * 5).toFixed(1)} dots ${this.deviation() >= 0 ? 'right' : 'left'}${this.gsText()}`;
    const dots = Math.abs(this.deviation() * 5).toFixed(1);
    return `${flag}, course ${dots} dots ${this.deviation() >= 0 ? 'right' : 'left'}`;
  });

  private gsText(): string {
    const g = this.glidepath();
    if (g === undefined) return '';
    if (g === null) return ', glidepath flag showing';
    return `, glidepath ${Math.abs(g * 2).toFixed(1)} dots ${g >= 0 ? 'above' : 'below'}`;
  }

  protected readonly ticks = range(0, 355, 5).map((a) => tick(a, 88, a % 10 === 0 ? 10 : 6, a % 30 === 0));
  protected readonly labels = range(0, 330, 30).map((a) => ({
    ...label(a, 68, CARD_LABELS[a] ?? String(a / 10)),
    angle: a,
  }));
  protected readonly dots = [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5].map((n) => 100 + n * DOT_SPACING);

  protected rotate(deg: number): string {
    return `rotate(${deg.toFixed(2)} 100 100)`;
  }

  protected round(deg: number): number {
    const d = Math.round(deg) % 360;
    return d === 0 ? 360 : d;
  }
}
