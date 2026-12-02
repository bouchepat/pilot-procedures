import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { label, range, tick } from './gauge-geometry';

@Component({
  selector: 'app-altimeter',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="gauge" viewBox="0 0 200 200" role="img" [attr.aria-label]="'Altimeter ' + rounded() + ' feet, set to ' + baro().toFixed(2)">
      <circle cx="100" cy="100" r="99" class="g-bezel" />
      <circle cx="100" cy="100" r="91" class="g-face" />
      @for (t of ticks; track $index) {
        <line [attr.x1]="t.x1" [attr.y1]="t.y1" [attr.x2]="t.x2" [attr.y2]="t.y2" [class]="t.major ? 'g-tick g-tick-major' : 'g-tick'" />
      }
      @for (l of labels; track l.text) {
        <text [attr.x]="l.x" [attr.y]="l.y" class="g-num g-num-lg">{{ l.text }}</text>
      }
      <text x="100" y="58" class="g-caption">ALT</text>
      <text x="76" y="80" class="g-caption g-caption-sm">100 FT</text>
      <!-- Kollsman window -->
      <rect x="121" y="90" width="42" height="20" rx="2" class="g-window" />
      <text x="142" y="100.5" class="g-window-text">{{ baro().toFixed(2) }}</text>
      <!-- Ten-thousands, thousands, then hundreds on top. -->
      <g [attr.transform]="tenThousands()">
        <path d="M 100 100 L 99 20 L 94 12 L 106 12 L 101 20 Z" class="g-needle g-needle-thin" />
      </g>
      <g [attr.transform]="thousands()">
        <path d="M 100 112 L 94 96 L 100 48 L 106 96 Z" class="g-needle" />
      </g>
      <g [attr.transform]="hundreds()">
        <path d="M 100 20 L 97 100 L 100 116 L 103 100 Z" class="g-needle" />
      </g>
      <circle cx="100" cy="100" r="6" class="g-hub" />
    </svg>
  `,
})
export class Altimeter {
  /** Altitude to display, in feet. */
  readonly altitude = input.required<number>();
  /** Altimeter setting shown in the Kollsman window, inHg. */
  readonly baro = input.required<number>();

  protected readonly rounded = computed(() => Math.round(this.altitude() / 10) * 10);
  protected readonly hundreds = computed(() => `rotate(${(((this.altitude() % 1000) / 1000) * 360).toFixed(2)} 100 100)`);
  protected readonly thousands = computed(() => `rotate(${(((this.altitude() % 10000) / 10000) * 360).toFixed(2)} 100 100)`);
  protected readonly tenThousands = computed(() => `rotate(${((this.altitude() / 100000) * 360).toFixed(2)} 100 100)`);

  protected readonly ticks = range(0, 49, 1).map((i) => tick(i * 7.2, 88, i % 5 === 0 ? 11 : 6, i % 5 === 0));
  protected readonly labels = range(0, 9, 1).map((n) => label(n * 36, 66, String(n)));
}
