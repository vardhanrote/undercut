# Vision training (Week 6)

Two small models let the AI pit crew race on what the cameras see instead of the game's true data:

| Model | Job | Input |
|---|---|---|
| `car-det` | Boxes around every car in the chase, onboard and rear-facing views | 320 px |
| `track-seg` | Track / kerb / run-off / grass, for track-limit detection | 320 px |

Training data is rendered by the game itself, so every label is exact and free.

## 1. Export frames (on your PC)

1. `pnpm dev`
2. Open http://localhost:3000/dev/export?dataset=synth-v1&frames=4000 and press **Start export**
   (or add `&autostart=1` to the address). Keep the tab in front: a hidden tab renders slowly.
3. Frames land in `tools/vision-py/datasets/synth-v1/` (git-ignored): `images/` (JPEG),
   `labels/` (YOLO boxes), `masks/` (class mask, grey = class × 50), `meta/` (track, time, view).

About one frame per second, so 4,000 frames take about an hour. The same seed gives the same frames.

## 2. Zip it

From the repo root (don't use `Compress-Archive`: Windows PowerShell writes backslashes into the
zip's paths and Kaggle rejects the upload):

```powershell
python -c "import shutil; shutil.make_archive('tools/vision-py/datasets/synth-v1', 'zip', 'tools/vision-py/datasets', 'synth-v1')"
```

## 3. Kaggle (free GPU)

One-time setup:

1. Sign up at kaggle.com (free).
2. **Verify your phone number** (Settings → Phone verification). Kaggle only turns on GPUs and internet
   access for verified accounts.

Each training run:

1. **Upload the data:** Datasets → **New Dataset** → drop `synth-v1.zip` → title `undercut-synth-v1`
   → keep it **Private** → Create. Kaggle unzips it for you.
2. **Upload the notebook:** Code → **New Notebook** → File → **Import Notebook** → choose
   `tools/vision-py/train_kaggle.ipynb`.
3. In the notebook's right-hand panel:
   - **Add Input** → Your Datasets → `undercut-synth-v1`
   - Settings → **Accelerator: GPU T4 x2** (or P100)
   - Settings → **Internet: on** (needed to install Ultralytics and fetch the starter weights)
4. **Run All**. It takes about 1 to 1.5 hours of the free weekly GPU quota (30 h).
5. When it finishes: Output panel → download **`undercut-vision-models.zip`**.

## 4. Bring the models back

Unzip into `tools/vision-py/runs/synth-v1/` and tell Claude. It copies the full-precision
`*.fp32.onnx` files into `apps/web/public/models/` (the 8-bit ones are smaller but slower in browser
WebAssembly), records the scores in `MODELS.md`, and benchmarks them in the browser.
(`.onnx` files are protected from hand edits: retrain instead.)

## Licences

- Ultralytics YOLO and its pretrained weights: AGPL-3.0. This repo is AGPL-3.0, so that's compatible.
- Training images: rendered by UNDERCUT, no third-party data.
