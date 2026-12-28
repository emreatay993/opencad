# OpenCAD User Guide

OpenCAD is an open-source parametric 3D CAD application and geometric kernel. It merges **B-Rep (`0b00`)**, **CSG (`0b01`)**, **Implicit Fields (`0b10`)**, and **Multi-Part Assemblies** in a freestanding Zig/WebAssembly kernel (`~517 KiB` Brotli-11 / `2.39 MiB` raw) that runs in web browsers, Node.js, Python, Rust, and Linux CLI.

> **New to OpenCAD?** Follow this quick learning path:
> 1. **Tour the Studio** below (or <a href="/opencad/studio/" target="_self">launch it live ↗</a>).
> 2. **Pick your platform** in [Getting Started by Platform](/guide/getting-started) (Browser, Offline HTML, TypeScript, Python, Rust, Embeds, or Zig source).
> 3. **Learn by tweaking live models** in [CDML Tricks & Live Recipes](/guide/recipes) or browse all 26 models (including assemblies) in the [Examples Catalog](/guide/examples).

## 1. Application Layout

The OpenCAD Studio uses a floating-island layout centered on a transparent, theme-synced 3D viewport powered by a URL-loaded SDK (`./sdk/opencad.mjs`). The Three.js viewport runs independently of the WebAssembly worker so camera orbit, pan, and zoom stay smooth at 60 FPS even while a model rebuilds.

### 1.1 Code Editor Drawer (`Code`)
- **Syntax Highlighting & Linting:** CodeMirror 6 with live CDML v1.1 XML/CDML-C diagnostics, 1-click quick-fixes (`Fix`), and context-aware completions.
- **Horizontal Scrolling:** Lines scroll horizontally without forced wrapping so mathematical expressions remain readable.
- **On-Demand Evaluation:** Edit code freely and click `Run` (or press `Ctrl/Cmd+Enter`); invalid edits retain the last valid 3D mesh.

### 1.2 3D Viewport, Floating Dock & Simplified Slice
- **Orbit / Pan / Zoom:** Left-drag orbits, right-drag pans, and scroll zooms independently of kernel worker evaluation.
- **Floating Action Dock:** Compact zero-shadow controls for `Examples`, `Code`, `Slice` (persistent model-space section plane with click-twice normal flip), `Capture / Export` (zero-re-eval `PNG`, 4-layer `SVG`/`DXF`, `2D Section`, `Cutaway`, `STEP`, `STL`), `Fit`, and `Theme` (pure CSS Light Paper / Dark Graphite variables).
- **Differential Surface Probe:** Clicking any face or edge displays world `(x, y, z)`, normal, principal/Gaussian/mean curvatures, and persistent 192-bit `TopoId` with a 1-click `Copy from_id(...)` button.

### 1.3 Bare Parameter Sliders & Assembly Explode
- Public `<var min max>` parameters render as clean bare sliders (auto-collapsed on mobile).
- Multi-part `<assembly>` models automatically show BOM mass telemetry and a zero-re-eval `Explode` slider.

### 1.4 Passive Telemetry & Diagnostics
- Stacked passive telemetry sits on the right side (both desktop and mobile), showing evaluation time (`ms`), vertex/triangle counts, `SAB`/`Single` memory mode, and manifold status (`2-MANIFOLD`).
- Any assertion or syntax error opens a structured diagnostic banner (`code`, `element_id`, `line`, `message`, `fix_hint`).

## 2. CDML v1.0 Modeling Workflow

Every CDML v1.0 document follows a 4-step structure inside `<cdml version="1.0" units="mm">`.

### Step 1: Define Variables and Assertions (`<defs>`)
Define parametric variables, derived expressions, and safety assertions inside `<defs>`:

```xml
<defs>
  <var id="flange_w" value="90.0" min="60.0" max="150.0" unit="mm" public="true"/>
  <var id="flange_h" value="16.0" min="8.0"  max="40.0"  unit="mm" public="true"/>
  <var id="bore_r"   value="15.0" min="8.0"  max="25.0"  unit="mm" public="true"/>
  <expr id="half_w"  expr="ref(flange_w) / 2"/>
  <assert id="bore_clearance"
    expr="ref(half_w) - ref(bore_r) - 5.0"
    error="bore radius exceeds flange margin"/>
</defs>
```

### Step 2: Define a Coordinate Chart (`<body> > <chart>`)
Define an orthonormal coordinate frame in 3D space inside `<body>`:

```xml
<chart id="chart_xy">
  <vars>
    <vec3 id="p0" x="0.0" y="0.0" z="0.0" fixed="true"/>
    <vec3 id="e1" x="1.0" y="0.0" z="0.0" fixed="true"/>
    <vec3 id="e2" x="0.0" y="1.0" z="0.0" fixed="false"/>
  </vars>
  <constraints>
    <residual id="unit_e2"  expr="dot(e2, e2) - 1.0"/>
    <residual id="ortho"    expr="dot(e1, e2)"/>
    <residual id="planar_z" expr="dot(e2, vec3(0, 0, 1))"/>
  </constraints>
</chart>
```

