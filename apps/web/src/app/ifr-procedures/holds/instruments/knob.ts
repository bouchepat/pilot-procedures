import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/**
 * Stand-in for a panel knob: a readout with coarse and fine step buttons
 * either side.
 */
@Component({
  selector: 'app-knob',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="knob">
      <span class="knob-label">{{ label() }}</span>
      <div class="knob-row">
        <button type="button" class="knob-btn" (click)="turn.emit(-coarse())" [attr.aria-label]="label() + ' down ' + coarse()">«</button>
        <button type="button" class="knob-btn" (click)="turn.emit(-fine())" [attr.aria-label]="label() + ' down ' + fine()">‹</button>
        <output class="readout knob-value" [attr.aria-label]="label()">{{ value() }}</output>
        <button type="button" class="knob-btn" (click)="turn.emit(fine())" [attr.aria-label]="label() + ' up ' + fine()">›</button>
        <button type="button" class="knob-btn" (click)="turn.emit(coarse())" [attr.aria-label]="label() + ' up ' + coarse()">»</button>
      </div>
    </div>
  `,
})
export class Knob {
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly fine = input(1);
  readonly coarse = input(10);
  /** Emits the signed amount to change the value by. */
  readonly turn = output<number>();
}
