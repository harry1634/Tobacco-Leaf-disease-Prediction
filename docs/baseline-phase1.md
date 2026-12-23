# Phase 1 Baseline (locked before development)

- Date (local): 2026-05-08
- Branch: `main`
- Baseline commit: `cc85936d84fbdc67d0fd2872d61dc4a9cdf26bac` ("Update dataset scripts and local serve app")
- Rollback tag (local): `pre-dev-baseline` -> `cc85936d84fbdc67d0fd2872d61dc4a9cdf26bac` (local only, NOT pushed)

## Safety / workspace
- `git status`: clean at baseline start; only this report file added.
- No tracked secrets found (`.env`, `.env.local`, service-account key patterns not tracked).
- `.gitignore` covers: `node_modules/`, `.env*` (keeps `.env.example`), `*serviceAccount*.json`, `*service-account*.json`, `ml/.venv/`, `ml/data/raw|processed|outputs` model binaries as configured.
- No app/model/data source code changes made. No push performed. No new tech stack added.

## Environment (observed)
- OS: Windows (win32)
- Node: v24.22.0
- npm: 11.19.1
- System Python: 3.11.9
- ML venv Python: 3.12.9 (`ml/.venv`)

## Web checks (web/)
| Check | Result |
|---|---|
| `npx tsc --noEmit` | PASS |
| `npm run lint` | PASS |
| `npm run build` | PASS (Next.js 16.4.3 build completed) |

## ML checks (ml/)
| Check | Result |
|---|---|
| `ml/.venv` present | YES (Python 3.12.9) |
| Venv deps restored from existing `ml/requirements.txt` (same stack) | DONE (torch/torchvision CPU + requirements) |
| `python -m pytest tests -q` | PASS (`26 passed, 3 warnings in 48.96s`) |
| Training runs | NOT RUN (slow/costly; baseline only) |

## API/ONNX smoke (local, safe)
| Check | Result |
|---|---|
| ONNX artifact load/run (`web/api/_model/model.onnx` + `classes.json`) | PASS (16 classes, imgSize 224, temp 0.55, prob sum 1.0) |
| `web/api/predict.py` FastAPI TestClient (real ONNX, in-memory image) | PASS: GET `/api/predict` and `/` return health; POST returns `{label,confidence,top[3],modelVersion}` with valid ranges/order; bad type=415, empty=400, unreadable=400, >4MB=413 |

## Firestore rules tests
- NOT RUN: Java not installed on this machine. No Java added (per project constraint).

## Truth table (verified / honest)
| Item | Status | Evidence / note |
|---|---|---|
| Deployed model artifact | Present | `web/api/_model/model.onnx` + `classes.json` (`final_all-mobilenet_v2-224px-tta4`, 16 classes, 224px, temp 0.55). |
| Deployed model held-out score | NOT MEASURED | Model trained on all photos (train+val+test); no honest held-out score for deployed model. |
| Centralised baseline (held-out) | Reported in repo | README: 84.1% acc / macro-F1 0.729 on 138 held-out photos (small test; 4 classes have 1 test image). `centralised_224/result.json` shows best val macro-F1 0.8403. Treat as recipe estimate. |
| FL A-D single-seed results | Present (local outputs) | `ml/outputs/*-full-s42/` + `comparison.json` (seed 42). A 81.9%, B 84.8%, C 80.4%, D 81.9%; uplink 729.1MB (A/B) vs 154.6/154.5MB (C/D). |
| FL multi-seed proof | NOT DONE | Single seed only; not proof. |
| FL results in Firestore/dashboard | NOT IMPORTED | Dashboard/experiments/results pages will appear empty until import. Dry-run confirms A-D full-s42 ready. |
| ONNX web API | Code/artifact present + local smoke PASS | Vercel end-to-end behavior not verified. |
| Local PyTorch serve | Code present | Not runtime-verified (needs local model.pt training output; not present). |
| Outside-photo reliability | RISK | README notes 3 informal outside-photo checks were wrong; dataset small/imbalanced. |

## Main risks (carry to next phase)
1. Diagnosis can be confidently wrong on real/outside photos; deployed model has no honest held-out score.
2. FL claims are single-seed and not shown in dashboard.
3. Vercel ONNX inference path not verified end-to-end.
4. Rules tests/import-emulator test not run (Java absent); avoid touching rules until emulator tests can run.

## Go / No-Go
- Web baseline: GO.
- ML baseline: GO (pytest 26 passed).
- ONNX API local contract: GO (smoke passed).
- Next safe step: import A-D results to Firestore emulator first (requires Java, deferred per user) OR real Firebase import only with explicit confirmation + service-account key path + UID (dry-run first). No push. No new tech stack.
