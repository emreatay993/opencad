# OpenCAD

### Parametric 3D CAD, Multi-Part Assemblies & Technical Drawings in ~517 KiB of Freestanding WebAssembly — Zero Backend, Zero COOP/COEP Required.

> Compile declarative **CDML v1.1** (XML or concise **CDML-C**) into watertight manifold B-Rep solids, implicit TPMS fields, and **multi-part `SE(3)` mated assemblies** (`openE = 0, nmE = 0`), **multi-body AP214 STEP**, **binary & per-part STL**, **BOM JSON**, **4-layer HLR SVG/DXF**, and pure-Zig **per-part ANSI31 section & 3D cutaway PNGs** — in any browser, Node.js, Python, Rust, Linux CLI, or 1B-parameter AI agent.

[![Live Studio](https://img.shields.io/badge/Live_Studio-hassaanmaqsood.github.io%2Fopencad%2Fstudio-0C71E4?style=for-the-badge&logo=googlechrome)](https://hassaanmaqsood.github.io/opencad/studio/)
[![Commercial Configurator](https://img.shields.io/badge/Zero--COOP_Configurator-Live_Example-0A50A8?style=for-the-badge)](./examples/commercial-configurator/)
[![FEAScript Loop Demo](https://img.shields.io/badge/FEAScript_FEM_Loop-Live_Demo-18181B?style=for-the-badge)](https://hassaanmaqsood.github.io/opencad/feascript-demo.html)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-green.svg)](https://opensource.org/licenses/Apache-2.0)
[![Zig Tests](https://img.shields.io/badge/Zig_Unit_Tests-231%2F231_Passed-brightgreen.svg)](./kernel-zig)
[![Verification Gates](https://img.shields.io/badge/Verification_Gates-All_10_Passed-success.svg)](./scripts/verify_gates.sh)

<p align="center">
  <img src="./docs/public/hero-loop.gif" alt="OpenCAD 4-Beat Showcase: Parametric B-Rep, Pure-Zig 3D Cutaway & 2D ANSI31 Cross-Section PNGs, Gyroid TPMS & Helical Coil, and Zero-COOP/COEP Commercial Configurator + MCP Agent" width="840" />
</p>

<p align="center">
  <a href="https://hassaanmaqsood.github.io/opencad/studio/"><strong>Launch Live 3D Studio ↗</strong></a> ·
  <a href="./examples/commercial-configurator/"><strong>Zero-Backend Commercial Configurator</strong></a> ·
  <a href="./docs/public/hero-loop.mp4">1080p60 MP4</a> ·
  <a href="./docs/public/hero-loop.webp">Animated WebP</a> ·
  <a href="./llms-small.txt">AI Agent Spec (<code>llms-small.txt</code>)</a> ·
  <a href="./docs/guide/benchmarks.md">Peer Benchmarks</a>
</p>

---

<!-- BENCHMARKS:START -->
### Reproducible Peer-Kernel Benchmarks & Artifact Footprint

> Fresh OpenCAD numbers measured at commit `afb00ff` with `node benchmarks/run-node.mjs --kernels opencad --runs 25 --warmup 3` ([`benchmarks/results/latest-node-opencad.json`](./benchmarks/results/latest-node-opencad.json)) and `zlib.brotliCompressSync` (quality 11). Peer baseline numbers from [Benchmarks Guide](./docs/guide/benchmarks.md) · Harness: [`benchmarks/`](./benchmarks/README.md).

| Engine | WASM Raw / Brotli-11 (KiB) | Node Cold-Start med / p95 (ms) | S1 PrimBoolean (ms / MB) | S2 ParamBracket (ms / MB) | S3 HelicalCoil (ms / MB) | S4 ImplicitTPMS (ms) | S5 FieldCoupled (ms) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **OpenCAD (Zig/WASM, `ReleaseFast`)** | **2389.7 / 516.7** | **11.10 / 17.54** | **508.4 / 566.0** (14.25 MB) | **138.0 / 150.3** (10.69 MB) | **36.84 / 37.56** (21.31 MB) | **251.4 / 260.4** | **644.8 / 741.2** |
| **Manifold (C++/WASM)** | 587.8 / 169.3 | 9.43 / 18.16 | 85.92 / 104.0 (99.69 MB) | 15.45 / 17.58 (16.00 MB) | 16.94 / 17.66 (16.00 MB) | 950.2 / 1058.7 (n=31) | N/A |
| **OpenCASCADE.js (OCCT/WASM)** | 64320 / 11011 | 1863.7 / 35794.3 (n=6) | 1953.4 / 2146.0 (n=16) (64 MB) | 984.9 / 1061.8 (n=31) (64 MB) | 16593.7 / 16726.2 (n=2) (132.75 MB) | N/A | N/A |
| **OpenSCAD WASM** | 10812 / 2989 | 202.8 / 1966.8 | 689.9 / 1343.8 (n=27) (16 MB) | 217.5 / 2702.7 (n=32) (16 MB) | 1979.3 / 4130.2 (n=11) (16 MB) | N/A | N/A |

| Artifact | Mode | Raw Size | Brotli-11 Size | Purpose |
| :--- | :---: | :---: | :---: | :--- |
| [`cad_kernel.wasm`](./web-app/public/cad_kernel.wasm) | `ReleaseFast` (`shared=true`, `128..8192` pages / 8–512 MiB) | `2,447,031 B` (`2,389.7 KiB`) | `529,080 B` (`516.7 KiB`) | Zero-copy `SharedArrayBuffer` Studio, Node, Python, Rust |
| [`cad_kernel_single.wasm`](./web-app/public/cad_kernel_single.wasm) | `ReleaseFast` (`shared=false`, no `atomics`) | `2,447,099 B` (`2,389.7 KiB`) | `528,276 B` (`515.9 KiB`) | Standard browsers & SaaS embeds **without** COOP/COEP headers |

*All **26/26** corpus models pass exact watertight manifoldness (`openE = 0, nmE = 0, om = 0, degen = 0`). OpenCAD hits **`0.035%` vol / `0.001%` area error** on `S2_ParamBracket`, **`0.571%` mesh error** (`0.000%` exact Pappus `<probe>` volume) on `S3_HelicalCoil`, uses **`7.0×` less peak RAM** than Manifold on `S1_PrimBoolean` (`14.25 MB` vs `99.69 MB`), and runs **`3.8×` faster** with **`5.3×` less RAM** than Manifold on `S4_ImplicitTPMS` while supporting closed-loop `0x1F0000` scalar-field coupling (`S5_FieldCoupled`). CI release artifacts apply `wasm-opt -Oz` while preserving `ReleaseFast` inner loops.*
<!-- BENCHMARKS:END -->

---

## 3-Line Quickstarts (Stateful, Zero-Re-Eval Workflow)

Build a model once and export **STEP, binary STL, Three.js buffers, 3D shaded PNG, 3D cutaway PNG, 2D ANSI31 section PNG, and 4-layer HLR SVG/DXF** without re-evaluating geometry (`evalCount === 1`).

### TypeScript / Browser / Node.js (`@open-cad/core`)
Automatically selects `cad_kernel.wasm` (shared memory) or `cad_kernel_single.wasm` (non-COOP/COEP) via `shared: 'auto'`.

```ts
import { OpenCad } from '@open-cad/core';

const cad = await OpenCad.initialize({ wasm: { shared: 'auto' }, kernel: { evalFuelLimit: 50_000_000 } });
const part = cad.cdml(cdmlOrCdmlCSource); // builds once; all exports below do zero re-eval
const { step, stl, cut3d, sec2d } = { step: part.toStep(), stl: part.toStl({ binary: true }), cut3d: part.toSection({ mode: 'cutaway3d', format: 'png' }), sec2d: part.toSection({ mode: '2d', format: 'png' }) };
cad.clear();
```

### Python (`opencad` via `wasmtime`)

```python
import opencad as cad

with cad.OpenCad(config={"eval_fuel_limit": 50_000_000}) as engine:
    part = engine.cdml(cdml_or_cdmlc_source)
    step, stl, cut_png = part.to_step(), part.to_stl(binary=True), part.to_section(mode="cutaway3d", format="png")
    engine.clear()
```

### Rust (`opencad` with `--features wasmtime`)

```rust
use opencad::OpenCad;

let mut cad = OpenCad::initialize(Some(r#"{"eval_fuel_limit":50000000}"#))?;
cad.cdml(cdml_source)?; // builds once; all exports below do zero re-eval
let (step, cut_png) = (cad.export_step()?, cad.export_cutaway_3d_png([1.0, -1.0, 0.8], [0.0, 0.0, 1.0], [0.0, 0.0, 0.0], [0.0, 0.0, 1.0], 2.0, 45.0, 640, 480)?);
cad.clear();
```

### Native Linux CLI (`opencad`)

```bash
./kernel-zig/zig-out/bin/opencad check examples/automotive/vented_brake_rotor.cdml --config opencad.config.json --json
./kernel-zig/zig-out/bin/opencad section benchmarks/scenes/S2_ParamBracket.cdml --plane XY --offset 20 --cutaway --format png -o cutaway.png
./kernel-zig/zig-out/bin/opencad export benchmarks/scenes/S2_ParamBracket.cdml --format step -o bracket.step
```

---

## For AI Agents (1B-LLM & MCP Ready)

OpenCAD is engineered for both frontier coding agents and local 1B–8B parameter models:

- **Ultra-compact grammar (`llms-small.txt`):** `3,197` chars (`~800` tokens — strictly `< 1,200` tokens) teaching canonical zero-primitive XML & **CDML-C** (**`20.4%`** average token reduction vs. XML).
- **Deterministic kernel auto-repair (`cdml_autofix`):** Repairs markdown fences, prose wrappers, missing XML/version headers, unescaped `<`/`>`/`&&`/`||` in expressions, unclosed tags, and `CDML-C` typos without mutating valid math. Verified at **`25/25` (`100%`)** manifold recovery (`openE = 0 && nmE = 0`) on [`scripts/test_agent_reliability.mjs`](./scripts/test_agent_reliability.mjs).
- **Zero-dependency stdio MCP server (`opencad-mcp`):** Exposes 4 focused tools (`cad_template`, `cad_build`, `cad_tweak`, `cad_export`) with compact JSON replies (`<= 115` chars / `~29` tokens max — strictly `< 120` tokens, never dumping raw mesh/STEP/STL into agent context).

#### Claude Code
```bash
claude mcp add opencad -- npx -y -p github:hassaanmaqsood/opencad#dist opencad-mcp
```

#### Cursor / Claude Desktop (`mcpServers` JSON)
```json
{
  "mcpServers": {
    "opencad": {
      "command": "npx",
      "args": ["-y", "-p", "github:hassaanmaqsood/opencad#dist", "opencad-mcp"]
    }
  }
}
```

#### Codex CLI (`~/.codex/config.toml`)
```toml
[mcp_servers.opencad]
command = "npx"
args = ["-y", "-p", "github:hassaanmaqsood/opencad#dist", "opencad-mcp"]
```

See [`llms-small.txt`](./llms-small.txt), [`llms.txt`](./llms.txt), and [`docs/reference/skill.md`](./docs/reference/skill.md) for full agent instructions and structured diagnostics (`{ code, name, element_id, line, message, fix_hint }`).

---

## System Architecture

OpenCAD generates solids from mathematical equations and sweeps — zero hardcoded box or cylinder meshes exist anywhere in the kernel.

1. **Kernel (`cad_kernel.wasm`, `cad_kernel_single.wasm`) & Native CLI (`opencad`):**
   Freestanding WebAssembly and native Linux binary conforming to [`abi/cad_kernel.h`](./abi/cad_kernel.h). Includes Shewchuk indirect-predicate mesh Booleans with analytic SSI seam projection, a Keeter-inspired mixed-precision implicit evaluator (`RegTape`, bounded e-graph interval tightening, certified Lipschitz `L_alg`, `f32x4` SIMD128 slices + `f64` Newton polish), Householder QR constraint solving, `SE(3)` multi-part assembly mate solving (`<assembly>`, `<repeat>`, `<compose>`, BOM JSON, clearance/interference probes, explode trails), NURBS & `SE(3)` sweeps, pure-Zig `a3drlib` CPU rasterization (`3D shaded`, `3D cutaway` with per-part hatched cut caps, `2D ANSI31 cross-sections`), 4-layer HLR vector export (`SVG`/`DXF`), generic `<material>` property bags with computed `mass_g`, and multi-body AP214 STEP / STL export.
2. **4-Tier Runtime Configuration & Inner-Loop Watchdogs:**
   Immutable `comptime HardCeilings` > CDML `<config>` > Runtime Init (`cad_kernel_init_with_config` / `cad_kernel_init_json`) > `opencad.config.json`. Actively enforces `eval_fuel_limit` (`ERR_FUEL_EXCEEDED = 0x0511`), `max_active_leaves`, `max_output_triangles`, and `max_wasm_memory_bytes` inside inner evaluation loops without trapping WASM or corrupting the previous mesh.
3. **Flexible Linear Memory (`128..8192` pages / 8–512 MiB):**
   Zero-copy `SharedArrayBuffer` layout (`0x000000..0x5F0000` fixed regions + dynamic heap above `0x600000`) for Studio/workers, plus non-shared `cad_kernel_single.wasm` (`shared: false`) for standard static hosting, Shopify/SaaS embeds, and iframes without COOP/COEP headers (demonstrated live in [`examples/commercial-configurator/`](./examples/commercial-configurator/)).
4. **Web Studio & `<opencad-viewer>` Web Component:**
   Split CDML code editor + Three.js 3D viewport, plus a standalone `<opencad-viewer>` custom element that runs cleanly with or without `crossOriginIsolated`.

---

## Installation & Distribution

OpenCAD distributes builds through GitHub Releases, the `dist` branch, and GitHub Actions artifacts:

| Artifact | Description |
| :--- | :--- |
| `opencad-wasm-sdk.zip` | TypeScript declarations, ES modules, C headers, `cad_kernel.wasm`, and `cad_kernel_single.wasm`. |
| `opencad-portable.html` | Single-file offline CAD studio (double-click in any modern browser). |
| `opencad.mjs` / `opencad-element.mjs` | Standalone ES module and `<opencad-viewer>` custom element. |
| `feascript-demo.html` | Closed-loop parametric CAD + FEAScript 2D thermal FEM demo ([guide](./examples/feascript-loop/README.md)). |

#### Install via npm / CDN / pip
```bash
# Node / TypeScript
npm install github:hassaanmaqsood/opencad#dist

# Python (wasmtime)
pip install "git+https://github.com/hassaanmaqsood/opencad.git#subdirectory=bindings/python"
```

#### Embed `<opencad-viewer>` (works without COOP/COEP!)
```html
<script type="module" src="https://cdn.jsdelivr.net/gh/hassaanmaqsood/opencad@dist/opencad-element.mjs"></script>
<opencad-viewer
  src="https://raw.githubusercontent.com/hassaanmaqsood/opencad/main/examples/aerospace/tpms_rib_bracket.cdml"
  data-gui="true"
  data-gui-vars="flange_w,flange_h,bore_r"
  data-gui-exports="step,stl">
</opencad-viewer>
```

#### Microcontrollers & Embedded Systems (`opencad-edge` — Experimental)
Zero-heap freestanding C99/C++17 library in [`packages/edge-sdk/`](./packages/edge-sdk) (with synced `cad_kernel_config_t` ABI) for ESP32, AVR, RISC-V, RP2040, and STM32, plus a complete `ESP32-C3 SuperMini` + `128×64 OLED` handheld CAD example in [`examples/esp32c3-oled-cad/`](./examples/esp32c3-oled-cad).

---

## Current Limitations

OpenCAD is actively developed and passes `231/231` native Zig zero-leak unit tests, all 10 verification gates, `15/15` Playwright E2E tests, and `26/26` watertight corpus models. Be aware of these real engineering boundaries today:

1. **Boolean Edge Cases & Fillet Complexity:**
   Exact Shewchuk indirect-predicate Booleans with unified BVH reuse and balanced N-ary disjoint batching guarantee watertight manifoldness on the 26-model corpus and explicitly guard coplanar/tangent degeneracies (`ERR_BOOLEAN_COPLANAR` / `ERR_BOOLEAN_TANGENT`). Multi-edge apex rolling-ball fillets and extreme variable-radius curvature transitions remain experimental.
2. **Nonlinear Sketch Constraints:**
   Householder QR and damped Gauss-Newton converge reliably on standard engineering profiles; heavily over-constrained sketches or near-collinear tangent chains can still fail to converge.
3. **Standalone `cad_op_thread` C-ABI Stub:**
   Helical threads are built declaratively in CDML via revolved ridges or `SE(3)` helical sweeps (up to 1025 stations with self-intersection curvature guards). The standalone C-ABI function `cad_op_thread` returns `CAD_STATUS_ERROR_NOT_IMPLEMENTED` until full B-Rep helical Boolean cutting lands.
4. **Native DWG Output (Apache-2.0 Boundary):**
   OpenCAD intentionally excludes GPL libraries such as LibreDWG to preserve a strictly Apache-2.0 core. Vector exports produce 4-layer **SVG** and **DXF** natively; DWG conversion is supported via the pluggable `dwgConverter` hook in `model.toVector({ format: 'dwg', dwgConverter })` (e.g., ODA File Converter or cloud service).
5. **Single-Threaded Non-COOP/COEP Mode & Embedded Edge Subset:**
   `cad_kernel_single.wasm` enables zero-header browser deployment (`crossOriginIsolated === false`) at the cost of single-threaded evaluation without `SharedArrayBuffer` zero-copy worker sharing. `packages/edge-sdk` provides a zero-heap implicit/raycast/SurfaceNets subset without NURBS, QR constraint solving, or STEP export.
6. **Multi-Part Assemblies (v1 Shipped):**
   CDML v1.1 supports `<assembly>`, `<part>`, `<repeat>` transform patterns, multi-layer `<compose>`, `<mate-connector>`, `SE(3)` mates (`coincident`, `concentric`, `parallel`, `distance`, `angle`, `gear`, `rack-pinion`, `screw`, `cam`), `<probe type="min-distance|interference">`, BOM JSON, zero-re-eval explode views, per-part ANSI31 section hatching, and multi-body AP214 STEP export ([`examples/assemblies/`](./examples/assemblies/)). Dynamic time-stepped kinematic simulation and flexible sub-assembly overrides remain on the roadmap ([`ROADMAP.md`](./ROADMAP.md)).

---

## Build & Verification

```bash
cd kernel-zig
zig build test                        # 231/231 native zero-leak Zig unit tests
zig build -Doptimize=ReleaseFast      # cad_kernel.wasm + cad_kernel_single.wasm
zig build cli -Doptimize=ReleaseFast  # headless native Linux opencad CLI

cd ..
./scripts/verify_gates.sh all         # Gates 0, 0B, 1, 2, 3, 3B, 4, 5, 7, 8, 6 (Playwright E2E)
node scripts/test_agent_reliability.mjs
node scripts/test_commercial_configurator.mjs
```

| Gate | Target | Scope |
| :--- | :--- | :--- |
| **Gate 0 / 0B** | Zero-Primitive & Anti-Cheat | Verifies zero hardcoded box/cylinder meshes and clean AST/symbols. |
| **Gate 1** | WebAssembly Geometry | Verifies all geometry originates in WASM with zero JS fallbacks. |
| **Gate 2** | Native Zig Tests | Runs `231/231` native unit tests with `std.testing.allocator` zero-leak checks. |
| **Gate 3 / 3B** | C-ABI & CDML Compiler | Tests C-ABI operators, normative CDML models, assertions, and parameter updates. |
| **Gate 4** | Shared Memory | Verifies single `SharedArrayBuffer` memory contract and zero-copy transfer. |
| **Gate 5** | Python Execution | Verifies Python builder and headless `wasmtime` evaluation. |
| **Gate 7 / 8** | Manifoldness & Precision | Verifies `26/26` corpus Euler-Poincaré invariants (`openE=0, nmE=0, om=0, degen=0`). |
| **Gate 6** | Browser E2E Tests | Runs `15/15` Playwright tests for Studio layout, URL-loaded SDK security, differential probe, multi-part assemblies, and 60-FPS WebGL rendering. |

---

## Documentation Index

- [**User Guide & Getting Started (`docs/guide/index.md`)**](./docs/guide/index.md) — Studio overview, [platform quickstarts](./docs/guide/getting-started.md), [interactive CDML recipes](./docs/guide/recipes.md), and the [examples catalog](./docs/guide/examples.md).
- [**Commercial Configurator Example (`examples/commercial-configurator/`)**](./examples/commercial-configurator/) — Zero-backend parametric flange configurator running without COOP/COEP headers with external `lib/materials.cdml`, live BOM mass/cost, 2D ANSI31 PNG preview, and 1-click STEP + STL + DXF pack.
- [**Peer-Kernel Benchmarks (`docs/guide/benchmarks.md`)**](./docs/guide/benchmarks.md) — Reproducible comparison against Manifold, OpenCASCADE.js, and OpenSCAD WASM ([harness](./benchmarks/README.md)).
- [**AI Agent Guides (`llms-small.txt`, `llms.txt`, `docs/reference/skill.md`)**](./llms-small.txt) — Ultra-compact `<1,200`-token spec, full reference, and MCP server integration.
- [**Architecture & Math (`docs/guide/architecture.md`, `docs/guide/math-foundations.md`)**](./docs/guide/architecture.md) — Linear memory map, C-ABI, Dual-Ring SSA, Rvachev $R_\alpha$ blends, and Shewchuk exact predicates.
- [**Edge SDK (`docs/guide/edge-sdk.md`) & ESP32-C3 OLED Example**](./docs/guide/esp32c3-oled-cad.md) — Freestanding C99/C++17 microcontroller CAD subset.
- [**CDML v1.0 Spec (`docs/reference/cdml-spec.md`)**](./docs/reference/cdml-spec.md) · [**Solver Field ABI v1 (`docs/reference/solver-field-abi.md`)**](./docs/reference/solver-field-abi.md) · [**API Header (`abi/cad_kernel.h`)**](./abi/cad_kernel.h) · [**Roadmap (`ROADMAP.md`)**](./ROADMAP.md)
- [**Support OpenCAD & Work With the Author (`docs/support.md`)**](https://hassaanmaqsood.github.io/opencad/support) — About the project, [sponsor tiers on Gumroad](https://hassaanmaqsood.gumroad.com/l/bncki), and engineering availability.
