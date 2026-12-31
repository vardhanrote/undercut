/**
 * The car's two sensor cameras, shared by the renderer (SensorCams) and the perception layer.
 * Both views are drawn one above the other into a single 320 x 320 image (front on top), which
 * is exactly the detector's input size: two cameras for the price of one inference.
 */

export const FRAME = 320;
export const VIEW_W = 320;
export const VIEW_H = 160;

export type SensorView = 'front' | 'rear';

export interface SensorRig {
  /** Eye position along the car (m, + forward) and height above the car's origin (m). */
  eye: [number, number];
  /** Point looked at, same frame. */
  look: [number, number];
  /** Vertical field of view (degrees). */
  fov: number;
  /**
   * Height (m) a rival's box stands for at this camera: the front camera sees a rear wing, the
   * rear one a nose and front wing. Calibrated against true distances on 31 Dec 2026 (790
   * tracked boxes at Monza; median true/estimated was 1.07 front, 0.88 rear at 1.0 m).
   */
  boxHeightM: number;
}

/** Front: just ahead of the nose tip, so the car itself is out of shot (like the nose camera). */
export const FRONT_RIG: SensorRig = { eye: [2.75, 0.62], look: [30, 0.45], fov: 62, boxHeightM: 1.07 };
/** Rear: behind the rear wing looking back, like the rear-facing training view. */
export const REAR_RIG: SensorRig = { eye: [-2.6, 1.05], look: [-30, 0.4], fov: 66, boxHeightM: 0.88 };

/**
 * Camera distance -> centre-to-centre distance (what timing gaps measure): add how far the
 * camera sits from our car's centre, plus half a rival's length (the cameras see its near end).
 */
export const HALF_CAR_M = 2.5;

/** How far the cameras can usefully see a car (beyond this boxes are a few pixels tall). */
export const SENSOR_RANGE_M = 120;
