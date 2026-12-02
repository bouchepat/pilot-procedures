import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { tick } from './gauge-geometry';

/** Pixels the horizon moves per degree of pitch. */
const PX_PER_DEG = 2.4;

@Component({
  selector: 'app-attitude',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="gauge" viewBox="0 0 200 200" role="img"
      [attr.aria-label]="'Attitude: pitch ' + pitch().toFixed(0) + ', bank ' + bank().toFixed(0) + ' degrees'">
      <defs>
        <clipPath id="ai-window"><circle cx="100" cy="100" r="78" /></clipPath>
        <clipPath id="ai-outer"><circle cx="100" cy="100" r="91" /></clipPath>
      </defs>
      <circle cx="100" cy="100" r="99" class="g-bezel" />
      <!-- The outer ring carries the bank scale and rolls with the horizon. -->
      <g clip-path="url(#ai-outer)">
        <g [attr.transform]="roll()">
          <rect x="-100" y="-200" width="400" height="300" class="ai-sky" />
          <rect x="-100" y="100" width="400" height="300" class="ai-ground" />
          @for (t of bankTicks; track $index) {
            <line [attr.x1]="t.x1" [attr.y1]="t.y1" [attr.x2]="t.x2" [attr.y2]="t.y2" [class]="t.major ? 'ai-mark ai-mark-major' : 'ai-mark'" />
          }
          <path d="M 100 9 l -6 11 h 12 z" class="ai-mark-fill" />
        </g>
      </g>
      <!-- Inner sphere: rolls and slides with pitch. -->
      <g clip-path="url(#ai-window)">
        <g [attr.transform]="roll()">
          <g [attr.transform]="slide()">
            <rect x="-100" y="-300" width="400" height="400" class="ai-sky" />
            <rect x="-100" y="100" width="400" height="400" class="ai-ground" />
            <line x1="-100" y1="100" x2="300" y2="100" class="ai-horizon" />
            @for (bar of ladder; track bar.deg) {
              <line [attr.x1]="100 - bar.half" [attr.x2]="100 + bar.half" [attr.y1]="bar.y" [attr.y2]="bar.y" class="ai-ladder" />
              @if (bar.text) {
                <text [attr.x]="100 - bar.half - 9" [attr.y]="bar.y" class="ai-ladder-num">{{ bar.text }}</text>
                <text [attr.x]="100 + bar.half + 9" [attr.y]="bar.y" class="ai-ladder-num">{{ bar.text }}</text>
              }
            }
          </g>
        </g>
      </g>
      <circle cx="100" cy="100" r="78" class="ai-rim" />
      <!-- Fixed parts: bank pointer and the miniature aircraft. -->
      <path d="M 100 23 l -6 12 h 12 z" class="ai-pointer" />
      <path d="M 42 100 h 34 l 6 8" class="ai-wings" />
      <path d="M 158 100 h -34 l -6 8" class="ai-wings" />
      <circle cx="100" cy="100" r="3" class="ai-dot" />
    </svg>
  `,
})
export class AttitudeIndicator {
  readonly pitch = input.required<number>();
  readonly bank = input.required<number>();

  // The horizon appears to roll the opposite way to the aircraft.
  protected readonly roll = computed(() => `rotate(${(-this.bank()).toFixed(2)} 100 100)`);
  protected readonly slide = computed(() => `translate(0 ${(this.pitch() * PX_PER_DEG).toFixed(2)})`);

  protected readonly bankTicks = [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60].map((a) =>
    tick(a, 91, Math.abs(a) % 30 === 0 ? 13 : 8, Math.abs(a) % 30 === 0),
  );
  protected readonly ladder = [-20, -15, -10, -5, 5, 10, 15, 20].map((deg) => ({
    deg,
    y: 100 - deg * PX_PER_DEG,
    half: deg % 10 === 0 ? 20 : 10,
    text: deg % 10 === 0 ? String(Math.abs(deg)) : '',
  }));
}
