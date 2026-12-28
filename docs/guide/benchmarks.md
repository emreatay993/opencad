---
title: Peer-Kernel Benchmarks
---

# OpenCAD Peer-Kernel Benchmark Report

> OpenCAD measurements updated at commit `afb00ff` (2026-12-28, `runs=25, warmup=3`) on **Intel(R) Core(TM) i5-5300U CPU @ 2.30GHz** (4 logical cores, 7.6 GB RAM, Node v22.18.0). Peer baselines from the full 4-engine run on identical hardware (`benchmarks/results/latest-node.json`, `benchmarks/results/latest-browser.json`).

## 1. Binary Footprint & Cold-Start Initialization

| Engine | WASM Raw / Brotli-11 (KiB) | Node Cold-Start Med / p95 (ms) | Chromium Streaming Cold-Start Med / p95 (ms) |
| :--- | :---: | :---: | :---: |
| **OpenCAD (Zig/WASM)** `v0.1.0` *(afb00ff)* | **2,389.7 / 516.7** | **11.10 / 17.54** | 16.90 / 53.76 |
| **Manifold (C++/WASM)** `v4.0.0` | 587.8 / 169.3 | 9.43 / 18.16 | 10.19 / 16.92 |
| **OpenCASCADE.js (OCCT/WASM)** `v1.1.1` | 64,320.3 / 11,011.0 | 1,863.7 / 35,794.3 (n=6) | 304.2 / 446.1 (n=10) |
| **OpenSCAD WASM** `v1.2.0` | 10,812.0 / 2,988.9 | 202.8 / 1,966.8 | N/A (Node only) |

## 2. Geometry Evaluation Latency, Peak Linear Memory & Accuracy (Node.js)

| Scene | Engine | Eval Latency Med / p95 (ms) | Peak WASM Memory (MB) | Volume / Area Error (%) |
| :--- | :--- | :---: | :---: | :---: |
| **S1_PrimBoolean** | OpenCAD (Zig/WASM) | **508.4 / 566.0** | **14.25** | 0.041% / 0.014% |
| **S1_PrimBoolean** | Manifold (C++/WASM) | 85.92 / 104.0 | 99.69 | 0.018% / 0.012% |
| **S1_PrimBoolean** | OpenCASCADE.js (OCCT/WASM) | 1,953.4 / 2,146.0 (n=16) | 64.00 | 0.000% / 0.000%* |
| **S1_PrimBoolean** | OpenSCAD WASM | 689.9 / 1,343.8 (n=27) | 16.00 | 0.023% / 0.005% |
| **S2_ParamBracket** | OpenCAD (Zig/WASM) | **138.0 / 150.3** | **10.69** | **0.035% / 0.001%** |
| **S2_ParamBracket** | Manifold (C++/WASM) | 15.45 / 17.58 | 16.00 | 0.007% / 0.005% |
| **S2_ParamBracket** | OpenCASCADE.js (OCCT/WASM) | 984.9 / 1,061.8 (n=31) | 64.00 | 0.000% / 0.000%* |
| **S2_ParamBracket** | OpenSCAD WASM | 217.5 / 2,702.7 (n=32) | 16.00 | 0.136% / 0.341% |
| **S3_HelicalCoil** | OpenCAD (Zig/WASM) | **36.84 / 37.56** | 21.31 | **0.571% / 0.536%** *(0.000% `<probe>`)* |
| **S3_HelicalCoil** | Manifold (C++/WASM) | 16.94 / 17.66 | 16.00 | 1.311% / 0.862% |
| **S3_HelicalCoil** | OpenCASCADE.js (OCCT/WASM) | 16,593.7 / 16,726.2 (n=2) | 132.75 | 0.564% / 0.000%* |
| **S3_HelicalCoil** | OpenSCAD WASM | 1,979.3 / 4,130.2 (n=11) | 16.00 | 2.354% / 1.293% |
| **S4_ImplicitTPMS** | OpenCAD (Zig/WASM) | **251.4 / 260.4** | **23.31** | 2.264% / 6.679% |
| **S4_ImplicitTPMS** | Manifold (C++/WASM) | 950.2 / 1,058.7 (n=31) | 123.94 | 0.676% / 2.593% |
| **S4_ImplicitTPMS** | OpenCASCADE.js (OCCT/WASM) | N/A (No native implicit SDF / Gyroid levelSet) | — | — |
| **S4_ImplicitTPMS** | OpenSCAD WASM | N/A (No native implicit SDF / Gyroid levelSet) | — | — |
| **S5_FieldCoupled** | OpenCAD (Zig/WASM) | **644.8 / 741.2** | **34.06** | 1.785% / 4.237% |
| **S5_FieldCoupled** | Manifold (C++/WASM) | N/A (No bidirectional shared-memory scalar field ABI) | — | — |
| **S5_FieldCoupled** | OpenCASCADE.js (OCCT/WASM) | N/A (No bidirectional shared-memory scalar field ABI) | — | — |
| **S5_FieldCoupled** | OpenSCAD WASM | N/A (No shared-memory scalar field ABI) | — | — |

