import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { arc, label, range, tick } from './gauge-geometry';

const MIN = 40;
const MAX = 180;

/** Dial angle for an airspeed: 40 kt at 20 degrees round to 180 kt at 340. */
function angleFor(kt: number): number {
  return 20 + ((Math.min(MAX, Math.max(MIN, kt)) - MIN) / (MAX - MIN)) * 320;
}

@Component({
  selector: 'app-airspeed',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="gauge" viewBox="0 0 200 200" role="img" [attr.aria-label]="'Airspeed ' + rounded() + ' knots'">
      <circle cx="100" cy="100" r="99" class="g-bezel" />
      <circle cx="100" cy="100" r="91" class="g-face" />
      <path [attr.d]="whiteArc" class="g-arc g-arc-white" />
      <path [attr.d]="greenArc" class="g-arc g-arc-green" />
      <path [attr.d]="yellowArc" class="g-arc g-arc-yellow" />
      <line [attr.x1]="redLine.x1" [attr.y1]="redLine.y1" [attr.x2]="redLine.x2" [attr.y2]="redLine.y2" class="g-redline" />
      @for (t of ticks; track $index) {
        <line [attr.x1]="t.x1" [attr.y1]="t.y1" [attr.x2]="t.x2" [attr.y2]="t.y2" [class]="t.major ? 'g-tick g-tick-major' : 'g-tick'" />
      }
      @for (l of labels; track l.text) {
        <text [attr.x]="l.x" [attr.y]="l.y" class="g-num">{{ l.text }}</text>
      }
      <text x="100" y="72" class="g-caption">AIRSPEED</text>
      <text x="100" y="138" class="g-caption">KNOTS</text>
      @if (bug() !== null) {
        <path d="M 100 9 l -5 -7 h 10 z" class="g-bug" [attr.transform]="bugTransform()" />
      }
      <g [attr.transform]="needle()">
        <path d="M 100 22 L 96.5 100 L 100 112 L 103.5 100 Z" class="g-needle" />
      </g>
      <circle cx="100" cy="100" r="7" class="g-hub" />
    </svg>
  `,
})
export class AirspeedIndicator {
  readonly ias = input.required<number>();
  /** Target speed marker, or null for none. */
  readonly bug = input<number | null>(null);

  protected readonly rounded = computed(() => Math.round(this.ias()));
  protected readonly needle = computed(() => `rotate(${angleFor(this.ias()).toFixed(2)} 100 100)`);
  protected readonly bugTransform = computed(() => `rotate(${angleFor(this.bug() ?? MIN).toFixed(2)} 100 100)`);

  protected readonly ticks = range(MIN, MAX, 5).map((kt) => tick(angleFor(kt), 88, kt % 10 === 0 ? 11 : 6, kt % 20 === 0));
  protected readonly labels = range(MIN, MAX, 20).map((kt) => label(angleFor(kt), 64, String(kt)));
  // Flap range, normal operating range, caution range and never-exceed speed.
  protected readonly whiteArc = arc(angleFor(45), angleFor(85), 82);
  protected readonly greenArc = arc(angleFor(50), angleFor(128), 87);
  protected readonly yellowArc = arc(angleFor(128), angleFor(162), 87);
  protected readonly redLine = tick(angleFor(162), 91, 13);
}
