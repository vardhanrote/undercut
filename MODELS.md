# Vision models

Every model shipped in `apps/web/public/models/`. Never edit an `.onnx` by hand: retrain with the
`train-vision` skill (`tools/vision-py/README.md`).

| Model | Version | Task | Dataset | Base weights (licence) | mAP@50 (synthetic test) | mAP@50 (real) | Size | fps on the owner's laptop | Date |
|---|---|---|---|---|---|---|---|---|---|
| `car-det` | 1 | Car boxes, 1 class | `synth-v1`: 4,000 frames rendered by UNDERCUT (Monza, Bahrain; day, golden hour, night; chase, T-cam, cockpit, nose, rear views) | YOLO11n, COCO (AGPL-3.0) | 0.770 (mAP@50-95 0.563) | n/a | 10.5 MB (fp32) | 6.9 Hz (145 ms, WASM, 2 threads); 5.3 Hz (189 ms, 1 thread). Browser bench: 74% recall, 86% precision at IoU 0.5 | 31 Dec 2026 |
| `track-seg` | 1 | Track / kerb / run-off / grass | same frames, class masks | YOLO11n-seg, COCO (AGPL-3.0) | mask 0.739 (box 0.779, mask mAP@50-95 0.487) | n/a | 11.5 MB (fp32) | 4.7 Hz (213 ms, WASM, 2 threads); 3.6 Hz (276 ms, 1 thread) | 31 Dec 2026 |

**Notes**
- Laptop: the owner's i3-5005U with HD 5500 (no WebGPU), measured with the dev bench at `/dev/vision` on 40 held-out test frames, model only (no game running alongside).
- We ship full precision. The 8-bit (dynamic quantisation) versions are a quarter of the size (2.9 MB and 3.2 MB) with the same accuracy, but they ran about 45% *slower* in browser WebAssembly (275 ms and 373 ms), so they stay in `tools/vision-py/runs/` only.
- **Real footage (Broadcast Lab, `/lab`):** car-det has never seen a real broadcast frame. Accuracy on real footage is not measured; expect missed cars and false boxes on real liveries, crowds and TV graphics. A fine-tune on real footage is a Week 10 option. The Lab runs the same model with 4 threads: about 155 ms a frame on the dev machine.
- Two threads need cross-origin isolation (COOP/COEP headers, sent on `/drive/*`). Both models together come to about 2.8 Hz, so the runner runs car-det on every frame and track-seg on every third.

**In the race** (`components/drive/SensorCams.tsx`, `lib/vision/`)
- The car has two sensor cameras, front and rear-facing. Both render at 320 x 160 and are stacked into one 320 x 320 input, so one car-det run covers both views.
- Distance comes from box height with per-camera calibration (`lib/vision/sensors.ts`): measured against true positions on 31 Dec 2026, over 790 tracked boxes at Monza.
- First in-race run (autopilot, Monza, stepped sim):
  - car-det took 170 to 190 ms per frame.
  - Cameras saw a car on that side in 96% of looks where a real car was within 1 s.
  - Cars were named right 90% of the time (livery colour, one car per code).
  - Gap error was 0.16 s mean absolute.
- Real-time fps with vision on still has to be measured on the owner's laptop. The built-in browser pane is throttled to 1 fps when the app window is in the background, so it can't be used for this.
