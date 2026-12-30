# Vision models

Every model shipped in `apps/web/public/models/`. Never edit an `.onnx` by hand: retrain with the
`train-vision` skill (`tools/vision-py/README.md`).

| Model | Version | Task | Dataset | Base weights (licence) | mAP@50 (synthetic test) | mAP@50 (real) | Size | fps on the owner's laptop | Date |
|---|---|---|---|---|---|---|---|---|---|
| `car-det` | not trained yet | Car boxes, 1 class | `synth-v1`: 4,000 frames rendered by UNDERCUT (Monza, Bahrain; day, golden hour, night; chase, T-cam, cockpit, nose, rear views) | YOLO11n, COCO (AGPL-3.0) | | n/a | | | |
| `track-seg` | not trained yet | Track / kerb / run-off / grass | same frames, class masks | YOLO11n-seg, COCO (AGPL-3.0) | | n/a | | | |
