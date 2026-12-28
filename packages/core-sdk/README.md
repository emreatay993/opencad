# @open-cad/core

Zero-dependency TypeScript/JavaScript SDK and WebAssembly runtime for **OpenCAD**: a pure-math parametric B-Rep, CSG, implicit TPMS/SDF, and multi-part assembly CAD kernel (`cad_kernel.wasm` and `cad_kernel_single.wasm`).

## Features
- **Canonical Zero-Re-Eval Lifecycle:** `initialize(config?) -> cdml(source, opts?) -> exports.* -> clear()`. Build once and export Three.js buffers, binary/ASCII STL, multi-body AP214 STEP, 4-layer HLR SVG/DXF, 3D shaded/cutaway PNG, and 2D ANSI31 section PNG without re-evaluating the kernel (`evalCount === 1`).
- **Zero-Primitive Mathematical Kernel:** All geometry comes from declarative CDML v1.1 (XML or compact **CDML-C**): constrained sketches (`<line>`, `<polyline>`, `<curve>`, `<param-curve>`), `SE(3)` sweeps and lofts, rolling-ball `<fillet>`, `<implicit>` SDF/TPMS fields, `<csg>` Booleans, and `<assembly>` mates.
- **Automatic Non-COOP/COEP Support (`shared: 'auto'`):** Selects `cad_kernel.wasm` (`SharedArrayBuffer`, `128..8192` pages / 8–512 MiB) when `crossOriginIsolated` is true, and falls back seamlessly to `cad_kernel_single.wasm` (`shared: false`) on standard static hosts and iframes.
- **Multi-Part Assemblies & BOM:** `<assembly>`, `<part>`, `<instance>`, `<mate-connector>`, `SE(3)` mates, `bom()`, `assembly()`, zero-re-eval `setExplode(factor)`, per-part ANSI31 section hatching, and multi-body AP214 STEP export.
- **4-Tier Runtime Guardrails:** Enforce `evalFuelLimit`, `maxActiveLeaves`, `maxOutputTriangles`, `maxSolverIterations`, and `maxWasmMemoryBytes` inside inner kernel loops.
- **AI Agent MCP Server (`opencad-mcp`):** Zero-dependency stdio MCP server exposing `cad_template`, `cad_build`, `cad_tweak`, and `cad_export` with compact `<120`-token JSON responses.

## Installation

```bash
npm install github:hassaanmaqsood/opencad#dist
```

## Quick Start

```typescript
import { OpenCad } from '@open-cad/core';

const cad = await OpenCad.initialize({
  wasm: { shared: 'auto' },
  kernel: { evalFuelLimit: 50_000_000 },
});

const source = `
cdml(version="1.1", units="mm") {
  defs {
    var(id="w", value="80", min="40", max="140");
    var(id="h", value="12", min="4", max="30");
    expr(id="hw", expr="w / 2");
  }
  body {
    sketch(id="sk", chart="XY") {
      wire(id="wo", closed="true", role="outer") {
        polyline(pts="-hw -25; hw -25; hw 25; -hw 25");
      }
      wire(id="wh", closed="true", role="hole") {
        param-curve(id="c_bore", param="t", domain="0 1",
          u-expr="8 * cos(2 * PI * t)", v-expr="8 * sin(2 * PI * t)");
      }
    }
    brep(id="plate") {
      sweep(id="sw", sketch="sk", cap-ends="true") {
        trajectory { translate(x="0", y="0", z-expr="h * v"); }
      }
    }
    probe(id="vol", type="volume", target="plate");
  }
  exports { tessellate(target="plate", chord-tol="0.02", angle-tol="0.05"); }
}
`;

try {
  const model = cad.cdml(source);
  const check = model.check();
  const mesh = model.toThreeData();
  const stepText = model.toStep();
  const stlBytes = model.toStl({ binary: true });
  const cutawayPng = model.toSection({ mode: 'cutaway3d', format: 'png' });
  console.log({ openE: check.openE, tris: mesh.triangleCount, stepLen: stepText.length, stlBytes: stlBytes.byteLength, pngBytes: cutawayPng.byteLength });
  cad.clear();
} finally {
  cad.dispose();
}
```

## License

Apache-2.0
