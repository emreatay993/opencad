import { test, expect } from '@playwright/test';

test.describe('OpenCAD Responsive Flex Studio & Minimal Embed Viewer E2E', () => {

  test('Desktop Responsive Flex Layout: full-bleed resting viewport, <=5 dock icons, on-click Code + Run/Cancel', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    // Wait for canvas and viewer to mount
    await expect(page.locator('#cad-canvas')).toBeVisible();
    await page.waitForFunction(() => !!(window as any).__cadViewer && !!(window as any).__cadBridge);

    // 1. Verify desktop horizontal row layout & resting full-bleed 3D canvas (code pane closed by default)
    const appContainer = page.locator('#app-container');
    const flexDir = await appContainer.evaluate((el) => window.getComputedStyle(el).flexDirection);
    expect(flexDir).toBe('row');

    const codePane = page.locator('#code-pane');
    await expect(codePane).toHaveClass(/collapsed/);
    const viewportContainer = page.locator('#viewport-container');
    await expect(viewportContainer).toBeVisible();
    const initialVpBox = await viewportContainer.boundingBox();
    expect(initialVpBox!.width).toBeGreaterThanOrEqual(1270);

    // 2. Left dock has strictly <= 5 icons; Top-Right vars button starts collapsed
    const dockButtons = page.locator('#viewport-dock .dock-btn');
    expect(await dockButtons.count()).toBeLessThanOrEqual(5);
    await expect(page.locator('[data-testid="btn-toggle-gui"]')).toBeVisible();
    await expect(page.locator('.lil-gui').first()).toBeHidden();

    // 3. Wait for initial CDML model to render
    await page.waitForFunction(() => {
      const viewer = (window as any).__cadViewer;
      const geom = viewer?.meshManager?.solidMesh?.geometry;
      return geom?.attributes?.position?.count > 0 && viewer.meshManager.getTriangleCount() > 0;
    }, { timeout: 15000 });

    const initialTriangles = await page.evaluate(() => (window as any).__cadViewer.meshManager.getTriangleCount());
    expect(initialTriangles).toBeGreaterThan(0);

    // 4. Open Code Pane via Code icon in dock (side-by-side split with Run & Cancel)
    const codeToggleBtn = page.locator('[data-testid="expand-toggle"]');
    await expect(codeToggleBtn).toBeVisible();
    await codeToggleBtn.click();

    await expect(codePane).not.toHaveClass(/collapsed/);
    await expect(codePane).toBeVisible();
    await expect(page.locator('[data-testid="btn-run-code"]')).toBeVisible();
    await expect(page.locator('[data-testid="btn-cancel-code"]')).toBeVisible();

    const codeBox = await codePane.boundingBox();
    expect(codeBox!.width).toBeGreaterThanOrEqual(260);
    const splitVpBox = await viewportContainer.boundingBox();
    expect(splitVpBox!.width).toBeGreaterThan(600);

    // 5. Cancel closes Code Pane cleanly back to full-bleed 1280px viewport
    await page.locator('[data-testid="btn-cancel-code"]').click();
    await expect(codePane).toHaveClass(/collapsed/);
    await page.waitForFunction(() => {
      const vp = document.getElementById('viewport-container');
      return vp && vp.clientWidth >= 1270;
    });

    // 6. Verify WebGL context stability, transparent alpha canvas (pure CSS theming), and worker-independent render loop
    const viewportChecks = await page.evaluate(async () => {
      const viewer = (window as any).__cadViewer;
      const gl = viewer?.renderer?.getContext();
      const attrs = gl?.getContextAttributes?.();
      // Simulate worker busy state and confirm Three.js keeps rendering frames independently
      (window as any).__cadBusy = true;
      const before = viewer.totalFrameCount;
      await new Promise((r) => setTimeout(r, 120));
      const after = viewer.totalFrameCount;
      (window as any).__cadBusy = false;
      return {
        valid: !!gl && !gl.isContextLost(),
        alpha: Boolean(attrs?.alpha),
        renderedWhileBusy: after > before,
      };
    });
    expect(viewportChecks.valid).toBe(true);
    expect(viewportChecks.alpha).toBe(true);
    expect(viewportChecks.renderedWhileBusy).toBe(true);
  });

  test('Mobile Responsive Flex Layout: full-bleed canvas, floating tools list, top-right vars, full-screen code sheet', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    await expect(page.locator('#cad-canvas')).toBeVisible();
    await page.waitForFunction(() => !!(window as any).__cadViewer && !!(window as any).__cadBridge);

    // 1. Resting state: 100% full-bleed viewport, top-left tools square, top-right vars square, code closed
    const viewportContainer = page.locator('#viewport-container');
    const codePane = page.locator('#code-pane');
    await expect(codePane).toHaveClass(/collapsed/);
    const vpBox = await viewportContainer.boundingBox();
    expect(vpBox!.height).toBeGreaterThanOrEqual(830);

    await expect(page.locator('[data-testid="btn-mobile-tools"]')).toBeVisible();
    await expect(page.locator('[data-testid="btn-toggle-gui"]')).toBeVisible();
    await expect(page.locator('#viewport-dock')).toBeHidden();

    // 2. Tap top-left tools trigger -> compact floating list (NOT full-screen)
    await page.locator('[data-testid="btn-mobile-tools"]').click();
    const dockBox = await page.locator('#viewport-dock').boundingBox();
    expect(dockBox).not.toBeNull();
    expect(dockBox!.width).toBeLessThan(260);
    expect(dockBox!.height).toBeLessThan(320);

    // 3. Tap Code -> full-screen Code sheet with Run & Cancel
    await page.locator('[data-testid="expand-toggle"]').click();
    await expect(codePane).not.toHaveClass(/collapsed/);
    const fsCodeBox = await codePane.boundingBox();
    expect(fsCodeBox!.width).toBeGreaterThanOrEqual(385);
    expect(fsCodeBox!.height).toBeGreaterThanOrEqual(830);

    // 4. Tap Cancel -> returns to full-bleed 3D canvas
    await page.locator('[data-testid="btn-cancel-code"]').click();
    await expect(codePane).toHaveClass(/collapsed/);
  });

  test('Fault-Tolerant Live CDML Editing: retains valid mesh when invalid assert is typed', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?cdml=/examples/aerospace/tpms_rib_bracket.cdml&code=true');

    await expect(page.locator('#cad-canvas')).toBeVisible();
    await page.waitForFunction(() => {
      const viewer = (window as any).__cadViewer;
      const geom = viewer?.meshManager?.solidMesh?.geometry;
      return geom?.attributes?.position?.count > 0 && viewer.meshManager.getTriangleCount() > 0;
    }, { timeout: 15000 });

    const statusMessage = page.locator('[data-testid="status-message"]');
    await expect(statusMessage).toContainText(/Ready|Valid/);

    const initialTriangles = await page.evaluate(() => (window as any).__cadViewer.meshManager.getTriangleCount());
    expect(initialTriangles).toBeGreaterThan(0);

    // Invalidate CDML by changing bore_r to 42.0 (violates bore_clearance assert in defs)
    const currentCode = await page.locator('#cdml-editor').inputValue();
    const failingCode = currentCode.replace(/id="bore_r"\s+value="15\.0"/, 'id="bore_r"      value="42.0"');

    await page.locator('#cdml-editor').fill(failingCode);

    // Wait for debounced evaluation to catch the error
    await expect(statusMessage).toContainText(/ERR_ASSERT_VIOLATED|0x0203|bore plus wall margin/i, { timeout: 10000 });
    const statusIndicator = page.locator('#status-indicator');
    await expect(statusIndicator).toHaveClass(/status-err/);

    // Assert that the 3D viewport retained the last valid mesh
    const currentTriangles = await page.evaluate(() => (window as any).__cadViewer.meshManager.getTriangleCount());
    expect(currentTriangles).toBe(initialTriangles);

    // Revert the failing assert
    await page.locator('#cdml-editor').fill(currentCode);
    await expect(statusMessage).toContainText(/Ready|Valid/, { timeout: 30000 });
    await expect(statusIndicator).toHaveClass(/status-ok/);
  });

  test('Minimal Embed Viewer: URL sourcing with data-gui=false renders zero GUI elements', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    // Navigate with ?embed=true, ?cdml=..., and ?gui=false
    await page.goto('/?embed=true&cdml=/examples/aerospace/tpms_rib_bracket.cdml&gui=false');

    await expect(page.locator('#cad-canvas')).toBeVisible();
    await page.waitForFunction(() => {
      const viewer = (window as any).__cadViewer;
      const geom = viewer?.meshManager?.solidMesh?.geometry;
      return geom?.attributes?.position?.count > 0 && viewer.meshManager.getTriangleCount() > 0;
    }, { timeout: 15000 });

    // 1. Studio Code Pane & Splitter are hidden in embed mode
    const codePane = page.locator('#code-pane');
    await expect(codePane).toBeHidden();
    const splitter = page.locator('#pane-splitter');
    await expect(splitter).toBeHidden();

    // 2. Viewport is full bleed 1280x800
    const viewportContainer = page.locator('#viewport-container');
    const vpBox = await viewportContainer.boundingBox();
    expect(vpBox!.width).toBe(1280);
    expect(vpBox!.height).toBe(800);

    // 3. lil-gui controller must NOT be instantiated or in the DOM
    const lilGui = page.locator('.lil-gui');
    await expect(lilGui).toHaveCount(0);
    const hasLilController = await page.evaluate(() => !!(window as any).__cadLilController);
    expect(hasLilController).toBe(false);

    // 4. Model is rendered in 3D canvas
    const triangles = await page.evaluate(() => (window as any).__cadViewer.meshManager.getTriangleCount());
    expect(triangles).toBeGreaterThan(0);
  });

  test('Minimal Embed Viewer: declarative GUI controls filtering vars, probes, and exports', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    // Navigate with filtered gui attributes
    await page.goto(
      '/?embed=true&cdml=/examples/aerospace/tpms_rib_bracket.cdml&gui=true&vars=flange_w,bore_r&probes=housing_volume&exports=stl'
    );

    await expect(page.locator('#cad-canvas')).toBeVisible();
    await page.waitForFunction(() => {
      const viewer = (window as any).__cadViewer;
      const geom = viewer?.meshManager?.solidMesh?.geometry;
      return geom?.attributes?.position?.count > 0 && viewer.meshManager.getTriangleCount() > 0;
    }, { timeout: 15000 });

    // 1. lil-gui IS in the DOM
    const lilGui = page.locator('.lil-gui').first();
    await expect(lilGui).toBeVisible();

    // 2. Only requested vars exist in Parameters folder
    await expect(page.locator('[data-testid="lil-param-flange_w"]')).toBeVisible();
    await expect(page.locator('[data-testid="lil-param-bore_r"]')).toBeVisible();
    // Non-requested vars should NOT be in the DOM
    await expect(page.locator('[data-testid="lil-param-flange_h"]')).toHaveCount(0);

    // 3. Only requested probes exist in Probes folder
    await expect(page.locator('[data-testid="lil-probe-housing_volume"]')).toBeVisible();

    // 4. Only requested exports exist in Exports folder
    await expect(page.locator('[data-testid="lil-action-stl"]')).toBeVisible();
    await expect(page.locator('[data-testid="lil-action-step"]')).toHaveCount(0);

    // 5. Parameter slider updates model without error
    const input = page.locator('[data-testid="lil-param-input-flange_w"]');
    if (await input.count() > 0) {
      await input.fill('95.0');
      await input.dispatchEvent('change');
      await page.waitForTimeout(300);
      const isContextValid = await page.evaluate(() => {
        const viewer = (window as any).__cadViewer;
        const gl = viewer?.renderer?.getContext();
        return !!gl && !gl.isContextLost();
      });
      expect(isContextValid).toBe(true);
    }
  });

  test('Live Reactive Geometry Updates: changing text/CDML or slider updates real 3D mesh dimensions without fake geometry', async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?cdml=/examples/aerospace/tpms_rib_bracket.cdml');

    await expect(page.locator('#cad-canvas')).toBeVisible();
    await page.waitForFunction(() => {
      const viewer = (window as any).__cadViewer;
      const geom = viewer?.meshManager?.solidMesh?.geometry;
      return geom?.attributes?.position?.count > 0 && viewer.meshManager.getTriangleCount() > 0;
    }, { timeout: 15000 });

    // 1. Initial 3D mesh dimensions
    const initialDims = await page.evaluate(() => {
      const geom = (window as any).__cadViewer.meshManager.solidMesh.geometry;
      geom.computeBoundingBox();
      return {
        width: geom.boundingBox.max.x - geom.boundingBox.min.x,
        depth: geom.boundingBox.max.z - geom.boundingBox.min.z,
      };
    });
    expect(Math.abs(initialDims.width - 90.0)).toBeLessThan(0.2);
    expect(Math.abs(initialDims.depth - 16.0)).toBeLessThan(0.2);

    // 2. Open Top-Right Vars card (`on click data`) and update flange_w slider/number input to 120.0
    await page.locator('[data-testid="btn-toggle-gui"]').click();
    const wInput = page.locator('[data-testid="lil-param-input-flange_w"]');
    await expect(wInput).toBeVisible();
    await wInput.fill('120.0');
    await wInput.dispatchEvent('change');

    // Wait for mesh update
    await page.waitForFunction(() => {
      const geom = (window as any).__cadViewer.meshManager.solidMesh.geometry;
      geom.computeBoundingBox();
      const w = geom.boundingBox.max.x - geom.boundingBox.min.x;
      return Math.abs(w - 120.0) < 0.2;
    }, undefined, { timeout: 45000 });

    const updatedWidth = await page.evaluate(() => {
      const geom = (window as any).__cadViewer.meshManager.solidMesh.geometry;
      geom.computeBoundingBox();
      return geom.boundingBox.max.x - geom.boundingBox.min.x;
    });
    expect(Math.abs(updatedWidth - 120.0)).toBeLessThan(0.2);

    // 3. Open Code Pane & update CDML text (flange_h = 30.0)
    await page.locator('[data-testid="expand-toggle"]').click();
    const currentCode = await page.locator('#cdml-editor').inputValue();
    const updatedCode = currentCode.replace(/id="flange_h"\s+value="16\.0"/, 'id="flange_h"    value="30.0"');
    await page.locator('#cdml-editor').fill(updatedCode);

    // Wait for debounced evaluation to update mesh height
    await page.waitForFunction(() => {
      const geom = (window as any).__cadViewer.meshManager.solidMesh.geometry;
      geom.computeBoundingBox();
      const h = geom.boundingBox.max.z - geom.boundingBox.min.z;
      return Math.abs(h - 30.0) < 0.2;
    }, undefined, { timeout: 45000 });

    const updatedHeight = await page.evaluate(() => {
      const geom = (window as any).__cadViewer.meshManager.solidMesh.geometry;
      geom.computeBoundingBox();
      return geom.boundingBox.max.z - geom.boundingBox.min.z;
    });
    expect(Math.abs(updatedHeight - 30.0)).toBeLessThan(0.2);
  });

  test('Standalone Code Authoring: user can write code and geometry is built and rendered when example fails to load', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    // Navigate with a 404 example URL to simulate network failure or missing example
    await page.goto('/?cdml=/examples/non_existent_404.cdml&code=true');

    await expect(page.locator('#cad-canvas')).toBeVisible();
    await expect(page.locator('#cdml-editor')).toBeVisible();

    const customCdml = `<?xml version="1.0" encoding="UTF-8"?>
<cdml version="1.0" units="mm">
  <defs>
    <var id="bracket_w" value="70.0" min="30.0" max="120.0" unit="mm"/>
    <var id="bracket_h" value="25.0" min="10.0" max="50.0" unit="mm"/>
    <var id="hole_d"    value="16.0" min="4.0"  max="24.0" unit="mm"/>
    <expr id="hole_r"   expr="hole_d / 2"/>
  </defs>
  <body>
    <chart id="ch_xy">
      <vars>
        <vec3 id="p0" x="0.0" y="0.0" z="0.0" fixed="true"/>
        <vec3 id="e1" x="1.0" y="0.0" z="0.0" fixed="true"/>
        <vec3 id="e2" x="0.0" y="1.0" z="0.0" fixed="false"/>
      </vars>
      <constraints>
        <residual id="u2" expr="dot(e2, e2) - 1.0"/>
        <residual id="or" expr="dot(e1, e2)"/>
        <residual id="pz" expr="dot(e2, vec3(0, 0, 1))"/>
      </constraints>
    </chart>
    <sketch id="sk_bracket" chart="ch_xy" max-iter="100">
      <vars>
        <point2d id="v0" u="-35.0" v="-35.0"/>
        <point2d id="v1" u=" 35.0" v="-35.0"/>
        <point2d id="v2" u=" 35.0" v=" 35.0"/>
        <point2d id="v3" u="-35.0" v=" 35.0"/>
      </vars>
      <wire id="w_outer" closed="true" role="outer">
        <curve id="c0" degree="1" ctrl="v0 v1" weights="1.0 1.0" knots="0 0 1 1"/>
        <curve id="c1" degree="1" ctrl="v1 v2" weights="1.0 1.0" knots="0 0 1 1"/>
        <curve id="c2" degree="1" ctrl="v2 v3" weights="1.0 1.0" knots="0 0 1 1"/>
        <curve id="c3" degree="1" ctrl="v3 v0" weights="1.0 1.0" knots="0 0 1 1"/>
      </wire>
      <wire id="w_bore" closed="true" role="hole">
        <param-curve id="c_bore" param="t" domain="0 1"
          u-expr="ref(hole_r) * cos(2 * PI * t)"
          v-expr="ref(hole_r) * sin(2 * PI * t)"/>
      </wire>
      <constraints>
        <residual id="cx" expr="v0.u + v1.u"/>
        <residual id="cy" expr="v0.v + v3.v"/>
        <residual id="sy" expr="v2.u + v3.u"/>
        <residual id="h0" expr="v1.v - v0.v"/>
        <residual id="h1" expr="v2.v - v3.v"/>
        <residual id="ot" expr="dot(v1 - v0, v2 - v1)"/>
        <residual id="we" expr="dot(v1 - v0, v1 - v0) - ref(bracket_w)^2"/>
        <residual id="he" expr="dot(v2 - v1, v2 - v1) - ref(bracket_w)^2"/>
      </constraints>
    </sketch>
    <brep id="bracket_solid">
      <sweep id="sw_bracket" sketch="sk_bracket" cap-ends="true">
        <trajectory><translate x="0" y="0" z-expr="ref(bracket_h) * v"/></trajectory>
      </sweep>
    </brep>
  </body>
  <exports>
    <tessellate target="bracket_solid" chord-tol="0.05" angle-tol="0.1"/>
  </exports>
</cdml>`;

    await page.locator('#cdml-editor').fill(customCdml);

    // Wait for debounced evaluation & 3D mesh generation
    await page.waitForFunction(() => {
      const geom = (window as any).__cadViewer?.meshManager?.solidMesh?.geometry;
      return geom?.attributes?.position?.count > 0 && (window as any).__cadViewer.meshManager.getTriangleCount() > 0;
    }, { timeout: 10000 });

    const triangleCount = await page.evaluate(() => (window as any).__cadViewer.meshManager.getTriangleCount());
    expect(triangleCount).toBeGreaterThan(0);

    const statusMsg = await page.locator('#status-message').textContent();
    expect(statusMsg).toBe('Ready (CDML Valid)');

    // Verify mesh dimensions: width = 70.0, height = 25.0
    const dims = await page.evaluate(() => {
      const geom = (window as any).__cadViewer.meshManager.solidMesh.geometry;
      geom.computeBoundingBox();
      return {
        w: geom.boundingBox.max.x - geom.boundingBox.min.x,
        h: geom.boundingBox.max.z - geom.boundingBox.min.z,
      };
    });
    expect(Math.abs(dims.w - 70.0)).toBeLessThan(0.5);
    expect(Math.abs(dims.h - 25.0)).toBeLessThan(0.5);
  });

  test('Studio Enhancements: CodeMirror, Default Torus Ring, Only-Vars Card, Verbose Diagnostics Drawer, Export Modal', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?code=true');

    await expect(page.locator('#cad-canvas')).toBeVisible();

    // 1. Verify CodeMirror is mounted & active
    const cmEditor = page.locator('.cm-editor');
    await expect(cmEditor).toBeVisible();
    await expect(page.locator('.cm-gutters')).toBeVisible();

    // 2. Verify Default Model is the Twisted Torus Ring with flat build base
    const initialCode = await page.locator('#cdml-editor').inputValue();
    expect(initialCode).toContain('implicit id="logo_torus"');
    expect(initialCode).toContain('id="R"');
    expect(initialCode).toContain('id="a"');
    expect(initialCode).toContain('id="z_c"');

    // Wait for initial torus render
    await page.waitForFunction(() => {
      const viewer = (window as any).__cadViewer;
      return viewer?.meshManager?.getTriangleCount() > 0;
    }, { timeout: 15000 });

    // 3. Open Top-Right Vars card -> verify ONLY public vars appear (zero Probes/Constraints/Exports folders)
    await page.locator('[data-testid="btn-toggle-gui"]').click();
    const lilGui = page.locator('.lil-gui').first();
    await expect(lilGui).toBeVisible();
    await expect(page.locator('[data-testid="lil-param-R"]')).toBeVisible();
    await expect(page.locator('[data-testid="lil-param-a"]')).toBeVisible();
    await expect(page.locator('[data-testid="lil-param-z_c"]')).toBeVisible();
    await expect(page.locator('[data-testid="lil-folder-probes"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="lil-folder-constraints"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="lil-folder-actions"]')).toHaveCount(0);

    // 4. Test Public vs Private Variables: Private vars must NOT appear in lil-gui
    const cdmlWithPrivateVars = initialCode.replace(
      '<var id="z_c" value="8.5"  unit="mm" min="5.0"  max="20.0" public="true"/>',
      `<var id="z_c" value="8.5"  unit="mm" min="5.0"  max="20.0" public="true"/>
    <var id="_internal_seed" value="42.0" unit="mm"/>
    <var id="secret_clearance" value="1.5" unit="mm" private="true"/>`
    );
    await page.locator('#cdml-editor').fill(cdmlWithPrivateVars);

    // Wait for re-eval
    await page.waitForTimeout(500);
    // Public vars must exist
    await expect(page.locator('[data-testid="lil-param-R"]')).toBeVisible();
    // Private variables (prefixed with _ or private="true") must NOT exist in lil-gui
    await expect(page.locator('[data-testid="lil-param-_internal_seed"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="lil-param-secret_clearance"]')).toHaveCount(0);

    // 5. Test Verbose Diagnostic Error & Details Drawer
    const cdmlWithFailingAssert = cdmlWithPrivateVars.replace(
      'error="Tube width is too large and closes the center hole"/>',
      'error="Tube width is too large and closes the center hole"/>\n    <assert id="stress_limit" expr="-5.0" error="Stress limit exceeded on primary manifold"/>'
    );
    await page.locator('#cdml-editor').fill(cdmlWithFailingAssert);

    // Expect verbose error message in status bar
    const statusMsg = page.locator('[data-testid="status-message"]');
    await expect(statusMsg).toContainText(/ERR_ASSERT_VIOLATED|0x0203/i, { timeout: 10000 });
    await expect(statusMsg).toContainText(/Stress limit exceeded on primary manifold/i);

    // Diagnostic Details Drawer Toggle
    const detailsToggle = page.locator('#btn-toggle-diagnostics');
    await expect(detailsToggle).toBeVisible();
    await detailsToggle.click();

    // Diagnostic drawer is now displayed
    const diagDrawer = page.locator('#diagnostic-drawer');
    await expect(diagDrawer).toBeVisible();
    await expect(page.locator('#diag-msg-val')).toContainText('Stress limit exceeded on primary manifold');
    await expect(page.locator('#diag-code-val')).toContainText('ERR_ASSERT_VIOLATED');

    // 6. Test Screenshot Action
    const screenshotBtn = page.locator('#btn-screenshot');
    await expect(screenshotBtn).toBeVisible();

    // 7. Test Reset Button: Restores original torus
    const resetBtn = page.locator('#btn-reset-code');
    await expect(resetBtn).toBeVisible();
    await resetBtn.click();
    await expect(page.locator('#cdml-editor')).toHaveValue(initialCode);
  });

  test('Embedded URL Toggles: code=false and params=false disable Code and Params toggles', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    // 1. Embedded URL with code=false and params=false hides both dock toggle buttons
    await page.goto('/?embed=true&cdml=/examples/aerospace/tpms_rib_bracket.cdml&code=false&params=false');
    await expect(page.locator('#cad-canvas')).toBeVisible();
    await page.waitForFunction(() => {
      const viewer = (window as any).__cadViewer;
      return viewer?.meshManager?.getTriangleCount() > 0;
    }, { timeout: 15000 });

    await expect(page.locator('#code-pane')).toBeHidden();
    await expect(page.locator('#btn-expand-pane')).toBeHidden();
    await expect(page.locator('#btn-toggle-gui')).toBeHidden();
    await expect(page.locator('.lil-gui')).toHaveCount(0);

    // 2. Explicit code-toggle=false and params-toggle=false disable toggles in studio URL
    await page.goto('/?cdml=/examples/aerospace/tpms_rib_bracket.cdml&code-toggle=false&params-toggle=false');
    await expect(page.locator('#cad-canvas')).toBeVisible();
    await page.waitForFunction(() => {
      const viewer = (window as any).__cadViewer;
      return viewer?.meshManager?.getTriangleCount() > 0;
    }, { timeout: 15000 });

    await expect(page.locator('#code-pane')).toBeHidden();
    await expect(page.locator('#btn-expand-pane')).toBeHidden();
    await expect(page.locator('#btn-toggle-gui')).toBeHidden();
    await expect(page.locator('.lil-gui').first()).toBeVisible();
  });

  test('Studio Export Modal & View Popover: Raster/Vector/3D tabs, Sliced toggle, and click-twice normal flip', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await expect(page.locator('#cad-canvas')).toBeVisible();
    await page.waitForFunction(() => {
      const viewer = (window as any).__cadViewer;
      return viewer?.meshManager?.getTriangleCount() > 0;
    }, { timeout: 20000 });

    // 1. Standalone Part Edges toggle button and extra exports in Model Parameters are removed
    await expect(page.locator('#btn-toggle-edges')).toHaveCount(0);
    await expect(page.locator('[data-testid="lil-folder-edges"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="lil-action-svg"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="lil-action-dxf"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="lil-action-png"]')).toHaveCount(0);

    // 2. Export button opens Unified Export Modal with Raster / Vector / 3D Model tabs
    await page.locator('#btn-screenshot').click();
    const captureModal = page.locator('#capture-modal');
    await expect(captureModal).toBeVisible();
    await page.locator('[data-testid="cap-type-vector"]').click();
    await expect(page.locator('#cap-preview-stage svg')).toBeVisible({ timeout: 10000 });
    await page.locator('[data-testid="cap-type-3d"]').click();
    await expect(page.locator('[data-testid="cap-fmt-step"]')).toBeVisible();
    await expect(page.locator('[data-testid="cap-fmt-stl"]')).toBeVisible();
    await page.locator('#cap-close-btn').click();
    await expect(captureModal).toBeHidden();

    // 3. View Popover switches Normal/Shaded/Wire and opens minimal persistent Section card;
    //    closing the card (`✕`) keeps the 3D section cut active until explicitly turned off!
    await page.locator('[data-testid="btn-view-menu"]').click();
    await expect(page.locator('[data-testid="view-popover"]')).toBeVisible();
    await page.locator('[data-testid="view-mode-shaded"]').click();
    await page.locator('[data-testid="view-mode-normal"]').click();
    await page.locator('label[for="chk-view-section"]').click();
    const secPanel = page.locator('#section-inspector-panel');
    await expect(secPanel).toBeVisible();
    const xyChip = page.locator('[data-sec-chip="__XY"]');
    await expect(xyChip).toHaveClass(/active/);
    await expect(xyChip).toContainText('+Z');
    await xyChip.click();
    await expect(xyChip).toContainText('−Z');
    await page.locator('[data-sec-chip="__XZ"]').click();
    await expect(page.locator('[data-sec-chip="__XZ"]')).toHaveClass(/active/);
    await expect(page.locator('[data-sec-chip="__XZ"]')).toContainText('+Y');
    // Closing card hides controls while HOLDING ON to active 3D section cut
    await page.locator('#sec-close-btn').click();
    await expect(secPanel).toBeHidden();
    const stillSliced = await page.evaluate(() => Boolean((window as any).__cadViewer?.isSectionPlaneEnabled));
    expect(stillSliced).toBe(true);
    // Re-open via Adjust plane... and turn off slice cleanly
    await page.locator('[data-testid="btn-view-menu"]').click();
    await page.locator('[data-testid="btn-adjust-section"]').click();
    await expect(secPanel).toBeVisible();
    await page.locator('[data-testid="sec-disable-btn"]').click();
    await expect(secPanel).toBeHidden();
    const clearedSlice = await page.evaluate(() => Boolean((window as any).__cadViewer?.isSectionPlaneEnabled));
    expect(clearedSlice).toBe(false);
  });

  test('Hybrid CSG Watertight DOM Rendering: vented_brake_rotor, tpms_metamaterial_core, and corner_clamp_fixture', async ({ page }) => {
    test.setTimeout(120000);
    const fs = await import('node:fs');
    const path = await import('node:path');
    const repoRoot = path.resolve(process.cwd(), '..');
    const models = [
      'examples/automotive/vented_brake_rotor.cdml',
      'examples/materials/tpms_metamaterial_core.cdml',
      'examples/fabrication/corner_clamp_fixture.cdml',
    ];

    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.waitForFunction(() => typeof (window as any).__evaluateCdml === 'function', undefined, { timeout: 25000 });

    for (const rel of models) {
      const xml = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
      const result = await page.evaluate(async (docXml) => {
        const res = await (window as any).__evaluateCdml(docXml);
        const viewer = (window as any).__cadViewer;
        const idxAttr = viewer?.meshManager?.solidMesh?.geometry?.getIndex();
        const posAttr = viewer?.meshManager?.solidMesh?.geometry?.getAttribute('position');
        let openEdges = -1;
        if (posAttr && posAttr.count >= 3) {
          const edgeMap = new Map<string, number>();
          const pos = posAttr.array;
          const vKey = (vi: number) =>
            `${Math.round(pos[vi * 3] * 1e4)},${Math.round(pos[vi * 3 + 1] * 1e4)},${Math.round(pos[vi * 3 + 2] * 1e4)}`;
          const addE = (u: string, v: string) => {
            const k = u < v ? `${u}|${v}` : `${v}|${u}`;
            edgeMap.set(k, (edgeMap.get(k) ?? 0) + 1);
          };
          if (idxAttr) {
            const arr = idxAttr.array;
            for (let i = 0; i < arr.length; i += 3) {
              const a = vKey(arr[i]), b = vKey(arr[i + 1]), c = vKey(arr[i + 2]);
              addE(a, b); addE(b, c); addE(c, a);
            }
          } else {
            for (let i = 0; i < posAttr.count; i += 3) {
              const a = vKey(i), b = vKey(i + 1), c = vKey(i + 2);
              addE(a, b); addE(b, c); addE(c, a);
            }
          }
          openEdges = 0;
          for (const cnt of edgeMap.values()) {
            if (cnt === 1) openEdges++;
          }
        }
        return {
          status: res?.status ?? -1,
          triCount: viewer?.meshManager?.getTriangleCount() ?? 0,
          openEdges,
        };
      }, xml);

      expect(result.status, `${rel} failed eval`).toBe(0);
      expect(result.triCount, `${rel} empty triangles`).toBeGreaterThan(100);
      expect(result.openEdges, `${rel} had open edges`).toBe(0);
    }

    expect(consoleErrors).toEqual([]);
  });

  test('URL-Loaded SDK Security: blocks external origins behind confirm dialog and rejects unsafe protocols', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    // 1. External origin pauses before import()
    await page.goto('/?sdk=https://example.invalid/opencad.mjs');
    const confirmOverlay = page.locator('[data-testid="external-sdk-confirm"]');
    await expect(confirmOverlay).toBeVisible({ timeout: 10000 });
    await expect(confirmOverlay).toContainText('https://example.invalid');
    await page.locator('[data-testid="btn-cancel-external-sdk"]').click();
    await expect(confirmOverlay).toBeHidden();
    await page.waitForFunction(() => (window as any).__cadViewer?.meshManager?.getTriangleCount() > 0, { timeout: 20000 });

    // 2. Unsafe javascript: protocol rejected immediately
    await page.goto('/?sdk=javascript:alert(1)');
    const jsErr = page.locator('[data-testid="sdk-protocol-error"]');
    await expect(jsErr).toBeVisible({ timeout: 10000 });
    await expect(jsErr).toContainText(/javascript:/i);

    // 3. Unsafe data: protocol rejected immediately
    await page.goto('/?sdk=data:text/javascript,export%20default%201');
    const dataErr = page.locator('[data-testid="sdk-protocol-error"]');
    await expect(dataErr).toBeVisible({ timeout: 10000 });
    await expect(dataErr).toContainText(/data:/i);
  });

  test('Differential Surface Probe, Copy from_id(...), and Zero-Re-Eval Export Bar (evalCount === 1)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.waitForFunction(() => (window as any).__cadViewer?.meshManager?.getTriangleCount() > 0, { timeout: 25000 });

    // Default closed drawers
    await expect(page.locator('[data-testid="surface-probe"]')).toBeHidden();
    await expect(page.locator('#section-inspector-panel')).toBeHidden();

    // Project a real solid triangle centroid on the default mesh to screen coordinates and click it
    const clickPt = await page.evaluate(() => {
      const viewer = (window as any).__cadViewer;
      const mesh = viewer.meshManager.solidMesh;
      const pos = mesh.geometry.getAttribute('position');
      const idx = mesh.geometry.getIndex();
      const canvas = viewer.canvas;
      const rect = canvas.getBoundingClientRect();
      const cam = viewer.camera;
      const triCount = idx ? idx.count / 3 : pos.count / 3;
      const step = Math.max(1, Math.floor(triCount / 200));
      mesh.updateWorldMatrix(true, false);
      const m = mesh.matrixWorld.elements;
      for (let t = 0; t < triCount; t += step) {
        const i0 = idx ? idx.getX(t * 3) : t * 3;
        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        const cx = (pos.getX(i0) + pos.getX(i1) + pos.getX(i2)) / 3;
        const cy = (pos.getY(i0) + pos.getY(i1) + pos.getY(i2)) / 3;
        const cz = (pos.getZ(i0) + pos.getZ(i1) + pos.getZ(i2)) / 3;
        const wx = m[0] * cx + m[4] * cy + m[8] * cz + m[12];
        const wy = m[1] * cx + m[5] * cy + m[9] * cz + m[13];
        const wz = m[2] * cx + m[6] * cy + m[10] * cz + m[14];
        const v = viewer.camera.position.clone().set(wx, wy, wz).project(cam);
        if (v.x > -0.7 && v.x < 0.7 && v.y > -0.7 && v.y < 0.7 && v.z > -1 && v.z < 1) {
          const sx = rect.left + (v.x * 0.5 + 0.5) * rect.width;
          const sy = rect.top + (-v.y * 0.5 + 0.5) * rect.height;
          const pick = viewer.picker.pickClient(sx, sy);
          if (pick.type === 'face') return { x: sx, y: sy };
        }
      }
      return null;
    });
    expect(clickPt).not.toBeNull();
    await page.mouse.click(clickPt!.x, clickPt!.y);

    const probePanel = page.locator('[data-testid="surface-probe"]');
    await expect(probePanel).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-testid="probe-topoid"]')).toContainText(/0x[0-9a-f]{16}/i);

    await page.locator('[data-testid="btn-copy-from-id"]').click();
    const editorVal = await page.locator('#cdml-editor').inputValue();
    const fromIdMatch = editorVal.match(/from_id\('[^']+'\)/);
    expect(fromIdMatch, `Expected single-quoted from_id(...) in editor, got tail: ${editorVal.slice(-120)}`).not.toBeNull();
    const copiedExpr = fromIdMatch![0];

    // Load a named B-Rep doc with the copied from_id(...) expression inside a live <probe face-predicate="..."/>
    // AND verify the actual clicked model compiles cleanly if we splice the probe onto its target.
    const cleanEval = await page.evaluate(async (expr) => {
      const targetDoc = (document.getElementById('cdml-editor') as HTMLTextAreaElement).value.replace(expr, '');
      const targetMatch = targetDoc.match(/<(?:implicit|brep|csg)\s+id="([^"]+)"/);
      const targetId = targetMatch ? targetMatch[1] : 'logo_torus';
      const withProbe = targetDoc.replace(
        '</body>',
        `  <probe id="copied_probe" type="face-mean" target="${targetId}" face-predicate="${expr}" quantity="1"/>\n  </body>`
      );
      const res = await (window as any).__evaluateCdml(withProbe);
      // Restore original doc so evalCount check below starts cleanly
      await (window as any).__evaluateCdml(targetDoc);
      return { status: res?.status ?? -1, diagnostic: res?.diagnostic ?? '' };
    }, copiedExpr);
    expect(cleanEval.status, `Copied ${copiedExpr} failed live CDML eval: ${cleanEval.diagnostic}`).toBe(0);

    // Verify evalCount stays 1 across ALL zero-re-eval exports!
    const evalBefore = await page.evaluate(async () => (await (window as any).__cadBridge.getEvalCount()).evalCount);

    await page.evaluate(async () => {
      const b = (window as any).__cadBridge;
      await b.exportCDMLStep();
      await b.exportCDMLStl();
      await b.renderCDMLImage({ format: 'png', viewPreset: 'iso', width: 256, height: 192 });
      await b.exportCDMLSvg('iso', 0, true);
      await b.exportCDMLDxf('iso', 0, true);
      await b.renderCDMLSectionImage({ mode: '2d', origin: [0, 0, 8], normal: [0, 0, 1], width: 256, height: 192 });
      await b.renderCDMLSectionImage({ mode: 'cutaway3d', origin: [0, 0, 8], normal: [0, 0, 1], width: 256, height: 192 });
    });

    const evalAfter = await page.evaluate(async () => (await (window as any).__cadBridge.getEvalCount()).evalCount);
    expect(evalAfter).toBe(evalBefore);
    await expect(page.locator('[data-testid="pipeline-eval-count"]')).toHaveText(`evals: ${evalBefore}`);

    // Unified Export modal switches between Raster, Vector, and 3D Model with Sliced section toggle
    await page.locator('[data-testid="btn-screenshot"]').click();
    await expect(page.locator('[data-testid="capture-modal"]')).toBeVisible();
    await expect(page.locator('[data-testid="cap-type-raster"]')).toBeVisible();
    await expect(page.locator('[data-testid="cap-type-vector"]')).toBeVisible();
    await expect(page.locator('[data-testid="cap-type-3d"]')).toBeVisible();
    await page.locator('[data-testid="cap-type-3d"]').click();
    await expect(page.locator('[data-testid="cap-fmt-step"]')).toBeVisible();
    await expect(page.locator('[data-testid="cap-fmt-stl"]')).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('Responsive Zero-Overflow (1280x800, 390x844) and Embed Cleanliness', async ({ page }) => {
    // Desktop: minimal floating islands, <= 5 dock icons, zero top/bottom chrome bars
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await page.waitForFunction(() => (window as any).__cadViewer?.meshManager?.getTriangleCount() > 0, { timeout: 20000 });
    let overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    await expect(page.locator('#pipeline-rail')).toHaveCount(0);
    await expect(page.locator('#export-bar')).toHaveCount(0);
    await expect(page.locator('#viewport-dock')).toBeVisible();
    await expect(page.locator('[data-testid="viewport-telemetry"]')).toBeVisible();
    await expect(page.locator('[data-testid="surface-probe"]')).toBeHidden();
    await expect(page.locator('#section-inspector-panel')).toBeHidden();

    // Mobile resting + floating list + full-screen code
    await page.setViewportSize({ width: 390, height: 844 });
    overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    await page.locator('[data-testid="btn-mobile-tools"]').click();
    overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    await page.locator('[data-testid="expand-toggle"]').click();
    overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);

    // Embed cleanliness
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?embed=true');
    await page.waitForFunction(() => (window as any).__cadViewer?.meshManager?.getTriangleCount() > 0, { timeout: 20000 });
    await expect(page.locator('#pipeline-rail')).toHaveCount(0);
    await expect(page.locator('#export-bar')).toHaveCount(0);
    await expect(page.locator('[data-testid="viewport-stats"]')).toBeHidden();
    await expect(page.locator('[data-testid="telemetry-runtime"]')).toBeHidden();
    await expect(page.locator('[data-testid="surface-probe"]')).toBeHidden();
    await expect(page.locator('#code-pane')).toBeHidden();
  });

  test('Multi-Part Assembly: bolted_flange_clamp BOM telemetry, zero-re-eval Explode slider, and multi-body STEP export', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?cdml=/examples/assemblies/bolted_flange_clamp.cdml');
    await page.waitForFunction(() => (window as any).__cadViewer?.meshManager?.getTriangleCount() > 0, { timeout: 25000 });

    // Passive telemetry shows BOM part count & total mass
    const massTxt = await page.locator('#telemetry-mass').textContent();
    expect(massTxt).toContain('3 parts');
    expect(massTxt).toContain('g');

    // View popover exposes Explode slider ONLY for assemblies; dragging updates explode trails with zero CDML re-eval
    const beforeEval = await page.evaluate(() => (window as any).__cadBridge.getEvalCount());
    await page.locator('[data-testid="btn-view-menu"]').click();
    await expect(page.locator('[data-testid="view-explode-section"]')).toBeVisible();
    await page.locator('[data-testid="view-mode-shaded"]').click();

    await page.locator('[data-testid="input-assembly-explode"]').evaluate((el: HTMLInputElement) => {
      el.value = '100';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForFunction(() => Boolean((window as any).__cadViewer?.meshManager?.explodeTrailLines?.visible), { timeout: 10000 });

    const afterEval = await page.evaluate(() => (window as any).__cadBridge.getEvalCount());
    expect(afterEval.evalCount).toBe(beforeEval.evalCount);

    // Multi-body AP214 STEP export includes assembly occurrence & transform entities
    const stepStr = await page.evaluate(() => (window as any).__exportStep());
    expect(stepStr).toContain('NEXT_ASSEMBLY_USAGE_OCCURRENCE');
    expect(stepStr).toContain('ITEM_DEFINED_TRANSFORMATION');
  });

});
