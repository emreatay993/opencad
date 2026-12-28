# @open-cad/kernel-wasm

Freestanding WebAssembly kernel bundle and Node.js CLI entrypoints for **OpenCAD**, shipping both `cad_kernel.wasm` (shared-memory `SharedArrayBuffer`) and `cad_kernel_single.wasm` (single-threaded non-COOP/COEP).

## Included Subsystems

- **Pure-Math B-Rep & NURBS (`0b00`):** Householder QR 2D/3D constraint solver, rational NURBS & parametric curves (`<polyline>`, `<line>`, `<curve>`, `<param-curve>`), `SE(3)` morphing sweeps, tensor lofts, axisymmetric revolves, and predicate-filtered rolling-ball fillets.
- **Exact CSG Booleans (`0b01`):** Shewchuk adaptive indirect-predicate mesh arrangement with unified broadphase BVH, balanced N-ary batching, disjoint-AABB fast concatenation, and persistent 192-bit `TopoId`s.
- **Implicit SDF & TPMS Fields (`0b10`):** Dual-ring SSA autodiff, interval arithmetic pruning, `RegTape` SIMD128 slices, adaptive octree Dual Contouring, periodic instancing, medial-offset thin shells, and `0x1F0000` external scalar-field injection.
- **Multi-Part Assemblies & Headless Drafting:** `<assembly>` mate solver, BOM JSON, explode views, multi-body ISO 10303-21 AP214 STEP, binary/ASCII STL, `a3drlib` CPU shaded/cutaway PNG rasterizer, 4-layer HLR SVG/DXF, and ANSI31 2D cross-section views.

## Installation

```bash
npm install github:hassaanmaqsood/opencad#dist
```

## Quick Start

For browser, Node.js, and Bun applications, use the canonical `OpenCad` session lifecycle (`initialize -> cdml -> exports -> clear`) from `@open-cad/core`:

```typescript
import { OpenCad } from '@open-cad/core';

const cad = await OpenCad.initialize({ wasm: { shared: 'auto' } });
const model = cad.cdml(`
  <cdml version="1.1" units="mm">
    <body>
      <sketch id="sk" chart="XY">
        <wire id="w" closed="true" role="outer">
          <polyline pts="-20 -15; 20 -15; 20 15; -20 15"/>
        </wire>
      </sketch>
      <brep id="solid">
        <sweep id="sw" sketch="sk" cap-ends="true">
          <trajectory><translate x="0" y="0" z-expr="10 * v"/></trajectory>
        </sweep>
      </brep>
    </body>
    <exports><tessellate target="solid" chord-tol="0.02" angle-tol="0.05"/></exports>
  </cdml>
`);
const stl = model.toStl({ binary: true });
const step = model.toStep();
cad.clear();
cad.dispose();
```

## License

Apache-2.0
