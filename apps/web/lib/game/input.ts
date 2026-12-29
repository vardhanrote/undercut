import { ENERGY_MODES, type Controls, type EnergyMode } from '@undercut/sim';

const THROTTLE = ['ArrowUp', 'KeyW'];
const BRAKE = ['ArrowDown', 'KeyS'];
const LEFT = ['ArrowLeft', 'KeyA'];
const RIGHT = ['ArrowRight', 'KeyD'];
const DRS = ['Space'];
const OVERTAKE = ['KeyE'];
const ERS_CYCLE = ['KeyQ'];
const DRIVE_KEYS = new Set([...THROTTLE, ...BRAKE, ...LEFT, ...RIGHT, ...DRS]);
const GAME_KEYS = new Set([...DRIVE_KEYS, ...OVERTAKE, ...ERS_CYCLE]);

/**
 * Keyboard to Controls. Digital keys are ramped so throttle and brake feel progressive;
 * steering smoothing happens inside the sim (it must, to stay deterministic).
 */
export class KeyboardInput {
  private down = new Set<string>();
  private throttle = 0;
  private brake = 0;
  private drsLatched = false;
  /** Energy mode chosen with Q (cycles deploy, balanced, harvest). */
  ersMode: EnergyMode = 'balanced';
  /** Fires once on the first drive key press (used to start the session). */
  onFirstInput: (() => void) | null = null;
  onKey: ((code: string) => void) | null = null;

  private readonly keydown = (e: KeyboardEvent) => {
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.down.add(e.code);
    if (DRS.includes(e.code)) this.drsLatched = true;
    if (ERS_CYCLE.includes(e.code)) {
      this.ersMode = ENERGY_MODES[(ENERGY_MODES.indexOf(this.ersMode) + 1) % ENERGY_MODES.length]!;
    }
    if (DRIVE_KEYS.has(e.code) && this.onFirstInput) {
      const cb = this.onFirstInput;
      this.onFirstInput = null;
      cb();
    }
    this.onKey?.(e.code);
  };

  private readonly keyup = (e: KeyboardEvent) => this.down.delete(e.code);
  private readonly blur = () => this.down.clear();

  attach() {
    window.addEventListener('keydown', this.keydown);
    window.addEventListener('keyup', this.keyup);
    window.addEventListener('blur', this.blur);
  }

  detach() {
    window.removeEventListener('keydown', this.keydown);
    window.removeEventListener('keyup', this.keyup);
    window.removeEventListener('blur', this.blur);
  }

  private any(keys: string[]) {
    return keys.some((k) => this.down.has(k));
  }

  /** Advance ramps by dt seconds and return the current controls. */
  sample(dt: number): Controls {
    const wantThrottle = this.any(THROTTLE) ? 1 : 0;
    const wantBrake = this.any(BRAKE) ? 1 : 0;
    this.throttle += Math.sign(wantThrottle - this.throttle) * Math.min(Math.abs(wantThrottle - this.throttle), (wantThrottle ? 5 : 9) * dt);
    this.brake += Math.sign(wantBrake - this.brake) * Math.min(Math.abs(wantBrake - this.brake), (wantBrake ? 7 : 10) * dt);
    if (wantBrake) this.drsLatched = false; // braking closes DRS, like the real thing
    const steer = (this.any(LEFT) ? 1 : 0) - (this.any(RIGHT) ? 1 : 0);
    return { throttle: this.throttle, brake: this.brake, steer, drs: this.drsLatched, ersMode: this.ersMode, overtake: this.any(OVERTAKE) };
  }
}
