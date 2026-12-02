import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { tick } from './gauge-geometry';

/** Wing tilt that marks a standard-rate turn. */
const STANDARD_RATE_TILT = 20;

@Component({
  selector: 'app-turn-coordinator',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="gauge" viewBox="0 0 200 200" role="img" [attr.aria-label]="'Turn coordinator, ' + description()">
      <circle cx="100" cy="100" r="99" class="g-bezel" />
      <circle cx="100" cy="100" r="91" class="g-face" />
      @for (t of marks; track $index) {
        <line [attr.x1]="t.x1" [attr.y1]="t.y1" [attr.x2]="t.x2" [attr.y2]="t.y2" class="g-tick g-tick-heavy" />
      }
      <text x="38" y="132" class="g-num">L</text>
      <text x="162" y="132" class="g-num">R</text>
      <text x="100" y="52" class="g-caption">TURN COORDINATOR</text>
      <text x="100" y="176" class="g-caption g-caption-sm">2 MIN</text>
      <!-- Aircraft seen from behind; its wings tilt with the rate of turn. -->
      <g [attr.transform]="tilt()">
        <path d="M 32 100 H 86 M 114 100 H 168" class="tc-wings" />
        <path d="M 100 86 V 72 M 90 78 H 110" class="tc-tail" />
        <circle cx="100" cy="100" r="13" class="tc-body" />
      </g>
      <!-- Inclinometer -->
      <path d="M 58 146 Q 100 162 142 146" class="tc-tube" />
      <circle [attr.cx]="100 + ball() * 30" [attr.cy]="153 - 5 * ball() * ball()" r="7.5" class="tc-ball" />
      <path d="M 90 144 V 164 M 110 144 V 164" class="tc-cage" />
    </svg>
  `,
})
export class TurnCoordinator {
  /** Rate of turn in degrees per second, positive to the right. */
  readonly turnRate = input.required<number>();
  /** Ball displacement, -1 to 1. The model flies coordinated, so this stays near zero. */
  readonly ball = input(0);

  protected readonly tilt = computed(() => {
    const deg = Math.max(-38, Math.min(38, (this.turnRate() / 3) * STANDARD_RATE_TILT));
    return `rotate(${deg.toFixed(2)} 100 100)`;
  });
  protected readonly description = computed(() => {
    const rate = this.turnRate();
    if (Math.abs(rate) < 0.3) return 'wings level';
    return `${Math.abs(rate).toFixed(1)} degrees per second ${rate > 0 ? 'right' : 'left'}`;
  });

  // Level marks at the wing tips, and the standard-rate marks below them.
  protected readonly marks = [-90, 90, -90 - STANDARD_RATE_TILT, 90 + STANDARD_RATE_TILT].map((a) => tick(a, 90, 13));
}