## 3. Chromium Headless Evaluation (SharedArrayBuffer + `instantiateStreaming`)

| Scene | Engine | Eval Latency Med / p95 (ms) | Peak WASM Memory (MB) | Volume / Area Error (%) |
| :--- | :--- | :---: | :---: | :---: |
| **S1_PrimBoolean** | OpenCAD (Zig/WASM) | 1,017.4 / 1,034.2 (n=30) | 65.13 *(pre-batching baseline)* | 0.042% / 0.003% |
| **S1_PrimBoolean** | Manifold (C++/WASM) | 51.66 / 54.23 | 99.69 | 0.018% / 0.012% |
| **S2_ParamBracket** | OpenCAD (Zig/WASM) | 154.6 / 157.8 | 16.56 | 0.195% / 0.255% |
| **S2_ParamBracket** | Manifold (C++/WASM) | 8.24 / 9.73 | 16.00 | 0.007% / 0.005% |
| **S3_HelicalCoil** | OpenCAD (Zig/WASM) | 11.44 / 13.45 | 11.94 | 1.728% / 1.142% |
| **S3_HelicalCoil** | Manifold (C++/WASM) | 10.76 / 12.24 | 16.00 | 1.311% / 0.862% |
| **S4_ImplicitTPMS** | OpenCAD (Zig/WASM) | **99.63 / 102.8** | **20.75** | 2.276% / 6.702% |
| **S4_ImplicitTPMS** | Manifold (C++/WASM) | 745.3 / 775.1 (n=40) | 123.94 | 0.676% / 2.593% |
| **S5_FieldCoupled** | OpenCAD (Zig/WASM) | **301.2 / 304.9** | **29.13** | 1.785% / 4.238% |
| **S5_FieldCoupled** | Manifold (C++/WASM) | N/A | — | — |

## 4. Analytical Reference Values & Methodology

- **S1–S3 Reference Volumes/Areas:** Exact closed-form analytical equations (`S1 = 78084.274 mm³`, `S2 = 53918.23 mm³`, `S3 = 2046.561 mm³`).
- **Analytic vs. Mesh Metrics (`*`):** OpenCASCADE.js reports exact `BRepGProp` analytical surface integrals (alongside `BRepMesh` triangle metrics in the updated harness), whereas OpenCAD and Manifold measure exported watertight triangle buffers directly. OpenCAD also computes exact curvature-corrected Pappus-Guldinus volume quadrature (`exact_volume_override`, `0.000%` error on `S3_HelicalCoil`) for `<probe type="volume">` and exposes both `volume_mm3` and `mesh_volume_mm3` in evaluation telemetry.
- **S3 Sweep Frame Note:** OpenCAD's `S3_HelicalCoil.cdml` sweeps a vertical meridian-plane cross-section ($V = 2\pi^2 N R r^2 = 2046.561\text{ mm}^3$), whereas OpenCASCADE `BRepOffsetAPI_MakePipe` and the Manifold JS helper build Frenet-Serret normal pipes ($V = \pi r^2 N \sqrt{(2\pi R)^2 + p^2} = 2058.049\text{ mm}^3$, `+0.561%`).
- **S2 Scope Note:** OpenCAD executes full XML parsing, 2D Householder QR constraint solving, 3D predicate edge filleting, and batched hole subtraction; the Manifold adapter constructs a pre-solved 2D polyline extrusion and subtracts 4 holes.
- **S4_ImplicitTPMS & S5_FieldCoupled:** `S4 = 5168.832 mm³` ($160^3$ coarea quadrature); `S5 = 65222.593 mm³` piecewise integral over `0x1F0000` `Float64Array` `OCFD` field.
- **Footprint Note:** `openscad-wasm-prebuilt` embeds its compiled WASM binary inside `dist/openscad.js`. OpenCAD's `cad_kernel.wasm` bundles CDML/CDML-C compilation, autodiff, QR/assembly solvers, exact B-Rep/CSG, adaptive DC implicit engine, STEP AP214, and `a3drlib` CPU rasterization/HLR/sectioning in one freestanding binary; CI release builds apply `wasm-opt -Oz` while preserving `ReleaseFast` inner loops.
