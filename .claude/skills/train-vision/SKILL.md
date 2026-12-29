---
name: train-vision
description: Use when creating, retraining or swapping an Undercut computer-vision model (car-det, track-seg, broadcast fine-tune) — synthetic data export, free-GPU training on Kaggle/Colab, ONNX export and in-browser benchmarking.
---

# Training an Undercut vision model

The owner's PC has no NVIDIA GPU. **Never train locally.** Training runs on Kaggle (free GPU quota) or Colab.

## Steps
1. **Export synthetic data**: `pnpm --filter @undercut/sim-headless export-frames -- --track <id> --frames 8000 --views chase,mirror --out tools/vision-py/datasets/<name>` (auto-labelled from ground truth; vary weather/time/livery/camera jitter).
2. **Real data (Broadcast Lab only)**: download a Roboflow Universe dataset manually; record its licence and URL in `MODELS.md`. Never scrape broadcast video.
3. **Zip + upload** the dataset to Kaggle as a private dataset; open `tools/vision-py/train_kaggle.ipynb`.
4. **Train** YOLO nano (`imgsz=320`). Keep a held-out test split; log mAP@50 (synthetic and real).
5. **Export**: `format=onnx, imgsz=320, simplify=True`, then INT8 dynamic quantisation. Target ≤ 6 MB.
6. **Benchmark in browser**: put the model in `apps/web/public/models/`, run `pnpm --filter web bench:vision` on the owner's laptop (WASM backend). Must hold ≥ 5 Hz perception with 60 fps render on "low".
7. **Update `MODELS.md`**: name, version, dataset, licence, mAP, fps, date. Bump the model version in `apps/web/lib/vision/manifest.ts`.

## Notes
- Ultralytics is AGPL-3.0 → the repo stays open source.
- If fps regresses, reduce input size or inference rate before touching the tracker.
