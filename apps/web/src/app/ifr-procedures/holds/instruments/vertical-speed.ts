import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { label, range, tick } from './gauge-geometry';

const MAX = 2000;
/** Zero sits at 9 o'clock; a climb swings the needle up and over toward 3 o'clock. */
function angleFor(fpm: number): number {
  return 270 + (Math.max(-MAX, Math.min(MAX, fpm)) / MAX) * 172;
}

@Component({
  selector: 'app-vertical-speed',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="gauge" viewBox="0 0 200 200" role="img" [attr.aria-label]="'Vertical speed ' + rounded() + ' feet per minute'">
      <circle cx="100" cy="100" r="99" class="g-bezel" />
      <circle cx="100" cy="100" r="91" class="g-face" />
      @for (t of ticks; track $index) {
        <line [attr.x1]="t.x1" [attr.y1]="t.y1" [attr.x2]="t.x2" [attr.y2]="t.y2" [class]="t.major ? 'g-tick g-tick-major' : 'g-tick'" />
      }
      @for (l of labels; track $index) {
        <text [attr.x]="l.x" [attr.y]="l.y" class="g-num">{{ l.text }}</text>
      }
      <text x="112" y="80" class="g-caption">VERTICAL SPEED</text>
      <text x="112" y="124" class="g-caption g-caption-sm">100 FT PER MIN</text>
      <text x="62" y="84" class="g-caption g-caption-sm">UP</text>
      <text x="62" y="118" class="g-caption g-caption-sm">DN</text>
      <g [attr.transform]="needle()">
        <path d="M 100 20 L 97 100 L 100 114 L 103 100 Z" class="g-needle" />
      </g>
      <circle cx="100" cy="100" r="7" class="g-hub" />
    </svg>
  `,
})
export class VerticalSpeedIndicator {
  readonly fpm = input.required<number>();

  protected readonly rounded = computed(() => Math.round(this.fpm() / 50) * 50);
  protected readonly needle = computed(() => `rotate(${angleFor(this.fpm()).toFixed(2)} 100 100)`);

  protected readonly ticks = range(-MAX, MAX, 100).map((v) => tick(angleFor(v), 88, v % 500 === 0 ? 11 : 6, v % 500 === 0));
  protected readonly labels = range(-MAX, MAX, 500)
    // +2000 and -2000 land on the same spot; draw it once.
    .filter((v) => v !== -MAX)
    .map((v) => label(angleFor(v), 66, String(Math.abs(v) / 100)));
}