### Step 3: Build a 2D Constrained Sketch (`<body> > <sketch>`)
Define 2D control points, outer and hole `<wire>` loops (using `<curve>` or `<param-curve>`), and residual equations:

```xml
<sketch id="sk_flange" chart="chart_xy" max-iter="100">
  <vars>
    <point2d id="v0" u="-45.0" v="-45.0"/>
    <point2d id="v1" u=" 45.0" v="-45.0"/>
    <point2d id="v2" u=" 45.0" v=" 45.0"/>
    <point2d id="v3" u="-45.0" v=" 45.0"/>
  </vars>
  <wire id="wire_outer" closed="true" role="outer">
    <curve id="s0" degree="1" ctrl="v0 v1" weights="1.0 1.0" knots="0 0 1 1"/>
    <curve id="s1" degree="1" ctrl="v1 v2" weights="1.0 1.0" knots="0 0 1 1"/>
    <curve id="s2" degree="1" ctrl="v2 v3" weights="1.0 1.0" knots="0 0 1 1"/>
    <curve id="s3" degree="1" ctrl="v3 v0" weights="1.0 1.0" knots="0 0 1 1"/>
  </wire>
  <wire id="wire_bore" closed="true" role="hole">
    <param-curve id="c_bore" param="t" domain="0 1"
      u-expr="ref(bore_r) * cos(2 * PI * t)"
      v-expr="ref(bore_r) * sin(2 * PI * t)"/>
  </wire>
  <constraints>
    <residual id="cx"     expr="v0.u + v1.u"/>
    <residual id="cy"     expr="v0.v + v3.v"/>
    <residual id="sym"    expr="v2.u + v3.u"/>
    <residual id="h0"     expr="v1.v - v0.v"/>
    <residual id="h1"     expr="v2.v - v3.v"/>
    <residual id="ortho"  expr="dot(v1 - v0, v2 - v1)"/>
    <residual id="width"  expr="norm(v1 - v0) - ref(flange_w)"/>
    <residual id="height" expr="norm(v2 - v1) - ref(flange_w)"/>
  </constraints>
</sketch>
```

### Step 4: Sweep into a 3D Solid, Probe, and Export (`<brep>`, `<probe>`, `<exports>`)
Sweep the solved sketch profile along an $SE(3)$ trajectory, attach physical probes, and declare exports:

```xml
<brep id="solid_flange">
  <sweep id="sw_extrude" sketch="sk_flange" cap-ends="true">
    <trajectory>
      <translate x="0" y="0" z-expr="ref(flange_h) * v"/>
    </trajectory>
  </sweep>
</brep>

<probe id="housing_volume" type="volume" target="solid_flange"/>
```

```xml
<exports>
  <tessellate target="solid_flange" chord-tol="0.02" angle-tol="0.05"/>
  <step       target="solid_flange" schema="AP214"/>
  <stl        target="solid_flange" binary="true"/>
</exports>
```

## 3. Web Page Embedding

You can embed the 3D CAD viewer into documentation pages or web applications.

### 3.1 Embed via Iframe and URL Parameters
Point an `<iframe>` to `/opencad/studio/` (or `/opencad/`, which forwards Studio query parameters automatically) with `?embed=true`:

```html
<iframe
  src="https://hassaanmaqsood.github.io/opencad/studio/?embed=true&src=/opencad/examples/aerospace/tpms_rib_bracket.cdml&gui=true"
  width="100%"
  height="500"
  style="border: 0; border-radius: 8px;"
  loading="lazy"
  title="OpenCAD 3D Viewer">
</iframe>
```

Supported URL query parameters:
- `embed`: Set to `true` to hide the code editor and render a full-bleed 3D viewport.
- `src` or `cdml`: URL, relative path (such as `/opencad/examples/aerospace/tpms_rib_bracket.cdml`), or inline XML string.
- `gui` or `params`: Set to `true` or `false` to show or hide the parameter slider panel.
- `code-toggle`: Set to `false` to hide the code editor toggle button in the left dock.
- `params-toggle`: Set to `false` to hide the parameters toggle button in the left dock.
- `vars`: Comma-separated list of variable IDs to show in the slider panel.
- `probes`: Comma-separated list of physical probe IDs to show in the panel.
- `exports`: Comma-separated list of export buttons (`step,stl`).

### 3.2 Embed via Custom HTML Element (`<opencad-viewer>`)
Load the web component from the distribution CDN and point `src` to a valid `.cdml` file:

```html
<script type="module" src="https://cdn.jsdelivr.net/gh/hassaanmaqsood/opencad@dist/opencad-element.mjs"></script>

<opencad-viewer
  src="https://raw.githubusercontent.com/hassaanmaqsood/opencad/main/examples/fabrication/drill_alignment_jig.cdml"
  data-gui="true"
  style="width: 100%; height: 500px; display: block;">
</opencad-viewer>
```

## 4. Mouse and Keyboard Controls

| Input | Action |
| :--- | :--- |
| <kbd>Mouse Left Drag</kbd> | Rotate the 3D camera around the target center. |
| <kbd>Mouse Right Drag</kbd> | Pan the 3D camera parallel to the screen plane. |
| <kbd>Mouse Wheel</kbd> | Zoom the 3D camera toward or away from the model. |
