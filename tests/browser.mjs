import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const FIXTURES = path.join(ROOT, "tests", "fixtures");
const BASE = "http://localhost:3070";

try {
  const response = await fetch(BASE);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
} catch {
  console.error(
    `Dev server is not running at ${BASE}. Start it with "pnpm dev" first.`,
  );
  process.exit(1);
}

const browser = await chromium.launch({ channel: "chrome" });
const failures = [];

async function createHandle(options = {}) {
  const {
    clipboard = false,
    initScript,
    ...contextOptions
  } = options;
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    ...contextOptions,
  });
  if (clipboard) {
    await context.grantPermissions(
      ["clipboard-read", "clipboard-write"],
      { origin: BASE },
    );
  }
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  watchPage(page, errors);
  return { context, page, errors };
}

function watchPage(page, errors, label = "page") {
  page.on("pageerror", (error) => {
    console.log(`${label} PAGEERROR`, error);
    errors.push(String(error));
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      console.log(`${label} CONSOLE`, message.text());
      errors.push(message.text());
    }
  });
}

function assertNoErrors(errors, label) {
  assert.deepEqual(errors, [], `${label} console/page errors`);
}

async function withHandle(options, fn) {
  const handle = await createHandle(options);
  try {
    await fn(handle);
    assertNoErrors(handle.errors, "page");
  } finally {
    await handle.context.close();
  }
}

const button = (page, name) =>
  page.getByRole("button", { name, exact: true }).last();
const click = async (page, name) => {
  await button(page, name).click();
};
const tools = (page) => page.locator('aside[aria-label="Tools"]');
const welcome = (page) =>
  page.getByRole("region", { name: "Welcome" });
const menu = (page) =>
  page.getByRole("menu", { name: "File menu" });
const shot = async (page, name) => {
  await page.screenshot({ path: `/tmp/onto7-${name}.png` });
};
const noHorizontalScroll = async (page) => {
  const dims = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
  }));
  assert.ok(
    dims.scrollWidth <= dims.innerWidth + 1 &&
      dims.bodyWidth <= dims.innerWidth + 1,
    `horizontal scroll detected: ${JSON.stringify(dims)}`,
  );
};
const waitSaved = async (page) => {
  await page.waitForSelector('[data-save-status="Saved locally"]', {
    state: "attached",
    timeout: 10000,
  });
};
const waitForClass = async (page, name) => {
  await page
    .getByRole("button", { name: `class ${name}`, exact: true })
    .waitFor();
};
const layerButton = (page, layer) =>
  page.locator(`button[data-layer="${layer}"]`);
const isLayerOn = async (page, layer) =>
  (await layerButton(page, layer).getAttribute("aria-pressed")) === "true";
const toggleLayer = async (page, layer) => {
  const before = await isLayerOn(page, layer);
  await layerButton(page, layer).click();
  await page.waitForFunction(
    ({ layer, expected }) =>
      document
        .querySelector(`button[data-layer="${layer}"]`)
        ?.getAttribute("aria-pressed") === expected,
    { layer, expected: String(!before) },
  );
};
const nodeButton = (page, kind, name) =>
  page.getByRole("button", { name: `${kind} ${name}`, exact: true });
const edgeLabel = (page, label) =>
  page.getByRole("button", { name: label, exact: true });
const readStatedPaths = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main svg g.wire:not(.inferred)")]
      .map((group) => ({
        id: group.getAttribute("data-edge-id") ?? "",
        d:
          group
            .querySelector("path[data-part='trace']")
            ?.getAttribute("d") ?? "",
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
const parseCubicPath = (d) => {
  const nums = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  assert.equal(nums.length, 8, `single cubic path has 8 numbers: ${d}`);
  return {
    p0: { x: nums[0], y: nums[1] },
    c1: { x: nums[2], y: nums[3] },
    c2: { x: nums[4], y: nums[5] },
    p1: { x: nums[6], y: nums[7] },
  };
};
const assertSmoothStatedCubic = (d, label = "near-straight stated cubic") => {
  assert.equal(
    (d.match(/[A-Z]/g) ?? []).join(""),
    "MC",
    `${label}: exactly one M then one C: ${d}`,
  );
  assert.ok(!/[LQ]/.test(d), `${label}: no straight/quadratic commands: ${d}`);
  const { p0, c1, c2, p1 } = parseCubicPath(d);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    assert.ok(Math.abs(c1.y - p0.y) < 0.011, `${label}: horizontal start tangent`);
    assert.ok(Math.abs(c2.y - p1.y) < 0.011, `${label}: horizontal end tangent`);
    assert.ok(Math.abs(c1.x - (p0.x + dx / 3)) < 0.011, `${label}: c1 at the first third`);
    assert.ok(Math.abs(c2.x - (p1.x - dx / 3)) < 0.011, `${label}: c2 at the second third`);
  } else {
    assert.ok(Math.abs(c1.x - p0.x) < 0.011, `${label}: vertical start tangent`);
    assert.ok(Math.abs(c2.x - p1.x) < 0.011, `${label}: vertical end tangent`);
    assert.ok(Math.abs(c1.y - (p0.y + dy / 3)) < 0.011, `${label}: c1 at the first third`);
    assert.ok(Math.abs(c2.y - (p1.y - dy / 3)) < 0.011, `${label}: c2 at the second third`);
  }
  return { p0, c1, c2, p1 };
};
const assertGentleInferredArc = (d, label = "inferred arc") => {
  const { p0, c1, c2, p1 } = parseCubicPath(d);
  const vx = p1.x - p0.x;
  const vy = p1.y - p0.y;
  const length = Math.hypot(vx, vy);
  assert.ok(length > 1e-6, `${label}: nonzero chord`);
  const nx = -vy / length;
  const ny = vx / length;
  const b1 = (c1.x - p0.x) * nx + (c1.y - p0.y) * ny;
  const b2 = (c2.x - p0.x) * nx + (c2.y - p0.y) * ny;
  assert.ok(Math.abs(b1) > 1e-3, `${label}: curved control 1`);
  assert.ok(Math.sign(b1) === Math.sign(b2), `${label}: one bow sign`);
  assert.ok(Math.abs(b1 - b2) < 0.05, `${label}: shared bow offset`);
  assert.ok(Math.abs(b1) <= length * 0.28 + 0.05, `${label}: c1 bow cap`);
  assert.ok(Math.abs(b2) <= length * 0.28 + 0.05, `${label}: c2 bow cap`);
  const along = (p) =>
    ((p.x - p0.x) * vx + (p.y - p0.y) * vy) / length;
  assert.ok(
    Math.abs(along(c1) - length / 3) < 0.05,
    `${label}: c1 at chord third`,
  );
  assert.ok(
    Math.abs(along(c2) - (2 * length) / 3) < 0.05,
    `${label}: c2 at chord third`,
  );
};
const opacity = async (locator) =>
  Number(await locator.evaluate((el) => getComputedStyle(el).opacity));
const dimmedCount = (page) =>
  page.locator('[data-dimmed="true"]').count();
const settle = async (page) => {
  await page.waitForTimeout(180);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.waitForTimeout(160);
};
const infoText = async (page) =>
  (await page.locator('[class*="infoBar"]').textContent()) ?? "";
const clickEmptyBoard = async (page) => {
  const point = await page.evaluate(() => {
    const board = document.querySelector("main");
    if (!board) return null;
    const rect = board.getBoundingClientRect();
    for (let fy = 0.2; fy <= 0.8; fy += 0.1) {
      for (let fx = 0.12; fx <= 0.88; fx += 0.08) {
        const x = rect.left + rect.width * fx;
        const y = rect.top + rect.height * fy;
        if (document.elementFromPoint(x, y) === board) {
          return { x, y };
        }
      }
    }
    return null;
  });
  assert.ok(point, "empty canvas point available");
  await page.mouse.click(point.x, point.y);
  await page.waitForFunction(
    () =>
      document.querySelectorAll("button.plate.selected, button.edge.selected")
        .length === 0,
  );
};
const waitFormDetached = async (page) => {
  await page.locator("form").waitFor({ state: "detached" });
};
const openTitleMenu = async (page) => {
  await page.locator("button[data-file-menu-trigger]").click();
  await menu(page).waitFor();
  return menu(page);
};
const chooseMenu = async (page, name) => {
  const m = await openTitleMenu(page);
  await m.getByRole("button", { name, exact: true }).click();
};
const exportJson = async (page) => {
  const m = await openTitleMenu(page);
  const downloadPromise = page.waitForEvent("download");
  await m.getByRole("button", { name: "Export JSON", exact: true }).click();
  return downloadPromise;
};
const topChrome = (page) => page.locator('[data-top-chrome="true"]');
const topBand = (page) =>
  page.evaluate(() =>
    Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue(
        "--top-chrome-h",
      ),
    ),
  );
const worldScale = (page) =>
  page.evaluate(() => {
    const world = document.querySelector("main > div");
    if (!world) return null;
    const match = /matrix\(([^)]+)\)/.exec(getComputedStyle(world).transform);
    if (!match) return null;
    const [a, b] = match[1].split(",").map(Number);
    return Math.hypot(a, b);
  });
const expectCardShadow = async (locator, label) => {
  const shadow = await locator.evaluate((el) => getComputedStyle(el).boxShadow);
  assert.ok(shadow !== "none", `${label} has a shadow`);
  assert.ok(
    shadow.includes("0px 24px 48px") &&
      shadow.includes("rgba(45, 63, 29, 0.16)"),
    `${label} uses --shadow-card: ${shadow}`,
  );
};
const replaceCandidate = async (page, title = /Open ".*"\?/) => {
  const dialog = page.getByRole("dialog", { name: title });
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Replace", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
};
const importFile = async (page, file) => {
  await page.locator('input[type="file"]').setInputFiles(file);
};
const discardIfAsked = async (page) => {
  const dialog = page.getByRole("dialog", {
    name: "Discard unsaved changes?",
  });
  if (await dialog.count()) {
    await dialog
      .getByRole("button", { name: "Discard", exact: true })
      .click();
    await dialog.waitFor({ state: "detached" });
  }
};
const cancelForm = async (page) => {
  const form = page.locator("form");
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await discardIfAsked(page);
  await form.waitFor({ state: "detached" });
};
const addClass = async (page, name) => {
  await tools(page)
    .getByRole("button", { name: "Add class", exact: true })
    .click();
  const form = page.locator("form");
  await form.waitFor();
  await form.getByLabel("Name", { exact: true }).fill(name);
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await waitFormDetached(page);
  await waitForClass(page, name);
};
const openConnectMenu = async (page, label) => {
  await page.getByRole("button", { name: label, exact: true }).click();
  await page.getByRole("button", { name: "Add connection", exact: true }).click();
  await page.waitForTimeout(40);
};
const connectClass = async (page, from, to, property) => {
  await openConnectMenu(page, `class ${from}`);
  await page.getByRole("button", { name: "Connect class", exact: true }).click();
  const form = page.locator("form");
  await form.waitFor();
  await form.getByLabel("Property", { exact: true }).fill(property);
  await form.getByLabel("To", { exact: true }).selectOption({ label: to });
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await waitFormDetached(page);
};
const addIndividual = async (page, className, name) => {
  await openConnectMenu(page, `class ${className}`);
  await page.getByRole("button", { name: "Add individual", exact: true }).click();
  const form = page.locator("form");
  await form.waitFor();
  await form.getByLabel("Name", { exact: true }).fill(name);
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await waitFormDetached(page);
  await page
    .getByRole("button", { name: `individual ${name}`, exact: true })
    .waitFor();
};
const addFact = async (page, subject, property, object) => {
  await openConnectMenu(page, `individual ${subject}`);
  await page.getByRole("button", { name: "Add fact", exact: true }).click();
  const form = page.locator("form");
  await form.waitFor();
  await form.getByLabel("Property", { exact: true }).selectOption({ label: property });
  await form.getByLabel("Object", { exact: true }).selectOption({ label: object });
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await waitFormDetached(page);
};
const loadSample = async (page, menuLabel, title) => {
  await chooseMenu(page, menuLabel);
  await replaceCandidate(page, title);
};
const loadFixture = async (page, fixtureFile, title) => {
  await importFile(page, path.join(FIXTURES, fixtureFile));
  await replaceCandidate(page, title);
};
const boxesClose = async (before, after, label) => {
  for (const [key, a] of Object.entries(before)) {
    const b = after[key];
    assert.ok(b, `${label}: missing box for ${key}`);
    assert.ok(Math.abs(a.x - b.x) <= 1, `${label}: ${key} x moved`);
    assert.ok(Math.abs(a.y - b.y) <= 1, `${label}: ${key} y moved`);
    assert.ok(Math.abs(a.width - b.width) <= 1, `${label}: ${key} width changed`);
    assert.ok(Math.abs(a.height - b.height) <= 1, `${label}: ${key} height changed`);
  }
};
const classBoxes = async (page, names) => {
  const result = {};
  for (const name of names) {
    result[name] = await page
      .getByRole("button", { name: `class ${name}`, exact: true })
      .boundingBox();
  }
  return result;
};
const centerOf = (box) => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});
const isInsideBox = (inner, outer) =>
  inner.x >= outer.x - 1 &&
  inner.y >= outer.y - 1 &&
  inner.x + inner.width <= outer.x + outer.width + 1 &&
  inner.y + inner.height <= outer.y + outer.height + 1;

function assertRoundedOrthogonalPath(d) {
  assert.ok(d.startsWith("M"), `path starts with M: ${d}`);
  assert.ok(
    /^[MLQ0-9 .-]+$/.test(d),
    `path uses only M/L/Q and numbers: ${d}`,
  );
  const tokens = d.match(/[MLQ]|-?\d+(?:\.\d+)?/g) ?? [];
  let i = 0;
  let current = null;
  const lines = [];
  const corners = [];
  while (i < tokens.length) {
    const cmd = tokens[i++];
    if (cmd === "M") {
      current = { x: Number(tokens[i++]), y: Number(tokens[i++]) };
    } else if (cmd === "L") {
      const to = { x: Number(tokens[i++]), y: Number(tokens[i++]) };
      lines.push({ from: current, to });
      current = to;
    } else if (cmd === "Q") {
      const via = { x: Number(tokens[i++]), y: Number(tokens[i++]) };
      const to = { x: Number(tokens[i++]), y: Number(tokens[i++]) };
      corners.push({ from: current, via, to });
      current = to;
    } else {
      assert.fail(`unexpected path command ${cmd} in ${d}`);
    }
  }
  assert.ok(current, `path has an end: ${d}`);
  for (const line of lines) {
    const dx = Math.abs(line.to.x - line.from.x);
    const dy = Math.abs(line.to.y - line.from.y);
    assert.ok(dx < 0.011 || dy < 0.011, `axis-aligned segment in ${d}`);
  }
  for (const corner of corners) {
    const inV = Math.abs(corner.via.x - corner.from.x) < 0.011;
    const inH = Math.abs(corner.via.y - corner.from.y) < 0.011;
    const outV = Math.abs(corner.to.x - corner.via.x) < 0.011;
    const outH = Math.abs(corner.to.y - corner.via.y) < 0.011;
    assert.ok(inV || inH, `rounded corner inbound axis in ${d}`);
    assert.ok(outV || outH, `rounded corner outbound axis in ${d}`);
    assert.ok(inV === outH, `corner turns 90 degrees in ${d}`);
  }
  return { lines, corners };
}

async function startup(page, status = "Saved locally") {
  await page.goto(BASE);
  await page.locator("main").waitFor({ timeout: 10000 });
  if (status === "Memory only") {
    await button(page, "Memory only").waitFor({ timeout: 10000 });
  } else {
    await waitSaved(page);
  }
}

async function scenario(name, fn) {
  console.log(`\n=== ${name}`);
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push({ name, error });
    console.error(`FAIL ${name}`);
    console.error(error);
  }
}

await scenario("A — shared-property journey", async () => {
  await withHandle({}, async ({ page, context }) => {
    void context;
    await startup(page);
    await welcome(page).getByRole("button", { name: "Try Example", exact: true }).waitFor();
    assert.equal(
      await welcome(page).getByRole("button", { name: "Try Drinks", exact: true }).count(),
      0,
    );
    assert.equal(
      await welcome(page).getByRole("button", { name: "Try Pets", exact: true }).count(),
      0,
    );
    await waitSaved(page);
    await noHorizontalScroll(page);
    await shot(page, "A-welcome");

    await openTitleMenu(page);
    await menu(page).getByRole("button", { name: "New graph", exact: true }).click();
    const newDialog = page.getByRole("dialog", { name: "Start a new graph?" });
    await newDialog.waitFor();
    assert.ok((await newDialog.textContent()).includes("0 classes"));
    await newDialog.getByRole("button", { name: "Replace", exact: true }).click();
    await newDialog.waitFor({ state: "detached" });
    await welcome(page).waitFor();

    for (const name of ["Person", "Pet", "Water"]) {
      await addClass(page, name);
    }
    assert.ok((await page.locator("body").textContent()).includes("3 classes"));

    await openConnectMenu(page, "class Person");
    assert.equal(
      await page
        .getByRole("button", { name: "Add individual", exact: true })
        .locator(".lucide-dog")
        .count(),
      1,
    );
    await page.getByRole("button", { name: "Connect class", exact: true }).click();
    let form = page.locator("form");
    await form.waitFor();
    await form.getByLabel("Property", { exact: true }).fill("drinks");
    await form.getByLabel("To", { exact: true }).selectOption({ label: "Water" });
    assert.ok((await form.textContent()).includes("Person —drinks→ Water"));
    await shot(page, "A-connect-form");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await waitFormDetached(page);
    await page
      .getByRole("button", { name: "property Person drinks Water", exact: true })
      .waitFor();

    await openConnectMenu(page, "class Pet");
    await page.getByRole("button", { name: "Connect class", exact: true }).click();
    form = page.locator("form");
    await form.waitFor();
    await form.getByLabel("Property", { exact: true }).fill("drinks");
    const hint = await form.textContent();
    assert.match(hint, /existing property/i);
    assert.ok(hint.includes("Person → Water"));
    await form.getByLabel("To", { exact: true }).selectOption({ label: "Water" });
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await waitFormDetached(page);
    await page
      .getByRole("button", { name: "property Pet drinks Water", exact: true })
      .waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "property Person drinks Water", exact: true })
        .count(),
      1,
    );
    const counts = await page.locator("body").textContent();
    assert.ok(counts.includes("1 property") && counts.includes("2 connections"));
    for (const name of ["Person", "Pet"]) {
      const label = page.getByRole("button", {
        name: `property ${name} drinks Water`,
        exact: true,
      });
      assert.equal((await label.textContent())?.trim(), "drinks");
      assert.ok(
        !((await label.getAttribute("title")) ?? "").includes("connections"),
      );
    }
    assert.equal(
      await page
        .locator('main [aria-label*="connections"], main [title*="connections"]')
        .count(),
      0,
    );
    assert.equal(await page.getByText(/^·\s*2$/).count(), 0);

    await openConnectMenu(page, "class Pet");
    await page.getByRole("button", { name: "Connect class", exact: true }).click();
    form = page.locator("form");
    await form.waitFor();
    await form.getByLabel("Property", { exact: true }).fill("drinks");
    await form.getByLabel("To", { exact: true }).selectOption({ label: "Water" });
    await form.getByRole("alert").waitFor();
    assert.match(await form.getByRole("alert").textContent(), /already applies to Pet → Water/);
    await cancelForm(page);
    assert.equal(
      await page
        .getByRole("button", { name: "property Pet drinks Water", exact: true })
        .count(),
      1,
    );

    await page
      .getByRole("button", { name: "property Person drinks Water", exact: true })
      .click();
    await click(page, "Edit");
    form = page.locator("form");
    await form.waitFor();
    assert.ok((await form.textContent()).includes("Class connections (2)"));
    await form.getByLabel("Name", { exact: true }).fill("consumes");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await waitFormDetached(page);
    await page
      .getByRole("button", { name: "property Person consumes Water", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "property Pet consumes Water", exact: true })
      .waitFor();
    assert.ok((await page.locator("body").textContent()).includes("1 property"));
    await page
      .getByRole("button", { name: "property Person consumes Water", exact: true })
      .click();
    await click(page, "Edit");
    form = page.locator("form");
    await form.waitFor();
    await form.getByLabel("Name", { exact: true }).fill("drinks");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await waitFormDetached(page);
    await page
      .getByRole("button", { name: "property Person drinks Water", exact: true })
      .waitFor();

    await connectClass(page, "Water", "Person", "isDrunkBy");
    await page
      .getByRole("button", { name: "property Water isDrunkBy Person", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "property Person drinks Water", exact: true })
      .click();
    await click(page, "Edit");
    form = page.locator("form");
    await form.waitFor();
    await form.getByLabel("Transitive", { exact: true }).check();
    await form.getByLabel("Inverse of", { exact: true }).selectOption({ label: "isDrunkBy" });
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await waitFormDetached(page);
    await page
      .getByRole("button", { name: "property Person drinks Water", exact: true })
      .click();
    await click(page, "Edit");
    form = page.locator("form");
    await form.waitFor();
    assert.equal(await form.getByLabel("Transitive", { exact: true }).isChecked(), true);
    assert.equal(
      await form.getByLabel("Inverse of", { exact: true }).locator("option:checked").textContent(),
      "isDrunkBy",
    );
    await cancelForm(page);

    await page
      .getByRole("button", { name: "property Pet drinks Water", exact: true })
      .click();
    await click(page, "Remove");
    let dialog = page.getByRole("dialog", { name: "Remove connection?" });
    await dialog.waitFor();
    assert.equal(await dialog.getByText(/Also delete property/).count(), 0);
    await dialog.getByRole("button", { name: "Remove connection", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(await page.getByRole("status").textContent(), "Removed");
    await page
      .getByRole("button", { name: "property Pet drinks Water", exact: true })
      .waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "property Person drinks Water", exact: true })
      .waitFor();
    assert.ok((await page.locator("body").textContent()).includes("2 connections"));
    await waitSaved(page);
    await shot(page, "A-shared-property");
  });
});

await scenario("B — individuals, facts, layers and removal scopes", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);
    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");
    await page.getByRole("button", { name: "class Person", exact: true }).waitFor();

    const beforeToggle = await classBoxes(page, ["Person", "Pet", "Water"]);
    await toggleLayer(page, "individuals");
    await page.getByRole("button", { name: "individual Tom", exact: true }).waitFor();
    await page
      .getByRole("button", { name: "individual Rex", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "individual Aqua", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "fact Tom drinks Aqua", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "fact Rex drinks Aqua", exact: true })
      .waitFor();
    await boxesClose(beforeToggle, await classBoxes(page, ["Person", "Pet", "Water"]), "toggle on");
    await toggleLayer(page, "individuals");
    await page
      .getByRole("button", { name: "individual Tom", exact: true })
      .waitFor({ state: "detached" });
    await boxesClose(beforeToggle, await classBoxes(page, ["Person", "Pet", "Water"]), "toggle off");

    await addIndividual(page, "Person", "Mia");
    await page
      .getByRole("button", { name: "individual Mia", exact: true })
      .waitFor();
    await page.getByRole("button", { name: "individual Mia", exact: true }).click();
    await click(page, "Edit");
    let form = page.locator("form");
    await form.waitFor();
    const formText = await form.textContent();
    assert.ok(formText.includes("Classes") && formText.includes("Person"));
    await cancelForm(page);

    await openConnectMenu(page, "individual Mia");
    assert.equal(
      await page
        .getByRole("button", { name: "Add membership", exact: true })
        .locator(".lucide-dog")
        .count(),
      1,
    );
    await page.getByRole("button", { name: "Add fact", exact: true }).click();
    form = page.locator("form");
    await form.waitFor();
    await form.getByLabel("Property", { exact: true }).selectOption({ label: "drinks" });
    await form.getByLabel("Object", { exact: true }).selectOption({ label: "Aqua" });
    const hint = await form.textContent();
    assert.ok(hint.includes('"drinks" applies to:'));
    assert.ok(hint.includes("Person → Water") && hint.includes("Pet → Water"));
    await shot(page, "B-fact-hint");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await waitFormDetached(page);
    await page
      .getByRole("button", { name: "fact Mia drinks Aqua", exact: true })
      .waitFor();

    await addClass(page, "Dog");
    await addIndividual(page, "Dog", "Rex2");
    await openConnectMenu(page, "individual Rex2");
    await page.getByRole("button", { name: "Add fact", exact: true }).click();
    form = page.locator("form");
    await form.waitFor();
    await form.getByLabel("Property", { exact: true }).selectOption({ label: "drinks" });
    await form.getByLabel("Object", { exact: true }).selectOption({ label: "Aqua" });
    const warning = await form.textContent();
    assert.ok(warning.includes("Types differ or are missing"));
    assert.ok(warning.includes("You can still save"));
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await waitFormDetached(page);
    await page
      .getByRole("button", { name: "fact Rex2 drinks Aqua", exact: true })
      .waitFor();
    await toggleLayer(page, "individuals");
    await page
      .getByRole("button", { name: "individual Mia", exact: true })
      .waitFor({ state: "detached" });
    assert.equal(
      await page
        .getByRole("button", { name: "fact Mia drinks Aqua", exact: true })
        .count(),
      0,
    );

    await toggleLayer(page, "individuals");
    await page.getByRole("button", { name: "individual Mia", exact: true }).click();
    await click(page, "Edit");
    form = page.locator("form");
    await form.waitFor();
    await form.getByRole("button", { name: "Person", exact: true }).click();
    form = page.locator("form");
    await form.waitFor();
    assert.equal(await form.locator("strong").first().textContent(), "Edit membership");
    await form.getByLabel("Class", { exact: true }).selectOption({ label: "Pet" });
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await waitFormDetached(page);
    await page
      .getByRole("button", { name: "membership Mia Pet", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "membership Mia Pet", exact: true })
      .click();
    await click(page, "Remove");
    let dialog = page.getByRole("dialog", { name: "Remove membership?" });
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Remove membership", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "individual Mia", exact: true })
      .waitFor();
    assert.ok(
      (await page
        .getByRole("button", { name: "individual Mia", exact: true })
        .textContent()).includes("No class"),
    );

    await toggleLayer(page, "individuals");
    await page.getByRole("button", { name: "class Water", exact: true }).click();
    await click(page, "Remove");
    dialog = page.getByRole("dialog", { name: "Remove class?" });
    await dialog.waitFor();
    const removeClassText = await dialog.textContent();
    assert.ok(removeClassText.includes("Person → drinks → Water"));
    assert.ok(removeClassText.includes("Pet → drinks → Water"));
    assert.ok(!removeClassText.includes("Tom drinks Aqua"));
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(
      await page.getByRole("button", { name: "class Water", exact: true }).count(),
      1,
    );

    await page
      .getByRole("button", { name: "property Person drinks Water", exact: true })
      .click();
    await click(page, "Edit");
    form = page.locator("form");
    await form.waitFor();
    await form.getByRole("button", { name: "Delete property", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Delete property?" });
    await dialog.waitFor();
    const deleteText = await dialog.textContent();
    assert.ok(deleteText.includes("Remove connection Person → drinks → Water"));
    assert.ok(deleteText.includes("Remove connection Pet → drinks → Water"));
    assert.ok(deleteText.includes("Remove fact Tom drinks Aqua"));
    assert.ok(deleteText.includes("Remove fact Mia drinks Aqua"));
    await shot(page, "B-remove-property-hidden");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "property Person drinks Water", exact: true })
      .click();
    await click(page, "Edit");
    form = page.locator("form");
    await form.waitFor();
    await form.getByRole("button", { name: "Delete property", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Delete property?" });
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Delete property", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "property Person drinks Water", exact: true })
      .waitFor({ state: "detached" });
    await toggleLayer(page, "individuals");
    await page.getByRole("button", { name: "individual Tom", exact: true }).waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "fact Tom drinks Aqua", exact: true })
        .count(),
      0,
    );

    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");
    await toggleLayer(page, "individuals");
    await page
      .getByRole("button", { name: "fact Tom drinks Aqua", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "property Pet drinks Water", exact: true })
      .click();
    await click(page, "Remove");
    dialog = page.getByRole("dialog", { name: "Remove connection?" });
    await dialog.waitFor();
    assert.equal(await dialog.getByText(/Also delete property/).count(), 0);
    await dialog.getByRole("button", { name: "Remove connection", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "property Person drinks Water", exact: true })
      .click();
    await click(page, "Remove");
    dialog = page.getByRole("dialog", { name: "Remove connection?" });
    await dialog.waitFor();
    await dialog.getByLabel(/Also delete property "drinks" \(2 facts\)/).waitFor();
    await dialog.getByRole("button", { name: "Remove connection", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await tools(page).getByRole("button", { name: "Properties", exact: true }).click();
    let panel = page.getByRole("dialog", { name: "Properties" });
    await panel.waitFor();
    assert.ok((await panel.textContent()).includes("No class connections"));
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "fact Tom drinks Aqua", exact: true })
      .waitFor();
    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");
    await page
      .getByRole("button", { name: "property Pet drinks Water", exact: true })
      .click();
    await click(page, "Remove");
    dialog = page.getByRole("dialog", { name: "Remove connection?" });
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Remove connection", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "property Person drinks Water", exact: true })
      .click();
    await click(page, "Remove");
    dialog = page.getByRole("dialog", { name: "Remove connection?" });
    await dialog.waitFor();
    const checkbox = dialog.getByLabel(/Also delete property "drinks" \(2 facts\)/);
    await checkbox.waitFor();
    await checkbox.check();
    await dialog.getByRole("button", { name: "Remove connection", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "property Person drinks Water", exact: true })
      .waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "fact Tom drinks Aqua", exact: true })
      .waitFor({ state: "detached" });
    await page.getByRole("button", { name: "class Person", exact: true }).waitFor();
    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");

    await tools(page).getByRole("button", { name: "Properties", exact: true }).click();
    panel = page.getByRole("dialog", { name: "Properties" });
    await panel.waitFor();
    let panelText = await panel.textContent();
    assert.ok(panelText.includes("drinks"));
    assert.ok(panelText.includes("Person → Water"));
    assert.ok(panelText.includes("Pet → Water"));
    await shot(page, "B-properties");
    await panel.getByLabel("Search properties", { exact: true }).fill("pet");
    panelText = await panel.textContent();
    assert.ok(panelText.includes("drinks"));
    await panel.getByLabel("Search properties", { exact: true }).fill("zzzz");
    assert.ok((await panel.textContent()).includes("No matches"));
    await panel.getByLabel("Search properties", { exact: true }).fill("");
    await panel.getByRole("button", { name: /Pet → Water/, exact: false }).click();
    await panel.waitFor({ state: "detached" });
    assert.equal(
      await page
        .getByRole("button", { name: "property Pet drinks Water", exact: true })
        .evaluate((el) => el.classList.contains("selected")),
      true,
    );
    await tools(page).getByRole("button", { name: "Properties", exact: true }).click();
    panel = page.getByRole("dialog", { name: "Properties" });
    await panel.waitFor();
    await panel.getByRole("button", { name: /drinks/, exact: false }).first().click();
    form = page.locator("form");
    await form.waitFor();
    assert.equal(await form.locator("strong").first().textContent(), "Edit property · drinks");
    await cancelForm(page);

    await tools(page).getByRole("button", { name: "Find", exact: true }).click();
    let find = page.getByRole("dialog", { name: "Find" });
    await find.waitFor();
    await find.getByLabel("Search by name", { exact: true }).fill("Tom");
    await find.getByRole("button", { name: /Tom/, exact: false }).click();
    await find.waitFor({ state: "detached" });
    const tom = page.getByRole("button", { name: "individual Tom", exact: true });
    await tom.waitFor();
    assert.equal(await tom.evaluate((el) => el.classList.contains("selected")), true);
    const board = await page.locator("main").boundingBox();
    const tomCenter = centerOf(await tom.boundingBox());
    const boardCenter = centerOf(board);
    assert.ok(Math.abs(tomCenter.x - boardCenter.x) <= 2);
    assert.ok(Math.abs(tomCenter.y - boardCenter.y) <= 2);

    await tools(page).getByRole("button", { name: "Find", exact: true }).click();
    find = page.getByRole("dialog", { name: "Find" });
    await find.waitFor();
    await find.getByLabel("Search by name", { exact: true }).fill("drinks");
    await find.getByRole("button", { name: /drinks/, exact: false }).click();
    await find.waitFor({ state: "detached" });
    assert.equal(await page.locator(".edge.selected").count(), 1);
    await tools(page).getByRole("button", { name: "Find", exact: true }).click();
    find = page.getByRole("dialog", { name: "Find" });
    await find.waitFor();
    await find.getByLabel("Search by name", { exact: true }).fill("zzzz");
    assert.ok((await find.textContent()).includes("No matches"));
    await find.getByRole("button", { name: "Close Find", exact: true }).click();
    await find.waitFor({ state: "detached" });
    await waitSaved(page);
  });
});

await scenario("C — reasoner and OWL", async () => {
  await withHandle({ clipboard: true }, async ({ page, context }) => {
    void context;
    await startup(page);
    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");

    await addClass(page, "Dog");
    await addIndividual(page, "Dog", "Rex2");
    await addFact(page, "Rex2", "drinks", "Aqua");
    await page
      .getByRole("button", { name: "fact Rex2 drinks Aqua", exact: true })
      .waitFor();
    for (const target of ["Person", "Pet"]) {
      await openConnectMenu(page, "class Dog");
      await page.getByRole("button", { name: "Connect class", exact: true }).click();
      const form = page.locator("form");
      await form.waitFor();
      await form.getByLabel("Relationship", { exact: true }).selectOption({ label: "Disjoint with" });
      await form.getByLabel("To", { exact: true }).selectOption({ label: target });
      await form.getByRole("button", { name: "Save", exact: true }).click();
      await waitFormDetached(page);
    }

    await page.locator("#rail-reason").click();
    let drawer = page.getByRole("dialog", { name: "Reasoner" });
    await drawer.waitFor();
    assert.ok(
      (await drawer.textContent()).includes(
        "Inferred facts appear as dotted curves: green, or red when they take part in a contradiction.",
      ),
    );
    await shot(page, "C-reasoner-idle");
    await drawer.getByRole("button", { name: "Start reasoner", exact: true }).click();
    await drawer.getByRole("button", { name: "Stop reasoner", exact: true }).waitFor();
    // This contradiction has only stated inputs: the unrelated inferred
    // Aqua is a Water must stay green and no issue marker may appear.
    assert.equal(
      await page.locator("main svg g.wire.inferred[data-issue='true']").count(),
      0,
      "a stated-only constraint contradiction does not flag inferences",
    );
    assert.equal(await drawer.locator("[data-issue='true']").count(), 0);
    assert.equal(
      await drawer
        .getByRole("button", { name: /Aqua is a Water/ })
        .locator('[class*="ruleBadge"]')
        .evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(255, 233, 224)",
      "the unrelated inferred Aqua Water badge stays green",
    );
    let drawerText = await drawer.textContent();
    assert.ok(drawerText.includes("The reasoner found 1 new fact and 1 contradiction."));
    assert.equal(
      await page
        .getByRole("button", { name: "inferred type Aqua Water", exact: true })
        .count(),
      1,
    );
    assert.equal(
      await page
        .getByRole("button", { name: /inferred type Rex2 (Person|Pet)/, exact: false })
        .count(),
      0,
    );
    const inferredItem = drawer.getByRole("button", { name: /Aqua is a Water/ });
    await inferredItem.waitFor();
    await inferredItem.click();
    const why = drawer.locator("ol.why");
    await why.waitFor();
    const whyText = await why.textContent();
    assert.ok(whyText.includes("(stated)"));
    assert.ok(whyText.includes("Tom drinks Aqua"));
    await shot(page, "C-reasoner-focus");

    await drawer.getByRole("tab", { name: /Issues/ }).click();
    drawerText = await drawer.textContent();
    assert.ok(drawerText.includes("Rex2 must be a Person or a Pet"));
    const issueButtons = drawer.locator("[role='tabpanel'] button");
    const fixTexts = await issueButtons.allTextContents();
    assert.ok(fixTexts.some((text) => text.includes("Remove Rex2 drinks Aqua")));
    assert.ok(fixTexts.some((text) => text.includes("Remove Rex2 is a Dog")));
    assert.ok(fixTexts.some((text) => text.includes("Remove Nothing can be both")));
    const removeFactFix = drawer
      .locator("[role='tabpanel'] button")
      .filter({ hasText: "Remove Rex2 drinks Aqua" });
    await removeFactFix.click();
    await page
      .getByRole("button", { name: "fact Rex2 drinks Aqua", exact: true })
      .waitFor({ state: "detached" });
    assert.ok((await drawer.textContent()).includes("No issues found."));
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    await addFact(page, "Rex2", "drinks", "Aqua");
    await page
      .getByRole("button", { name: "fact Rex2 drinks Aqua", exact: true })
      .waitFor();
    await page.locator("#rail-reason").click();
    drawer = page.getByRole("dialog", { name: "Reasoner" });
    await drawer.waitFor();
    await drawer.getByRole("tab", { name: /Issues/ }).click();
    assert.ok((await drawer.textContent()).includes("Ways to fix this"));

    await drawer.getByRole("button", { name: "Stop reasoner", exact: true }).click();
    await page
      .getByRole("button", { name: "inferred type Aqua Water", exact: true })
      .waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: "fact Rex2 drinks Aqua", exact: true })
      .waitFor();
    assert.ok(
      (await drawer.textContent()).includes(
        "Inferred facts appear as dotted curves: green, or red when they take part in a contradiction.",
      ),
    );
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "rail-reason");

    await page.locator("#rail-reason").click();
    drawer = page.getByRole("dialog", { name: "Reasoner" });
    await drawer.waitFor();
    await drawer.getByRole("button", { name: "Start reasoner", exact: true }).click();
    await page
      .getByRole("button", { name: "inferred type Aqua Water", exact: true })
      .waitFor();
    await page.locator("#rail-owl").click();
    const owl = page.getByRole("dialog", { name: "OWL" });
    await owl.waitFor();
    assert.equal(await drawer.count(), 0);
    assert.equal(
      await page
        .getByRole("button", { name: "inferred type Aqua Water", exact: true })
        .count(),
      1,
    );
    await page.waitForTimeout(200);
    const pre = page.getByLabel("OWL Turtle", { exact: true });
    const turtle = await pre.textContent();
    assert.ok(turtle.includes("@prefix ex:   <http://example.org/> ."));
    assert.ok(turtle.includes("ex:drinks a owl:ObjectProperty ;"));
    assert.ok(turtle.includes("rdfs:domain [ a owl:Class ; owl:unionOf ( ex:Person ex:Pet ) ] ;"));
    assert.ok(turtle.includes("rdfs:range ex:Water ."));
    assert.ok(!turtle.includes("ex:Aqua a ex:Water"));
    assert.ok(!turtle.includes("ex:Rex2 a ex:Person"));
    assert.ok(!turtle.includes("inferred"));
    await shot(page, "C-owl");
    await owl.getByRole("button", { name: "Copy", exact: true }).click();
    await page.waitForTimeout(120);
    assert.equal(await page.getByRole("status").textContent(), "Turtle copied");
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(clipboard, turtle);
    const downloadPromise = page.waitForEvent("download");
    await owl.getByRole("button", { name: "Download .ttl", exact: true }).click();
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(), "drinks.ttl");
    const fileText = fs.readFileSync(await download.path(), "utf8");
    assert.equal(fileText, turtle);
    assert.ok(fileText.endsWith("\n"));
    await page.keyboard.press("Escape");
    await owl.waitFor({ state: "detached" });
    await page.locator("#rail-reason").click();
    drawer = page.getByRole("dialog", { name: "Reasoner" });
    await drawer.waitFor();
    await drawer.getByRole("button", { name: "Stop reasoner", exact: true }).click();
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    await waitSaved(page);
  });
});

await scenario("D — persistence, import/export and samples", async () => {
  await withHandle({}, async ({ page, context }) => {
    void context;
    await startup(page);
    assert.equal(await welcome(page).count(), 1);
    await addClass(page, "Alpha");
    await waitSaved(page);
    await page.reload();
    await page.waitForTimeout(500);
    await waitForClass(page, "Alpha");
    assert.equal(await welcome(page).count(), 0);

    await addClass(page, "Beta");
    await waitSaved(page);
    await page.reload();
    await page.waitForTimeout(500);
    await waitForClass(page, "Alpha");
    await waitForClass(page, "Beta");
    await page.getByRole("button", { name: "class Beta", exact: true }).click();
    await click(page, "Edit");
    let form = page.locator("form");
    await form.waitFor();
    await form.getByLabel("Name", { exact: true }).fill("Beta2");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await waitFormDetached(page);
    await waitForClass(page, "Beta2");
    await waitSaved(page);
    await openTitleMenu(page);
    await menu(page).getByRole("button", { name: "Recover previous save", exact: true }).click();
    await replaceCandidate(page, "Recover previous save?");
    await page.waitForTimeout(150);
    await waitForClass(page, "Beta");
    assert.equal(await page.getByRole("button", { name: "class Beta2", exact: true }).count(), 0);
    await waitSaved(page);
    await shot(page, "D-recovered");

    const download = await exportJson(page);
    assert.equal(download.suggestedFilename(), "untitled.json");
    const exportedText = fs.readFileSync(await download.path(), "utf8");
    const exported = JSON.parse(exportedText);
    assert.equal(exported.schemaVersion, 5);
    assert.deepEqual(Object.keys(exported).sort(), [
      "assertions",
      "classLinks",
      "classes",
      "id",
      "individuals",
      "memberships",
      "name",
      "positions",
      "properties",
      "propertyConnections",
      "schemaVersion",
    ]);
    assert.equal(exported.history, undefined);
    assert.equal(exported.camera, undefined);
    assert.equal(exported.reasoner, undefined);
    assert.equal(exported.turtle, undefined);

    await chooseMenu(page, "New graph");
    await replaceCandidate(page, "Start a new graph?");
    await welcome(page).waitFor();
    await importFile(page, { name: "exported.json", mimeType: "application/json", buffer: Buffer.from(exportedText) });
    let dialog = page.getByRole("dialog", { name: /Open ".*"\?/ });
    await dialog.waitFor();
    assert.ok((await dialog.textContent()).includes("(v5)"));
    await dialog.getByRole("button", { name: "Replace", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await page.waitForTimeout(150);
    await waitForClass(page, "Alpha");
    await waitForClass(page, "Beta");
    await waitSaved(page);

    await importFile(page, { name: "bad.json", mimeType: "application/json", buffer: Buffer.from("{}") });
    await page.waitForTimeout(120);
    let toast = await page.getByRole("status").textContent();
    assert.ok(toast.startsWith("Cannot open"));
    await waitForClass(page, "Alpha");
    await importFile(page, { name: "bad-syntax.json", mimeType: "application/json", buffer: Buffer.from("{oops") });
    await page.waitForTimeout(120);
    toast = await page.getByRole("status").textContent();
    assert.ok(toast.startsWith("Cannot open"));
    await waitForClass(page, "Alpha");

    await importFile(page, path.join(FIXTURES, "v3-pets.json"));
    dialog = page.getByRole("dialog", { name: 'Open "Pets"?' });
    await dialog.waitFor();
    let preview = await dialog.textContent();
    assert.ok(preview.includes("From JSON file (v3)"));
    assert.ok(preview.includes("4 classes · 4 individuals"));
    assert.ok(preview.includes("2 properties"));
    assert.ok(preview.includes("2 class connections"));
    assert.ok(preview.includes("9 facts"));
    assert.ok(preview.includes("Normalized inverse link: isOwnedBy ↔ owns"));
    await shot(page, "D-preview-v3");
    await dialog.getByRole("button", { name: "Replace", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await waitForClass(page, "Person");
    await page
      .getByRole("button", { name: "property Person owns Pet", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "property Pet isOwnedBy Person", exact: true })
      .waitFor();
    await page.locator("#rail-reason").click();
    let reason = page.getByRole("dialog", { name: "Reasoner" });
    await reason.waitFor();
    await reason.getByRole("button", { name: "Start reasoner", exact: true }).click();
    await page.waitForTimeout(120);
    assert.ok((await reason.textContent()).includes("The reasoner found 5 new facts."));
    await reason.getByRole("button", { name: "Stop reasoner", exact: true }).click();
    await page.keyboard.press("Escape");
    await reason.waitFor({ state: "detached" });

    await importFile(page, path.join(FIXTURES, "v3-data-pipeline.json"));
    dialog = page.getByRole("dialog", { name: 'Open "Data pipeline"?' });
    await dialog.waitFor();
    preview = await dialog.textContent();
    assert.ok(preview.includes("3 classes · 4 individuals · 1 properties · 0 class connections · 8 facts"));
    await dialog.getByRole("button", { name: "Replace", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await waitForClass(page, "Asset");
    await tools(page).getByRole("button", { name: "Properties", exact: true }).click();
    let properties = page.getByRole("dialog", { name: "Properties" });
    await properties.waitFor();
    assert.ok((await properties.textContent()).includes("dependsOn"));
    assert.ok((await properties.textContent()).includes("No class connections"));
    await page.keyboard.press("Escape");
    await properties.waitFor({ state: "detached" });
    await page.locator("#rail-reason").click();
    reason = page.getByRole("dialog", { name: "Reasoner" });
    await reason.waitFor();
    await reason.getByRole("button", { name: "Start reasoner", exact: true }).click();
    await page.waitForTimeout(120);
    assert.ok((await reason.textContent()).includes("The reasoner found 5 new facts."));
    assert.ok((await reason.getByRole("tab", { name: /Issues/ }).textContent()).includes("0"));
    await reason.getByRole("button", { name: "Stop reasoner", exact: true }).click();
    await page.keyboard.press("Escape");
    await reason.waitFor({ state: "detached" });

    await importFile(page, path.join(FIXTURES, "v4-pets.json"));
    dialog = page.getByRole("dialog", { name: 'Open "Pets"?' });
    await dialog.waitFor();
    preview = await dialog.textContent();
    assert.ok(preview.includes("From JSON file (v4)"));
    assert.ok(preview.includes("Normalized inverse link: owns ↔ isOwnedBy"));
    await dialog.getByRole("button", { name: "Replace", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await waitForClass(page, "Dog");
    await page
      .getByRole("button", { name: "property Person owns Pet", exact: true })
      .waitFor();
    await page
      .getByRole("button", { name: "property Pet isOwnedBy Person", exact: true })
      .waitFor();

    await openTitleMenu(page);
    const sampleMenu = menu(page);
    assert.equal(
      await sampleMenu.getByRole("button", { name: "Try Example", exact: true }).count(),
      1,
    );
    assert.equal(
      await sampleMenu.locator(".lucide-diagram-flow-vertical").count(),
      1,
    );
    for (const old of ["Try Drinks", "Try Pets", "Data pipeline"]) {
      assert.equal(
        await sampleMenu.getByRole("button", { name: old, exact: true }).count(),
        0,
      );
    }

    await sampleMenu.getByRole("button", { name: "Try Example", exact: true }).click();
    const sampleDialog = page.getByRole("dialog", { name: 'Open "Example"?' });
    await sampleDialog.waitFor();
    const samplePreview = await sampleDialog.textContent();
    assert.ok(samplePreview.includes("From Sample graph (v5)"));
    assert.ok(
      samplePreview.includes(
        "6 classes · 6 individuals · 3 properties · 4 class connections · 14 facts",
      ),
    );
    await sampleDialog.getByRole("button", { name: "Replace", exact: true }).click();
    await sampleDialog.waitFor({ state: "detached" });
    await waitForClass(page, "Person");

    for (const name of ["Person", "Pet", "Dog", "Cat", "Water", "Car"]) {
      await waitForClass(page, name);
    }
    for (const label of [
      "property Person drinks Water",
      "property Pet drinks Water",
      "property Person owns Pet",
      "property Person drives Car",
      "subclass Dog Pet",
      "subclass Cat Pet",
      "disjoint Pet Person",
    ]) {
      await page.getByRole("button", { name: label, exact: true }).waitFor();
    }
    const sampleInfo = await infoText(page);
    assert.ok(sampleInfo.includes("6 classes"));
    assert.ok(sampleInfo.includes("3 properties"));
    assert.ok(sampleInfo.includes("4 connections"));
    assert.ok(sampleInfo.includes("6 individuals"));

    assert.equal(await isLayerOn(page, "classes"), true);
    assert.equal(await isLayerOn(page, "individuals"), true);
    assert.equal(await page.locator("button.plate").count(), 12);
    assert.equal(await page.locator("main svg g.wire").count(), 18);
    for (const name of ["Peter", "Tap Water", "Sparkly", "Rex", "Fluffy", "Hundu Deluxe"]) {
      await nodeButton(page, "individual", name).waitFor();
    }
    for (const label of [
      "fact Peter owns Rex",
      "fact Fluffy drinks Tap Water",
      "membership Peter Person",
    ]) {
      await page.getByRole("button", { name: label, exact: true }).waitFor();
    }

    await addClass(page, "Extra");
    await shot(page, "D-samples");
    await loadSample(page, "Try Example", /Open "Example"\?/);
    await waitForClass(page, "Person");
    assert.equal(await isLayerOn(page, "individuals"), true);
    assert.equal(
      await page.getByRole("button", { name: "class Extra", exact: true }).count(),
      0,
    );

    for (let attempt = 0; attempt < 2; attempt += 1) {
      await importFile(page, path.join(FIXTURES, "v3-data-pipeline.json"));
      dialog = page.getByRole("dialog", { name: 'Open "Data pipeline"?' });
      await dialog.waitFor();
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await dialog.waitFor({ state: "detached" });
    }
    await waitSaved(page);
  });
});

await scenario("E — memory, corrupt local data and cross-tab conflict", async () => {
  await withHandle(
    {
      initScript: () => {
        Object.defineProperty(window, "indexedDB", {
          configurable: true,
          value: {
            open() {
              throw new Error("indexedDB blocked");
            },
          },
        });
      },
    },
    async ({ page }) => {
      await startup(page, "Memory only");
      assert.equal(await welcome(page).count(), 1);
      await welcome(page)
        .getByRole("button", { name: "Add class", exact: true })
        .click();
      const form = page.locator("form");
      await form.waitFor();
      await form.getByLabel("Name", { exact: true }).fill("Offline");
      await form.getByRole("button", { name: "Save", exact: true }).click();
      await form.waitFor({ state: "detached" });
      await page.getByRole("button", { name: "class Offline", exact: true }).waitFor();
      await page.waitForTimeout(150);
      assert.equal(await button(page, "Memory only").count(), 1);
      const download = await exportJson(page);
      assert.equal(download.suggestedFilename(), "untitled.json");
      await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
      await waitForClass(page, "Person");
      assert.equal(await button(page, "Memory only").count(), 1);
      await shot(page, "E-memory");
    },
  );


  const corrupt = await createHandle();
  try {
    const { page } = corrupt;
    await startup(page);
    await addClass(page, "One");
    await waitSaved(page);
    await addClass(page, "Two");
    await waitSaved(page);
    await page.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.open("ontobob5", 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("graphs", "readwrite");
        const store = tx.objectStore("graphs");
        const get = store.get("active");
        get.onsuccess = () => {
          const old = get.result;
          store.put({
            ...old,
            doc: { schemaVersion: 5, id: "x", name: "Bad" },
          }, "active");
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      };
    }));
    await page.reload();
    await page.waitForTimeout(600);
    assert.equal(await button(page, "Memory only").count(), 1);
    assert.ok((await page.getByRole("status").textContent()).includes("Saved data is unreadable"));
    const activeAfterBoot = await page.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.open("ontobob5", 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const get = req.result.transaction("graphs", "readonly").objectStore("graphs").get("active");
        get.onsuccess = () => resolve(get.result ?? null);
        get.onerror = () => reject(get.error);
      };
    }));
    assert.equal(activeAfterBoot.doc.name, "Bad");
    await shot(page, "E-corrupt");
    await openTitleMenu(page);
    await menu(page).getByRole("button", { name: "Recover previous save", exact: true }).click();
    await replaceCandidate(page, "Recover previous save?");
    await page.waitForTimeout(200);
    await waitForClass(page, "One");
    assert.equal(await page.getByRole("button", { name: "class Two", exact: true }).count(), 0);
    await waitSaved(page);
    const records = await page.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.open("ontobob5", 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const tx = req.result.transaction("graphs", "readonly");
        const store = tx.objectStore("graphs");
        const active = store.get("active");
        const previous = store.get("previous");
        tx.oncomplete = () => resolve({ active: active.result, previous: previous.result });
        tx.onerror = () => reject(tx.error);
      };
    }));
    assert.deepEqual(records.active.doc.classes.map((c) => c.name), ["One"]);
    assert.deepEqual(records.previous.doc.classes.map((c) => c.name), ["One"]);
    assertNoErrors(corrupt.errors, "corrupt");
  } finally {
    await corrupt.context.close();
  }

  const cross = await createHandle();
  try {
    const pageA = cross.page;
    const errorsB = [];
    const pageB = await cross.context.newPage();
    pageB.setDefaultTimeout(7000);
    watchPage(pageB, errorsB, "B");
    await startup(pageA);
    await pageB.goto(BASE);
    await waitSaved(pageB);
    await pageA
      .getByRole("region", { name: "Welcome" })
      .getByRole("button", { name: "Add class", exact: true })
      .click();
    let form = pageA.locator("form");
    await form.waitFor();
    await form.getByLabel("Name", { exact: true }).fill("FromA");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await form.waitFor({ state: "detached" });
    await pageA.getByRole("button", { name: "class FromA", exact: true }).waitFor();
    await waitSaved(pageA);
    await pageB
      .getByRole("region", { name: "Welcome" })
      .getByRole("button", { name: "Add class", exact: true })
      .click();
    form = pageB.locator("form");
    await form.waitFor();
    await form.getByLabel("Name", { exact: true }).fill("FromB");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await form.waitFor({ state: "detached" });
    await pageB.getByRole("button", { name: "class FromB", exact: true }).waitFor();
    await pageB.getByRole("button", { name: "Unsaved", exact: true }).waitFor({ timeout: 5000 });
    assert.ok((await pageB.getByRole("status").textContent()).includes("Changed in another tab"));
    await pageB.waitForTimeout(700);
    assert.equal(await button(pageB, "Unsaved").count(), 1);
    await pageA.reload();
    await pageA.waitForTimeout(500);
    await pageA.getByRole("button", { name: "class FromA", exact: true }).waitFor();
    assert.equal(await pageA.getByRole("button", { name: "class FromB", exact: true }).count(), 0);
    await pageB.locator("button[data-file-menu-trigger]").click();
    const menuB = pageB.getByRole("menu", { name: "File menu" });
    await menuB.waitFor();
    const dl = pageB.waitForEvent("download");
    await menuB.getByRole("button", { name: "Export JSON", exact: true }).click();
    const download = await dl;
    const exported = JSON.parse(fs.readFileSync(await download.path(), "utf8"));
    assert.deepEqual(exported.classes.map((c) => c.name), ["FromB"]);
    const activeA = await pageA.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.open("ontobob5", 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const get = req.result.transaction("graphs", "readonly").objectStore("graphs").get("active");
        get.onsuccess = () => resolve(get.result ?? null);
        get.onerror = () => reject(get.error);
      };
    }));
    assert.deepEqual(activeA.doc.classes.map((c) => c.name), ["FromA"]);
    assert.ok((await pageB.getByRole("button", { name: "class FromB", exact: true }).count()) === 1);
    await shot(pageA, "E-conflict");
    assertNoErrors(cross.errors, "conflict A");
    assertNoErrors(errorsB, "conflict B");
  } finally {
    await cross.context.close();
  }
});

await scenario("F — keyboard, focus, touch and responsive", async () => {
  await withHandle({}, async ({ page, context }) => {
    await startup(page);
    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");

    await page.getByRole("button", { name: "class Person", exact: true }).click();
    await page.keyboard.press("F2");
    let form = page.locator("form");
    await form.waitFor();
    assert.equal(await form.locator("strong").first().textContent(), "Edit class · Person");
    await page.keyboard.press("Escape");
    await form.waitFor({ state: "detached" });
    assert.equal(
      await page.getByRole("button", { name: "class Person", exact: true }).evaluate((el) => el.classList.contains("selected")),
      true,
    );
    const selectedBefore = await page.locator(".plate.selected, .edge.selected").first().getAttribute("aria-label");
    await page.keyboard.press("Alt+ArrowRight");
    const selectedAfter = await page.locator(".plate.selected, .edge.selected").first().getAttribute("aria-label");
    assert.notEqual(selectedAfter, selectedBefore);
    await page.keyboard.press("Delete");
    let dialog = page.getByRole("dialog", { name: /Remove (class|connection|individual|fact|membership|class link)\?/ });
    await dialog.waitFor();
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent),
      "Cancel",
    );
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await waitForClass(page, "Person");

    const person = page.getByRole("button", { name: "class Person", exact: true });
    const beforeMove = await person.boundingBox();
    await person.click();
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(80);
    const moved = await person.boundingBox();
    assert.ok(moved.x > beforeMove.x + 5, "keyboard move should move node");
    await page.keyboard.press("Meta+z");
    await page.waitForTimeout(100);
    const movedAfterMetaZ = await person.boundingBox();
    assert.ok(
      movedAfterMetaZ.x > beforeMove.x + 5,
      "Meta+z must not move the node back",
    );

    const beforeDrag = await page.getByRole("button", { name: "class Pet", exact: true }).boundingBox();
    const petCenter = centerOf(beforeDrag);
    await page.mouse.move(petCenter.x, petCenter.y);
    await page.mouse.down();
    await page.mouse.move(petCenter.x + 60, petCenter.y + 35, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    const afterDrag = await page.getByRole("button", { name: "class Pet", exact: true }).boundingBox();
    assert.ok(afterDrag.x > beforeDrag.x + 20, "drag should move node");
    assert.equal(
      await page.getByRole("button", { name: "property Pet drinks Water", exact: true }).count(),
      1,
    );
    await click(page, "Fit graph");
    await page.waitForTimeout(120);
    const board = await page.locator("main").boundingBox();
    for (const name of ["Person", "Pet", "Water"]) {
      const box = await page.getByRole("button", { name: `class ${name}`, exact: true }).boundingBox();
      assert.ok(isInsideBox(box, board), `${name} should fit`);
    }
    assert.equal(await page.getByRole("group", { name: "Zoom controls" }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Zoom in", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Zoom out", exact: true }).count(), 0);
    const fitScale = await worldScale(page);
    await page.mouse.move(
      board.x + board.width * 0.75,
      board.y + board.height * 0.6,
    );
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(120);
    const zoomedScale = await worldScale(page);
    assert.ok(
      zoomedScale > fitScale,
      `wheel zoom should change scale: ${fitScale} → ${zoomedScale}`,
    );
    await click(page, "Fit graph");
    await page.waitForTimeout(120);
    assert.ok(Math.abs((await worldScale(page)) - fitScale) < 1e-3);

    await page.locator("#rail-reason").focus();
    await page.keyboard.press("Enter");
    await page.getByRole("dialog", { name: "Reasoner" }).waitFor();
    await page.waitForTimeout(320);
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "Close Reasoner",
    );
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Reasoner" }).waitFor({ state: "detached" });
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "rail-reason");

    await tools(page).getByRole("button", { name: "Properties", exact: true }).click();
    await page.getByRole("dialog", { name: "Properties" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Properties" }).waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "Properties",
    );

    await page.getByRole("button", { name: "class Person", exact: true }).click();
    await click(page, "Edit");
    form = page.locator("form");
    await form.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), "INPUT");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const focusText = await page.evaluate(() => document.activeElement?.textContent ?? "");
    assert.match(focusText, /Cancel|Save/);
    await shot(page, "F-focus");
    await page.keyboard.press("Escape");
    await form.waitFor({ state: "detached" });
    await waitSaved(page);
    void context;
  });

  // Mobile viewport, touch drag, pinch and drawers
  const mobile = await createHandle({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const { page } = mobile;
    await startup(page);
    await noHorizontalScroll(page);
    const welcomeBox = await welcome(page).boundingBox();
    assert.ok(welcomeBox.x >= 0 && welcomeBox.x + welcomeBox.width <= 390);
    await welcome(page).getByRole("button", { name: "Try Example", exact: true }).tap();
    let dialog = page.getByRole("dialog", { name: 'Open "Example"\?' });
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Replace", exact: true }).tap();
    await dialog.waitFor({ state: "detached" });
    await waitForClass(page, "Person");
    await noHorizontalScroll(page);
    const boardBox = await page.locator("main").boundingBox();
    for (const name of ["Person", "Pet", "Water"]) {
      const box = await page.getByRole("button", { name: `class ${name}`, exact: true }).boundingBox();
      assert.ok(isInsideBox(box, boardBox), `mobile ${name} fits`);
    }
    await shot(page, "F-mobile-board");

    // Selection bar: four controls fit on a 390px viewport and Eye toggles highlight.
    await nodeButton(page, "class", "Person").tap();
    await page
      .getByRole("button", { name: "Highlight connections", exact: true })
      .tap();
    await page.waitForTimeout(160);
    const selectionButtons = [
      "Add connection",
      "Edit",
      "Highlight connections",
      "Remove",
    ];
    for (const name of selectionButtons) {
      const box = await page
        .getByRole("button", { name, exact: true })
        .boundingBox();
      assert.ok(box, `${name} visible on mobile`);
      assert.ok(
        box.x >= 0 && box.x + box.width <= 390,
        `${name} fits horizontally`,
      );
    }
    assert.equal(
      await page
        .getByRole("button", { name: "Highlight connections", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    assert.ok((await dimmedCount(page)) > 0);
    await noHorizontalScroll(page);
    await shot(page, "F-mobile-selection");
    await clickEmptyBoard(page);
    await page.waitForTimeout(100);
    assert.ok(
      (await dimmedCount(page)) > 0,
      "mobile: highlight survives an empty-canvas tap",
    );
    assert.equal(
      await page
        .getByRole("button", { name: "Highlight connections", exact: true })
        .count(),
      0,
    );
    await page.getByRole("button", { name: "class Person", exact: true }).tap();
    await page
      .getByRole("button", { name: "Highlight connections", exact: true })
      .tap();
    await page.waitForTimeout(100);
    assert.equal(await dimmedCount(page), 0);
    await clickEmptyBoard(page);

    const property = page.getByRole("button", { name: "property Person drinks Water", exact: true });
    await property.tap();
    await page.getByRole("button", { name: "Edit", exact: true }).tap();
    const form = page.locator("form");
    await form.waitFor();
    const formBox = await form.boundingBox();
    assert.ok(formBox.x >= 0 && formBox.x + formBox.width <= 390);
    assert.ok(formBox.y >= 0 && formBox.y + formBox.height <= 844);
    await shot(page, "F-mobile-form");
    await page.keyboard.press("Escape");
    await form.waitFor({ state: "detached" });
    await page.waitForTimeout(100);
    // dismiss possible discard confirm
    await discardIfAsked(page);

    await page.locator("#rail-reason").tap();
    let drawer = page.getByRole("dialog", { name: "Reasoner" });
    await drawer.waitFor();
    await page.waitForTimeout(350);
    let drawerBox = await drawer.boundingBox();
    assert.ok(drawerBox.x >= 0 && drawerBox.x + drawerBox.width <= 390);
    await noHorizontalScroll(page);
    await shot(page, "F-mobile-reasoner");
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    await page.locator("#rail-owl").tap();
    drawer = page.getByRole("dialog", { name: "OWL" });
    await drawer.waitFor();
    await page.waitForTimeout(350);
    drawerBox = await drawer.boundingBox();
    assert.ok(drawerBox.x >= 0 && drawerBox.x + drawerBox.width <= 390);
    await noHorizontalScroll(page);
    await shot(page, "F-mobile-owl");
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
    await waitForClass(page, "Person");

    const cdp = await mobile.context.newCDPSession(page);
    const touch = (type, points) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: points.map((point, index) => ({ ...point, id: index })),
      });
    const petBefore = await page.getByRole("button", { name: "class Pet", exact: true }).boundingBox();
    const petCenter = centerOf(petBefore);
    await touch("touchStart", [{ x: petCenter.x, y: petCenter.y }]);
    await touch("touchMove", [{ x: petCenter.x + 40, y: petCenter.y }]);
    await touch("touchEnd", []);
    await page.waitForTimeout(150);
    const petAfter = await page.getByRole("button", { name: "class Pet", exact: true }).boundingBox();
    assert.ok(petAfter.x > petBefore.x + 15, "touch drag should move plate");
    const pinchBefore = await worldScale(page);
    await touch("touchStart", [{ x: 80, y: 690 }, { x: 240, y: 690 }]);
    await touch("touchMove", [{ x: 40, y: 690 }, { x: 280, y: 690 }]);
    await touch("touchEnd", []);
    await page.waitForTimeout(150);
    const pinchAfter = await worldScale(page);
    assert.ok(pinchAfter > pinchBefore, "pinch should zoom");
    await noHorizontalScroll(page);
    assertNoErrors(mobile.errors, "mobile");
  } finally {
    await mobile.context.close();
  }

  // Responsive 900x800 + reduced motion
  await withHandle({ viewport: { width: 900, height: 800 } }, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await startup(page);
    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");
    await noHorizontalScroll(page);
    const board = await page.locator("main").boundingBox();
    const nodeBefore = await page.getByRole("button", { name: "class Person", exact: true }).boundingBox();
    await page.locator("#rail-owl").click();
    const owl = page.getByRole("dialog", { name: "OWL" });
    await owl.waitFor();
    const boardAfter = await page.locator("main").boundingBox();
    assert.deepEqual(boardAfter, board);
    const nodeAfter = await page.getByRole("button", { name: "class Person", exact: true }).boundingBox();
    assert.ok(Math.abs(nodeAfter.x - nodeBefore.x) <= 1 && Math.abs(nodeAfter.y - nodeBefore.y) <= 1);
    await noHorizontalScroll(page);
    const transition = await owl.evaluate(
      (el) => getComputedStyle(el).transitionDuration,
    );
    assert.ok(
      transition.split(",").every((value) => parseFloat(value) === 0),
      `reduced motion transition: ${transition}`,
    );
    await page.keyboard.press("Escape");
    await owl.waitFor({ state: "detached" });
    await shot(page, "F-responsive");

  });
});

await scenario("G — visual system and canvas grammar", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);

    // No Undo/Redo controls remain.
    for (const name of ["Undo", "Redo"]) {
      assert.equal(
        await page.getByRole("button", { name, exact: true }).count(),
        0,
        `${name} button is gone`,
      );
    }

    // Both layer dots are visible: active is orange, inactive is taupe.
    const layerDots = async () =>
      page.evaluate(() =>
        ["classes", "individuals"].map((layer) => {
          const el = document.querySelector(`button[data-layer="${layer}"]`);
          const dot = el?.querySelector('[class*="dot"]');
          const cs = dot ? getComputedStyle(dot) : null;
          return {
            layer,
            pressed: el?.getAttribute("aria-pressed"),
            display: cs?.display ?? "",
            background: cs?.backgroundColor ?? "",
          };
        }),
      );
    let dots = await layerDots();
    assert.deepEqual(
      dots.map((dot) => [dot.layer, dot.pressed, dot.display, dot.background]),
      [
        ["classes", "true", "block", "rgb(255, 106, 61)"],
        ["individuals", "false", "block", "rgb(181, 167, 150)"],
      ],
    );
    await toggleLayer(page, "individuals");
    await page.waitForTimeout(200);
    dots = await layerDots();
    assert.deepEqual(
      dots.map((dot) => [dot.layer, dot.pressed, dot.display, dot.background]),
      [
        ["classes", "true", "block", "rgb(255, 106, 61)"],
        ["individuals", "true", "block", "rgb(255, 106, 61)"],
      ],
    );
    await toggleLayer(page, "individuals");

    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");

    const styles = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const board = getComputedStyle(document.querySelector("main"));
      return {
        canvas: root.getPropertyValue("--canvas").trim(),
        teal: root.getPropertyValue("--teal").trim(),
        amber: root.getPropertyValue("--amber").trim(),
        accent: root.getPropertyValue("--accent").trim(),
        accentStrong: root.getPropertyValue("--accent-strong").trim(),
        boardBg: board.backgroundColor,
        boardImage: board.backgroundImage,
      };
    });
    assert.equal(styles.canvas, "#f5f1e8");
    assert.equal(styles.teal, "");
    assert.equal(styles.amber, "");
    assert.equal(styles.accent, "#ff6a3d");
    assert.equal(styles.accentStrong, "#c2410c");
    assert.equal(styles.boardBg, "rgb(245, 241, 232)");
    assert.equal(styles.boardImage, "none");

    for (const name of ["Person", "Pet", "Water"]) {
      const data = await nodeButton(page, "class", name).evaluate((el) => {
        const cs = getComputedStyle(el);
        const svg = el.querySelector("svg");
        return {
          id: el.getAttribute("data-node-id"),
          radius: parseFloat(cs.borderRadius),
          svgFill: svg?.getAttribute("fill"),
          svgAria: svg?.getAttribute("aria-hidden"),
          svgClass: svg?.getAttribute("class") ?? "",
          svgChildren: svg
            ? [...svg.children].map((child) => child.tagName.toLowerCase())
            : [],
        };
      });
      assert.ok(data.id, `${name} exposes data-node-id`);
      assert.ok(data.radius >= 8, `${name} rounded corners (${data.radius})`);
      assert.equal(data.svgFill, "none", `${name} flat line glyph`);
      assert.equal(data.svgAria, "true");
      assert.ok(data.svgClass.includes("lucide-box"), `${name} uses Box icon`);
      assert.ok(
        data.svgChildren.some((tag) => tag === "rect" || tag === "path"),
      );
    }

    for (const [layer, icon] of [
      ["classes", "lucide-box"],
      ["individuals", "lucide-dog"],
    ]) {
      const cls = await layerButton(page, layer)
        .locator("svg")
        .getAttribute("class");
      assert.ok((cls ?? "").includes(icon), `${layer} switch uses ${icon}`);
    }

    const traces = await page
      .locator("main svg g.wire path[data-part='trace']")
      .evaluateAll((paths) => paths.map((path) => path.getAttribute("d") ?? ""));
    assert.equal(traces.length, 2);
    for (const d of traces) {
      const parsed = assertRoundedOrthogonalPath(d);
      assert.ok(parsed.corners.length >= 2, `rounded orthogonal path: ${d}`);
    }
    assert.equal(await page.locator("main svg [marker-end]").count(), 0);
    assert.equal(await page.locator("main svg [marker-start]").count(), 0);
    assert.equal(await page.locator("main svg marker").count(), 0);

    for (const aria of [
      "property Person drinks Water",
      "property Pet drinks Water",
    ]) {
      const label = edgeLabel(page, aria);
      await label.waitFor();
      const radius = await label.evaluate((el) =>
        parseFloat(getComputedStyle(el).borderRadius),
      );
      assert.ok(radius >= 100, `${aria} is a pill (${radius}px)`);
      assert.equal(radius, 999);
    }
    assert.equal(
      await page
        .locator('main [aria-label*="connections"], main [title*="connections"]')
        .count(),
      0,
    );
    assert.equal(await page.getByText(/^·\s*2$/).count(), 0);
    for (const name of ["Person", "Pet"]) {
      const label = edgeLabel(page, `property ${name} drinks Water`);
      assert.equal((await label.textContent())?.trim(), "drinks");
    }
    await shot(page, "G-desktop-classes");

    // Both layers: individual capsules with flat glyphs
    await toggleLayer(page, "individuals");
    for (const name of ["Tom", "Rex", "Aqua"]) {
      const data = await nodeButton(page, "individual", name).evaluate((el) => {
        const cs = getComputedStyle(el);
        const svg = el.querySelector("svg");
        return {
          radius: parseFloat(cs.borderRadius),
          svgFill: svg?.getAttribute("fill"),
          svgAria: svg?.getAttribute("aria-hidden"),
          svgClass: svg?.getAttribute("class") ?? "",
        };
      });
      assert.ok(data.radius >= 100, `${name} capsule radius ${data.radius}`);
      assert.equal(data.svgFill, "none");
      assert.equal(data.svgAria, "true");
      assert.ok(data.svgClass.includes("lucide-dog"), `${name} uses Dog icon`);
    }

    // Tokens: old ink token is gone; individual/selected tokens exist.
    const tokens = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      return {
        // The retired token name is assembled so the repo stays grep-clean.
        diagramInk: root
          .getPropertyValue(["--diagram", "ink"].join("-"))
          .trim(),
        individual: root.getPropertyValue("--individual").trim(),
        individualSoft: root.getPropertyValue("--individual-soft").trim(),
        individualLine: root.getPropertyValue("--individual-line").trim(),
        individualFace: root.getPropertyValue("--individual-face").trim(),
        individualEdge: root.getPropertyValue("--individual-edge").trim(),
        selectedSurface: root.getPropertyValue("--selected-surface").trim(),
        selectedIndividual: root
          .getPropertyValue("--selected-individual")
          .trim(),
        clayFace: root.getPropertyValue("--clay-face").trim(),
        clayFaceHover: root.getPropertyValue("--clay-face-hover").trim(),
        clayWellShadow: root.getPropertyValue("--clay-well-shadow").trim(),
        clayFaceSelected: root
          .getPropertyValue("--clay-face-selected")
          .trim(),
        claySheenSelected: root
          .getPropertyValue("--clay-sheen-selected")
          .trim(),
        dangerStrong: root.getPropertyValue("--danger-strong").trim(),
        // Assembled so the retired names stay grep-clean.
        retiredClayFaceAccent: root
          .getPropertyValue(["--clay", "face", "accent"].join("-"))
          .trim(),
        retiredClayDarkShadow: root
          .getPropertyValue(["--clay", "dark", "shadow"].join("-"))
          .trim(),
        retiredClaySheenDark: root
          .getPropertyValue(["--clay", "sheen", "dark"].join("-"))
          .trim(),
        // Assembled so the retired name stays grep-clean.
        clusterHover: root
          .getPropertyValue(["--cluster", "hover"].join("-"))
          .trim(),
      };
    });
    assert.equal(tokens.diagramInk, "");
    assert.equal(tokens.individual, "#c29f95");
    assert.equal(tokens.individualSoft, "#f1ac97");
    assert.equal(tokens.individualLine, "#c7a196");
    assert.equal(tokens.individualFace, "#ff6a3d");
    assert.equal(tokens.individualEdge, "#a84425");
    assert.equal(tokens.selectedSurface, "#e6e1d8");
    assert.equal(tokens.selectedIndividual, "#c2410c");
    assert.equal(tokens.clayFace, "#f5f0e7");
    assert.equal(tokens.clayFaceHover, "#fdfbf6");
    assert.ok(tokens.clayWellShadow.includes("inset"), "well shadow is inset");
    assert.equal(tokens.clayFaceSelected, "#f08a2e");
    assert.ok(
      tokens.claySheenSelected.includes("linear-gradient"),
      "selected sheen is a gradient",
    );
    assert.equal(tokens.dangerStrong, "#9f2727", "issue text token");
    assert.equal(
      tokens.retiredClayFaceAccent,
      "",
      "retired open-tool face token is gone",
    );
    assert.equal(
      tokens.retiredClayDarkShadow,
      "",
      "retired olive tab-shadow token is gone",
    );
    assert.equal(
      tokens.retiredClaySheenDark,
      "",
      "retired dark sheen token is gone",
    );
    assert.equal(tokens.clusterHover, "", "retired cluster-hover token is gone");

    // Individual capsule tint and glyph colour.
    const tomColors = await nodeButton(page, "individual", "Tom").evaluate((el) => {
      const cs = getComputedStyle(el);
      const tile = el.querySelector('[class*="glyphTile"]');
      return {
        background: cs.backgroundColor,
        border: cs.borderTopColor,
        glyph: tile ? getComputedStyle(tile).color : "",
        tileBg: tile ? getComputedStyle(tile).backgroundColor : "",
      };
    });
    assert.equal(tomColors.background, "rgb(255, 106, 61)"); // --individual-face #FF6A3D
    assert.equal(tomColors.border, "rgb(168, 68, 37)"); // --individual-edge #A84425
    assert.equal(tomColors.glyph, "rgb(37, 47, 28)"); // --ink
    assert.equal(tomColors.tileBg, "rgba(0, 0, 0, 0)"); // transparent: the white disc is gone
    const glyphTile = nodeButton(page, "individual", "Tom").locator(
      '[class*="glyphTile"]',
    );
    assert.ok(await glyphTile.boundingBox(), "glyph tile still rendered");
    // The fixture camera is zoomed (1.2 here): use layout pixels, not the transformed box.
    const glyphLayout = await glyphTile.evaluate((el) => {
      const icon = getComputedStyle(el.querySelector("svg"));
      return {
        width: el.offsetWidth,
        height: el.offsetHeight,
        iconWidth: icon.width,
        iconHeight: icon.height,
      };
    });
    assert.equal(glyphLayout.width, 22, "glyph tile layout width stays 22px");
    assert.equal(glyphLayout.height, 22, "glyph tile layout height stays 22px");
    assert.equal(glyphLayout.iconWidth, "15px");
    assert.equal(glyphLayout.iconHeight, "15px");

    // Assertion and membership wires/labels use the individual accent.
    const wireColours = await page.evaluate(() => {
      const stroke = (sel) => {
        const trace = document.querySelector(sel);
        return trace ? getComputedStyle(trace).stroke : null;
      };
      return {
        fact: stroke("main svg g.wire.assertion path[data-part='trace']"),
        membership: stroke(
          "main svg g.wire.membership path[data-part='trace']",
        ),
        property: stroke("main svg g.wire.property path[data-part='trace']"),
      };
    });
    assert.equal(wireColours.fact, "rgb(194, 159, 149)");
    assert.equal(wireColours.membership, "rgb(194, 159, 149)");
    assert.equal(wireColours.property, "rgb(45, 63, 29)"); // class olive unchanged

    for (const aria of ["fact Tom drinks Aqua", "membership Tom Person"]) {
      const labelColours = await edgeLabel(page, aria).evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          color: cs.color,
          border: cs.borderTopColor,
          background: cs.backgroundColor,
        };
      });
      assert.equal(labelColours.color, "rgb(37, 47, 28)"); // ink
      assert.equal(labelColours.border, "rgb(199, 161, 150)"); // --individual-line
      assert.equal(labelColours.background, "rgb(241, 172, 151)"); // --individual-soft
    }

    // Revision 4 — membership is solid rose like assertions; every arrow is a closed, filled triangle.
    const wireShape = await page.evaluate(() => {
      const info = (selector) => {
        const group = document.querySelector(selector);
        const trace = group?.querySelector("path[data-part='trace']");
        const terminal = group?.querySelector("g[class*='terminals'] path");
        const tcs = trace ? getComputedStyle(trace) : null;
        const fcs = terminal ? getComputedStyle(terminal) : null;
        return trace && terminal && tcs && fcs
          ? {
              dash: tcs.strokeDasharray,
              linecap: tcs.strokeLinecap,
              animation: tcs.animationName,
              stroke: tcs.stroke,
              width: parseFloat(tcs.strokeWidth),
              d: terminal.getAttribute("d") ?? "",
              fillAttr: terminal.getAttribute("fill"),
              fill: fcs.fill,
            }
          : null;
      };
      return {
        membership: info("main svg g.wire.membership"),
        assertion: info("main svg g.wire.assertion"),
        property: info("main svg g.wire.property"),
      };
    });
    assert.ok(wireShape.membership, "a membership wire is visible");
    assert.equal(wireShape.membership.dash, "none");
    assert.equal(wireShape.membership.linecap, "round");
    assert.equal(wireShape.membership.animation, "none");
    assert.equal(wireShape.assertion.dash, "none");
    assert.equal(wireShape.membership.stroke, wireShape.assertion.stroke);
    assert.equal(wireShape.membership.width, wireShape.assertion.width);
    assert.equal(
      await page.locator("main svg g.wire.membership path[data-part='trace']").count(),
      2,
      "the Drinks fixture has two membership traces",
    );
    assert.equal(
      await page.locator("main svg g.wire.assertion path[data-part='trace']").count(),
      2,
      "the Drinks fixture has two assertion traces",
    );
    for (const kind of ["property", "membership", "assertion"]) {
      const info = wireShape[kind];
      assert.deepEqual(
        info.d.match(/[A-Z]/g),
        ["M", "L", "L", "Z"],
        `${kind} terminal is a closed triangle`,
      );
      assert.equal(info.fillAttr, "currentColor", `${kind} fill attribute`);
      assert.equal(info.fill, info.stroke, `${kind} triangle is the line colour`);
      assert.notEqual(info.fill, "rgb(255, 255, 255)", `${kind} is not hollow`);
    }
    assert.equal(wireShape.property.fill, "rgb(45, 63, 29)");
    assert.equal(wireShape.membership.fill, "rgb(194, 159, 149)");

    const hoverPill = edgeLabel(page, "membership Tom Person");
    await hoverPill.hover();
    await page.waitForTimeout(240);
    const pillHover = await hoverPill.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, border: cs.borderTopColor };
    });
    assert.equal(pillHover.bg, "rgb(241, 172, 151)");
    assert.equal(pillHover.border, "rgb(168, 68, 37)");
    await page.mouse.move(4, 500);
    await page.waitForTimeout(240);

    await shot(page, "G-desktop-both");

    // Reduced motion disables focus/dimming transitions
    await page.emulateMedia({ reducedMotion: "reduce" });
    await nodeButton(page, "class", "Person").click();
    await settle(page);
    assert.equal(await dimmedCount(page), 0);
    await page
      .getByRole("button", { name: "Highlight connections", exact: true })
      .click();
    await settle(page);
    assert.ok((await dimmedCount(page)) > 0);
    const durations = await page.evaluate(() => {
      const selectedNode = document.querySelector(
        'button.plate[aria-label="class Person"]',
      );
      const dimmedNode = document.querySelector(
        'button.plate[aria-label="class Pet"]',
      );
      const wire = document.querySelector("main svg g.wire");
      const dimmedLabel = document.querySelector(
        'button.edge[aria-label="fact Tom drinks Aqua"]',
      );
      return {
        node: getComputedStyle(selectedNode).transitionDuration,
        dimmedNode: getComputedStyle(dimmedNode).transitionDuration,
        wire: getComputedStyle(wire).transitionDuration,
        label: getComputedStyle(dimmedLabel).transitionDuration,
        dimmed: dimmedNode.getAttribute("data-dimmed"),
      };
    });
    assert.equal(durations.dimmed, "true");
    for (const [key, value] of Object.entries(durations)) {
      if (key === "dimmed") continue;
      assert.ok(
        value.split(",").every((part) => parseFloat(part) === 0),
        `reduced motion ${key} duration: ${value}`,
      );
    }
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await clickEmptyBoard(page);
    assert.ok(
      (await dimmedCount(page)) > 0,
      "reduced-motion: highlight survives the empty-canvas click",
    );
    // Restore a clean state for the Help-copy checks below.
    await nodeButton(page, "class", "Person").click();
    await page
      .getByRole("button", { name: "Highlight connections", exact: true })
      .click();
    await clickEmptyBoard(page);

    // Help copy reflects revision 2.
    await button(page, "Help").click();
    const helpPanel = page.getByRole("region", { name: "Help" });
    await helpPanel.waitFor();
    const helpText = (await helpPanel.textContent()) ?? "";
    for (const text of [
      "Selecting and highlighting",
      "Highlight connections",
      "EyeOff",
      "Reading wires",
      "rounded horizontal and vertical runs",
      "closed triangle arrowheads filled with the colour of the line",
      "solid rose line labelled type: membership (type) of an individual in a class",
      "solid rose line: a stated fact between individuals",
      "subclass of",
      "Shared properties",
      "just its name",
      "Tools and stated facts",
      "Stated facts",
      "There is no undo history: each save is permanent.",
      "dotted green curve whose dots move toward the arrowhead",
      "When the inference takes part in a contradiction the curve and its label are red",
      "There is no undo/redo history; removal previews, Recover previous save and Export JSON are the safety nets.",
      "The tools at the top hold Add class, Properties, Stated facts and Find.",
      "in the top bar to show or hide each layer independently",
    ]) {
      assert.ok(helpText.includes(text), `Help includes ${text}`);
    }
    for (const stale of [
      "open chevron",
      "hollow triangle",
      "dashed blue line",
      "solid blue line",
      "open marks instead of filled arrowheads",
    ]) {
      assert.ok(!helpText.includes(stale), `Help no longer says: ${stale}`);
    }
    assert.ok(!helpText.includes("left dock"), "Help has no left-dock wording");
    assert.ok(!helpText.includes("in the header"), "Help has no header wording");
    assert.ok(!helpText.includes("rail tab"), "Help has no rail-tab wording");
    assert.ok(!helpText.includes("choose Pan"), "Help has no Pan mode wording");
    assert.ok(!/dashed\s+orange/i.test(helpText), "Help has no old inferred wording");
    assert.ok(!/·\s*2/.test(helpText), "Help has no count chip");
    assert.ok(!helpText.includes("badge"), "Help has no old badge wording");
    assert.ok(
      !helpText.includes("dotted rose line"),
      "Help no longer describes membership as dotted",
    );
    await helpPanel.getByRole("button", { name: "Close", exact: true }).click();
    await helpPanel.waitFor({ state: "detached" });
  });

  await withHandle({ viewport: { width: 390, height: 844 } }, async ({ page }) => {
    await startup(page);
    await noHorizontalScroll(page);
    await shot(page, "G-mobile-welcome");
    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");
    await noHorizontalScroll(page);
    assert.equal(await layerButton(page, "classes").getAttribute("aria-label"), "Classes");
    assert.equal(await layerButton(page, "individuals").getAttribute("aria-label"), "Individuals");
    await shot(page, "G-mobile-drinks");
  });
});

await scenario("H — layer switcher", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);
    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");

    // 1. Default: classes only, document-wide counts
    assert.equal(await isLayerOn(page, "classes"), true);
    assert.equal(await isLayerOn(page, "individuals"), false);
    for (const name of ["Person", "Pet", "Water"]) {
      assert.equal(await nodeButton(page, "class", name).count(), 1);
    }
    assert.equal(await page.locator("button.plate.individual").count(), 0);
    assert.equal(await page.locator("button.edge.property").count(), 2);
    assert.equal(await page.locator("button.edge.assertion").count(), 0);
    assert.equal(await page.locator("button.edge.membership").count(), 0);
    const infoDefault = await infoText(page);
    for (const text of [
      "3 classes",
      "1 property",
      "2 connections",
      "3 individuals",
    ]) {
      assert.ok(infoDefault.includes(text), `InfoBar default has ${text}: ${infoDefault}`);
    }
    await shot(page, "H-classes");

    // 2. Both layers
    const personBox = await nodeButton(page, "class", "Person").boundingBox();
    await toggleLayer(page, "individuals");
    for (const name of ["Tom", "Rex", "Aqua"]) {
      await nodeButton(page, "individual", name).waitFor();
    }
    for (const label of [
      "fact Tom drinks Aqua",
      "fact Rex drinks Aqua",
      "membership Tom Person",
      "membership Rex Pet",
    ]) {
      await edgeLabel(page, label).waitFor();
    }
    assert.equal(await page.locator("button.plate.class").count(), 3);
    assert.equal(await page.locator("button.edge.property").count(), 2);
    const personBoxBoth = await nodeButton(page, "class", "Person").boundingBox();
    boxesClose({ Person: personBox }, { Person: personBoxBoth }, "both layers");
    const tomBox = await nodeButton(page, "individual", "Tom").boundingBox();
    assert.ok((await infoText(page)).includes("3 individuals"));
    await shot(page, "H-both");

    // 3. Individuals only
    await toggleLayer(page, "classes");
    assert.equal(await isLayerOn(page, "classes"), false);
    assert.equal(await isLayerOn(page, "individuals"), true);
    assert.equal(await page.locator("button.plate.class").count(), 0);
    assert.equal(await page.locator("button.plate.individual").count(), 3);
    assert.equal(await page.locator("button.edge.assertion").count(), 2);
    assert.equal(await page.locator("button.edge.property").count(), 0);
    assert.equal(await page.locator("button.edge.membership").count(), 0);
    assert.equal(await page.locator("button.edge.subclass").count(), 0);
    assert.equal(await page.locator("button.edge.disjoint").count(), 0);
    const tomBoxOnly = await nodeButton(page, "individual", "Tom").boundingBox();
    boxesClose({ Tom: tomBox }, { Tom: tomBoxOnly }, "individuals only");
    const infoOnly = await infoText(page);
    for (const text of [
      "3 classes",
      "1 property",
      "2 connections",
      "3 individuals",
    ]) {
      assert.ok(infoOnly.includes(text), `InfoBar individuals only has ${text}: ${infoOnly}`);
    }
    await shot(page, "H-individuals");
    await button(page, "Fit graph").click();
    const board = await page.locator("main").boundingBox();
    for (const name of ["Tom", "Rex", "Aqua"]) {
      const box = await nodeButton(page, "individual", name).boundingBox();
      assert.ok(isInsideBox(box, board), `fit frames individual ${name}`);
    }

    // 4. Both off + empty state
    await toggleLayer(page, "individuals");
    assert.equal(await page.locator("button.plate").count(), 0);
    assert.equal(await page.locator("button.edge").count(), 0);
    const empty = page.getByRole("region", { name: "Hidden layers" });
    await empty.waitFor();
    const emptyText = await empty.textContent();
    assert.ok(emptyText.includes("Both layers are hidden"));
    assert.ok(emptyText.includes("Turn a layer on to see your graph."));
    await empty.getByRole("button", { name: "Show classes", exact: true }).waitFor();
    await empty.getByRole("button", { name: "Show individuals", exact: true }).waitFor();
    await shot(page, "H-empty");
    await empty.getByRole("button", { name: "Show individuals", exact: true }).click();
    await empty.waitFor({ state: "detached" });
    assert.equal(await page.locator("button.plate.individual").count(), 3);
    assert.equal(await page.locator("button.edge.assertion").count(), 2);
    assert.equal(await isLayerOn(page, "classes"), false);
    assert.equal(await isLayerOn(page, "individuals"), true);
    await toggleLayer(page, "classes");
    assert.equal(await page.locator("button.plate").count(), 6);
    assert.equal(await page.locator("button.edge.property").count(), 2);
    assert.equal(await page.locator("button.edge.membership").count(), 2);
    assert.equal(await page.locator("button.edge.assertion").count(), 2);
    await toggleLayer(page, "individuals");
    await toggleLayer(page, "classes");
    await empty.waitFor();
    await empty.getByRole("button", { name: "Show classes", exact: true }).click();
    await empty.waitFor({ state: "detached" });
    assert.equal(await isLayerOn(page, "classes"), true);
    assert.equal(await isLayerOn(page, "individuals"), false);
    assert.equal(await page.locator("button.plate.class").count(), 3);
    assert.equal(await page.locator("button.plate.individual").count(), 0);
    assert.equal(await page.locator("button.edge.property").count(), 2);
    await button(page, "Fit graph").click();

    // 5. Selection and highlight clear when the selected layer is hidden
    await toggleLayer(page, "individuals");
    await nodeButton(page, "individual", "Tom").click();
    await button(page, "Highlight connections").waitFor();
    await button(page, "Highlight connections").click();
    await settle(page);
    assert.ok((await dimmedCount(page)) > 0);
    await toggleLayer(page, "individuals");
    await settle(page);
    assert.equal(await nodeButton(page, "individual", "Tom").count(), 0);
    await page
      .getByRole("button", { name: "Remove", exact: true })
      .waitFor({ state: "detached" });
    assert.equal(await dimmedCount(page), 0);
    await toggleLayer(page, "individuals");
    await nodeButton(page, "class", "Person").click();
    await button(page, "Highlight connections").waitFor();
    await button(page, "Highlight connections").click();
    await settle(page);
    assert.ok((await dimmedCount(page)) > 0);
    await toggleLayer(page, "classes");
    await settle(page);
    assert.equal(await nodeButton(page, "class", "Person").count(), 0);
    await page
      .getByRole("button", { name: "Remove", exact: true })
      .waitFor({ state: "detached" });
    assert.equal(await dimmedCount(page), 0);
    await toggleLayer(page, "classes");

    // 6. Layers stay view state only and there is no undo history
    await waitSaved(page);
    assert.equal(await page.getByRole("button", { name: "Undo", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Redo", exact: true }).count(), 0);
    await toggleLayer(page, "classes");
    await toggleLayer(page, "individuals");
    await toggleLayer(page, "individuals");
    await toggleLayer(page, "classes");
    assert.equal(await isLayerOn(page, "classes"), true);
    assert.equal(await isLayerOn(page, "individuals"), true);
    assert.equal(await page.getByRole("button", { name: "Undo", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Redo", exact: true }).count(), 0);
    await waitSaved(page);
    assert.equal(
      await page.getByRole("button", { name: "Saved locally", exact: true }).count(),
      0,
    );
    assert.equal(
      await page.locator("[data-save-status]").getAttribute("data-save-status"),
      "Saved locally",
    );
    assert.equal(await page.locator("header").count(), 0);

    // 7. Find auto-reveal
    await toggleLayer(page, "classes");
    assert.equal(await isLayerOn(page, "classes"), false);
    await click(page, "Find");
    let find = page.getByRole("dialog", { name: "Find" });
    await find.waitFor();
    await find.getByLabel("Search by name", { exact: true }).fill("Person");
    await find.locator("button").filter({ hasText: "Person" }).click();
    await find.waitFor({ state: "detached" });
    await nodeButton(page, "class", "Person").waitFor();
    assert.equal(await isLayerOn(page, "classes"), true);
    assert.equal(
      await nodeButton(page, "class", "Person").evaluate((el) => el.classList.contains("selected")),
      true,
    );
    const mainBox = await page.locator("main").boundingBox();
    const foundPersonBox = await nodeButton(page, "class", "Person").boundingBox();
    assert.ok(Math.abs(centerOf(foundPersonBox).x - (mainBox.x + mainBox.width / 2)) < 8);
    assert.ok(Math.abs(centerOf(foundPersonBox).y - (mainBox.y + mainBox.height / 2)) < 8);
    await shot(page, "H-find-reveal");

    await clickEmptyBoard(page);
    await toggleLayer(page, "classes");
    await toggleLayer(page, "individuals");
    await click(page, "Find");
    find = page.getByRole("dialog", { name: "Find" });
    await find.waitFor();
    await find.getByLabel("Search by name", { exact: true }).fill("Tom");
    await find.locator("button").filter({ hasText: "Tom" }).click();
    await find.waitFor({ state: "detached" });
    await nodeButton(page, "individual", "Tom").waitFor();
    assert.equal(await isLayerOn(page, "individuals"), true);
    assert.equal(await isLayerOn(page, "classes"), false);
    assert.equal(
      await nodeButton(page, "individual", "Tom").evaluate((el) => el.classList.contains("selected")),
      true,
    );
    await button(page, "Fit graph").click();

    // 8. Auto-reveal on create/edit
    await clickEmptyBoard(page);
    await tools(page)
      .getByRole("button", { name: "Add class", exact: true })
      .click();
    let form = page.locator("form");
    await form.waitFor();
    await form.getByLabel("Name", { exact: true }).fill("Zebra");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await waitFormDetached(page);
    await waitForClass(page, "Zebra");
    assert.equal(await isLayerOn(page, "classes"), true);

    await toggleLayer(page, "individuals");
    assert.equal(await isLayerOn(page, "individuals"), false);
    await button(page, "Fit graph").click();
    await edgeLabel(page, "property Person drinks Water").click();
    await click(page, "Edit");
    form = page.locator("form");
    await form.waitFor();
    await form.getByRole("button", { name: "Show facts", exact: true }).click();
    assert.equal(await isLayerOn(page, "individuals"), true);
    await page.locator("button.edge.selected").waitFor();
    assert.equal(
      await edgeLabel(page, "fact Tom drinks Aqua").evaluate((el) => el.classList.contains("selected")),
      true,
    );
    await page.keyboard.press("Escape");
    await waitFormDetached(page);
    await discardIfAsked(page);
    await clickEmptyBoard(page);

    // 9. Auto-reveal on reasoner run
    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");
    await toggleLayer(page, "individuals");
    await toggleLayer(page, "classes");
    await button(page, "Fit graph").click();
    await page.locator("#rail-reason").click();
    const drawer = page.getByRole("dialog", { name: "Reasoner" });
    await drawer.waitFor();
    await drawer.getByRole("button", { name: "Start reasoner", exact: true }).click();
    await drawer.getByRole("button", { name: "Stop reasoner", exact: true }).waitFor();
    assert.equal(await isLayerOn(page, "classes"), true);
    assert.equal(await isLayerOn(page, "individuals"), true);
    await edgeLabel(page, "inferred type Aqua Water").waitFor();
    await drawer.getByRole("button", { name: "Stop reasoner", exact: true }).click();
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "detached" });
  });
});

await scenario("I — selection and highlight", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);
    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");
    await toggleLayer(page, "individuals");
    await button(page, "Fit graph").click();

    const person = nodeButton(page, "class", "Person");
    const pet = nodeButton(page, "class", "Pet");
    const water = nodeButton(page, "class", "Water");
    const tom = nodeButton(page, "individual", "Tom");
    const rex = nodeButton(page, "individual", "Rex");
    const aqua = nodeButton(page, "individual", "Aqua");
    const highlight = page.getByRole("button", {
      name: "Highlight connections",
      exact: true,
    });

    // 1. Plain selection: darker node only, no dimming, new bar buttons
    await person.click();
    await settle(page);
    assert.equal(
      await person.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    assert.equal(await dimmedCount(page), 0);
    assert.equal(
      await page.locator("main svg g.wire[data-connected='true']").count(),
      0,
    );
    assert.equal(await page.locator("button.plate[data-dimmed='true']").count(), 0);
    assert.equal(
      await person.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(230, 225, 216)", // --selected-surface #E6E1D8
    );
    await highlight.waitFor();
    assert.equal(await highlight.getAttribute("aria-pressed"), "false");
    assert.equal(await highlight.locator(".lucide-eye").count(), 1);
    assert.equal(await page.locator("button[aria-label='Move']").count(), 0);
    assert.equal(await button(page, "Remove").locator(".lucide-trash").count(), 1);
    await shot(page, "I-person-selected");

    // 2. Turn highlight on: old one-hop emphasis, node keeps darker fill
    await highlight.click();
    await settle(page);
    assert.equal(await highlight.getAttribute("aria-pressed"), "true");
    const highlightStyle = await highlight.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, color: cs.color };
    });
    assert.equal(
      highlightStyle.bg,
      "rgb(240, 138, 46)",
      "selected Highlight button is orange",
    );
    assert.equal(
      highlightStyle.color,
      "rgb(37, 47, 28)",
      "selected Highlight button uses ink icon",
    );
    assert.equal(await highlight.locator(".lucide-eye-off").count(), 1);
    for (const node of [person, water, tom]) {
      assert.equal(await node.getAttribute("data-dimmed"), null);
    }
    for (const node of [pet, rex, aqua]) {
      assert.equal(await node.getAttribute("data-dimmed"), "true");
    }
    const personProp = edgeLabel(page, "property Person drinks Water");
    const petProp = edgeLabel(page, "property Pet drinks Water");
    const tomMember = edgeLabel(page, "membership Tom Person");
    const rexMember = edgeLabel(page, "membership Rex Pet");
    const tomFact = edgeLabel(page, "fact Tom drinks Aqua");
    const rexFact = edgeLabel(page, "fact Rex drinks Aqua");
    for (const connected of [personProp, tomMember]) {
      assert.equal(await connected.getAttribute("data-connected"), "true");
      assert.equal(await connected.getAttribute("data-dimmed"), null);
    }
    for (const dimmed of [petProp, tomFact, rexFact, rexMember]) {
      assert.equal(await dimmed.getAttribute("data-dimmed"), "true");
    }
    const connectedWires = page.locator("main svg g.wire[data-connected='true']");
    assert.equal(await connectedWires.count(), 2);
    for (let i = 0; i < 2; i += 1) {
      assert.ok(
        (await connectedWires.nth(i).locator('[data-part="ports"]').count()) >= 1,
        "highlighted wire renders ports",
      );
    }
    assert.equal(await page.locator("button.edge.selected").count(), 0);
    assert.ok(Math.abs((await opacity(pet)) - 0.24) <= 0.03);
    assert.ok(Math.abs((await opacity(tom)) - 1) <= 0.03);
    assert.ok(Math.abs((await opacity(personProp)) - 1) <= 0.03);
    assert.ok(
      Math.abs((await opacity(tomFact)) - 0.16) <= 0.03,
      `dimmed label opacity ${await opacity(tomFact)}`,
    );
    await shot(page, "I-person-highlight");

    // 3. Highlight follows node-to-node selection while on
    await tom.click();
    await settle(page);
    assert.equal(
      await tom.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    assert.equal(await highlight.getAttribute("aria-pressed"), "true");
    for (const node of [person, aqua]) {
      assert.equal(await node.getAttribute("data-dimmed"), null);
    }
    for (const node of [pet, water, rex]) {
      assert.equal(await node.getAttribute("data-dimmed"), "true");
    }
    assert.equal(await tomFact.getAttribute("data-connected"), "true");
    assert.equal(await tomFact.getAttribute("data-dimmed"), null);
    assert.equal(await tomMember.getAttribute("data-connected"), "true");
    assert.equal(await tomMember.getAttribute("data-dimmed"), null);
    for (const label of [personProp, petProp, rexFact, rexMember]) {
      assert.equal(await label.getAttribute("data-dimmed"), "true");
    }
    await shot(page, "I-tom-highlight");

    assert.equal(await rex.getAttribute("data-dimmed"), "true");
    await rex.click();
    await settle(page);
    assert.equal(
      await rex.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    assert.equal(await highlight.getAttribute("aria-pressed"), "true");
    for (const node of [pet, aqua]) {
      assert.equal(await node.getAttribute("data-dimmed"), null);
    }
    for (const node of [person, water, tom]) {
      assert.equal(await node.getAttribute("data-dimmed"), "true");
    }
    assert.equal(await rexFact.getAttribute("data-connected"), "true");
    assert.equal(await rexMember.getAttribute("data-connected"), "true");

    // 4. EyeOff ends dimming but keeps the selection
    await highlight.click();
    await settle(page);
    assert.equal(await highlight.getAttribute("aria-pressed"), "false");
    assert.equal(await highlight.locator(".lucide-eye").count(), 1);
    assert.equal(await dimmedCount(page), 0);
    assert.equal(
      await page.locator("main svg g.wire[data-connected='true']").count(),
      0,
    );
    assert.equal(
      await rex.evaluate((el) => el.classList.contains("selected")),
      true,
    );

    // 5. Selecting an edge clears highlight mode; next node starts plain
    await highlight.click();
    await settle(page);
    assert.ok((await dimmedCount(page)) > 0);
    await personProp.click();
    await settle(page);
    assert.equal(
      await personProp.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    assert.equal(await dimmedCount(page), 0);
    assert.equal(
      await page.getByRole("button", { name: "Highlight connections", exact: true }).count(),
      0,
    );
    await person.click();
    await settle(page);
    assert.equal(await highlight.getAttribute("aria-pressed"), "false");
    assert.equal(await dimmedCount(page), 0);

    // 6. Drag a dimmed node while highlight is on; it becomes the highlighted node
    await highlight.click();
    await settle(page);
    assert.equal(await aqua.getAttribute("data-dimmed"), "true");
    const before = await aqua.boundingBox();
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
    await page.mouse.down();
    await page.mouse.move(
      before.x + before.width / 2 + 60,
      before.y + before.height / 2 + 30,
      { steps: 8 },
    );
    await page.mouse.up();
    await settle(page);
    const after = await aqua.boundingBox();
    assert.ok(after.x - before.x > 40, `dimmed node dragged x (${after.x - before.x})`);
    assert.ok(after.y - before.y > 15, `dimmed node dragged y (${after.y - before.y})`);
    assert.equal(
      await aqua.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    assert.equal(await aqua.getAttribute("data-dimmed"), null);
    assert.equal(await highlight.getAttribute("aria-pressed"), "true");
    for (const node of [tom, rex]) {
      assert.equal(await node.getAttribute("data-dimmed"), null);
    }
    for (const node of [person, pet, water]) {
      assert.equal(await node.getAttribute("data-dimmed"), "true");
    }

    // 7. Empty canvas clears the selection but keeps the highlight on Aqua
    const dimBeforeCanvasClick = await dimmedCount(page);
    assert.ok(dimBeforeCanvasClick > 0);
    await clickEmptyBoard(page);
    await settle(page);
    assert.equal(await dimmedCount(page), dimBeforeCanvasClick);
    assert.equal(
      await page.locator("button.plate.selected, button.edge.selected").count(),
      0,
    );
    assert.equal(
      await page
        .getByRole("button", { name: "Highlight connections", exact: true })
        .count(),
      0,
    );
    const focusNode = page.locator('button.plate[data-focus-node="true"]');
    assert.equal(await focusNode.count(), 1);
    assert.equal(await focusNode.getAttribute("aria-label"), "individual Aqua");
    // Click the highlighted node again: the bar returns with EyeOff still pressed.
    await aqua.click();
    await settle(page);
    assert.equal(
      await aqua.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    assert.equal(await highlight.getAttribute("aria-pressed"), "true");
    assert.equal(await highlight.locator(".lucide-eye-off").count(), 1);
    // EyeOff ends the highlight but keeps the selection.
    await highlight.click();
    await settle(page);
    assert.equal(await dimmedCount(page), 0);
    assert.equal(
      await aqua.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    assert.equal(await focusNode.count(), 0);

    // 8. Keyboard cycling selects without dimming; edge selection ends on edge
    await clickEmptyBoard(page);
    await page.keyboard.press("Alt+ArrowRight");
    await settle(page);
    assert.equal(await page.locator("button.plate.selected").count(), 1);
    assert.equal(await dimmedCount(page), 0);
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press("Alt+ArrowRight");
    }
    await settle(page);
    assert.equal(await page.locator("button.edge.selected").count(), 1);
    assert.equal(await dimmedCount(page), 0);
    await page.keyboard.press("Escape");
    await settle(page);

    // 9. Layer hides the highlighted node: selection and dimming clear
    await person.click();
    await settle(page);
    await highlight.click();
    await settle(page);
    assert.ok((await dimmedCount(page)) > 0);
    await toggleLayer(page, "classes");
    await settle(page);
    assert.equal(await person.count(), 0);
    assert.equal(await dimmedCount(page), 0);
    await page
      .getByRole("button", { name: "Remove", exact: true })
      .waitFor({ state: "detached" });
    await toggleLayer(page, "classes");
    await person.waitFor();

    // 10. Reasoner explanation focus suppresses, then resumes, highlight
    await person.click();
    await settle(page);
    await highlight.click();
    await settle(page);
    assert.ok((await dimmedCount(page)) > 0);
    await page.locator("#rail-reason").click();
    const drawer = page.getByRole("dialog", { name: "Reasoner" });
    await drawer.waitFor();
    await drawer.getByRole("button", { name: "Start reasoner", exact: true }).click();
    await drawer.getByRole("button", { name: "Stop reasoner", exact: true }).waitFor();
    const inferredItem = drawer
      .locator("button[aria-expanded]")
      .filter({ hasText: "Aqua is a Water" });
    await inferredItem.waitFor();
    await inferredItem.click();
    await settle(page);
    assert.equal(await dimmedCount(page), 0);
    await edgeLabel(page, "inferred type Aqua Water").waitFor();
    await shot(page, "I-reasoner-focus");
    await inferredItem.click();
    await settle(page);
    assert.ok((await dimmedCount(page)) > 0);
    await drawer.getByRole("button", { name: "Close Reasoner", exact: true }).click();
    await drawer.waitFor({ state: "detached" });
    await clickEmptyBoard(page);

    // 11. Isolated individual: plain selection doesn't dim; Eye does
    await importFile(page, path.join(FIXTURES, "v6-isolated.json"));
    await replaceCandidate(page, /Open "Isolated focus"\?/);
    await waitForClass(page, "Person");
    assert.equal(await isLayerOn(page, "classes"), true);
    assert.equal(await isLayerOn(page, "individuals"), false);
    await toggleLayer(page, "individuals");
    const solo = nodeButton(page, "individual", "Solo");
    await solo.waitFor();
    await button(page, "Fit graph").click();
    await solo.click();
    await settle(page);
    assert.equal(
      await solo.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    assert.equal(await dimmedCount(page), 0);
    const soloColors = await solo.evaluate((el) => {
      const cs = getComputedStyle(el);
      const tile = el.querySelector('[class*="glyphTile"]');
      return {
        bg: cs.backgroundColor,
        color: cs.color,
        border: cs.borderTopColor,
        glyph: tile ? getComputedStyle(tile).color : "",
      };
    });
    assert.equal(soloColors.bg, "rgb(194, 65, 12)"); // --selected-individual #C2410C
    assert.equal(soloColors.color, "rgb(255, 255, 255)"); // --surface
    assert.equal(soloColors.border, "rgb(168, 68, 37)"); // --individual-edge
    assert.equal(soloColors.glyph, "rgb(255, 255, 255)"); // selected dog is white too
    await highlight.click();
    await settle(page);
    assert.equal(await solo.getAttribute("data-dimmed"), null);
    for (const node of [
      nodeButton(page, "class", "Person"),
      nodeButton(page, "individual", "Tom"),
    ]) {
      assert.equal(await node.getAttribute("data-dimmed"), "true");
    }
    assert.equal(
      await edgeLabel(page, "membership Tom Person").getAttribute("data-dimmed"),
      "true",
    );
    await shot(page, "I-isolated");
    await clickEmptyBoard(page);
    await settle(page);
    assert.ok(
      (await dimmedCount(page)) > 0,
      "isolated: highlight survives the empty-canvas click",
    );
    assert.equal(await solo.getAttribute("data-focus-node"), "true");
    assert.equal(
      await solo.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(194, 65, 12)",
    );
    // The bar returns on the highlighted node; EyeOff ends only the highlight.
    await solo.click();
    await settle(page);
    assert.equal(await highlight.getAttribute("aria-pressed"), "true");
    await highlight.click();
    await settle(page);
    assert.equal(await dimmedCount(page), 0);
    assert.equal(
      await solo.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(194, 65, 12)",
    );
    await clickEmptyBoard(page);
    await settle(page);
    assert.equal(
      await solo.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(255, 106, 61)",
    );
  });
});

await scenario("J — stated facts panel", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);
    await loadSample(page, "Try Example", /Open "Example"\?/);
    await waitForClass(page, "Person");

    const toolDock = page.locator('aside[aria-label="Tools"]');
    assert.equal(
      await toolDock.getByRole("button", { name: "Select", exact: true }).count(),
      0,
    );
    assert.equal(
      await toolDock.getByRole("button", { name: "Pan", exact: true }).count(),
      0,
    );
    const factsButton = toolDock.getByRole("button", {
      name: "Stated facts",
      exact: true,
    });
    await factsButton.waitFor();
    assert.equal(
      await factsButton.locator(".lucide-diagram-flow-horizontal").count(),
      1,
    );

    await factsButton.click();
    const card = page.getByRole("dialog", { name: "Stated facts" });
    await card.waitFor();
    const cardText = (await card.textContent()) ?? "";
    assert.equal(
      await page.locator("#facts-drawer [data-facts-count]").textContent(),
      "14",
    );
    assert.ok(cardText.includes("Facts · 5"));
    assert.ok(cardText.includes("Types · 6"));
    assert.ok(cardText.includes("Class relations · 3"));
    for (const sentence of [
      "Peter drinks Sparkly",
      "Peter owns Rex",
      "Fluffy drinks Tap Water",
      "Peter drives Hundu Deluxe",
      "Fluffy drives Hundu Deluxe",
      "Tap Water is a Water",
      "Sparkly is a Water",
      "Rex is a Dog",
      "Fluffy is a Cat",
      "Hundu Deluxe is a Car",
      "Peter is a Person",
      "Every Dog is a Pet",
      "Every Cat is a Pet",
      "Nothing can be both a Pet and a Person",
    ]) {
      assert.equal(
        await card.getByRole("button", { name: sentence, exact: true }).count(),
        1,
        sentence,
      );
    }
    assert.equal(
      await card.getByRole("button", { name: "Rex is a Pet", exact: true }).count(),
      0,
    );

    // Close via X; focus returns to the dock button.
    await card.getByRole("button", { name: "Close Stated facts", exact: true }).click();
    await card.waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "Stated facts",
    );

    // Toggling the dock button closes the card.
    await factsButton.click();
    await card.waitFor();
    await factsButton.click();
    await card.waitFor({ state: "detached" });

    // Row click reveals Individuals, selects the edge, closes the card, centres it.
    await factsButton.click();
    await card.waitFor();
    await card.getByRole("button", { name: "Rex is a Dog", exact: true }).click();
    await card.waitFor({ state: "detached" });
    assert.equal(await isLayerOn(page, "individuals"), true);
    const membership = page.getByRole("button", {
      name: "membership Rex Dog",
      exact: true,
    });
    await membership.waitFor();
    assert.equal(
      await membership.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    await shot(page, "J-stated-facts");

    // A class-relation row reveals Classes and selects the subclass edge.
    await clickEmptyBoard(page);
    await toggleLayer(page, "classes");
    assert.equal(await isLayerOn(page, "classes"), false);
    await factsButton.click();
    await card.waitFor();
    await card.getByRole("button", { name: "Every Dog is a Pet", exact: true }).click();
    await card.waitFor({ state: "detached" });
    assert.equal(await isLayerOn(page, "classes"), true);
    const subclass = page.getByRole("button", {
      name: "subclass Dog Pet",
      exact: true,
    });
    await subclass.waitFor();
    assert.equal(
      await subclass.evaluate((el) => el.classList.contains("selected")),
      true,
    );

    // Opening another card closes the facts card; Escape closes the empty state.
    await clickEmptyBoard(page);
    await factsButton.click();
    await card.waitFor();
    await toolDock.getByRole("button", { name: "Properties", exact: true }).click();
    await card.waitFor({ state: "detached" });
    const properties = page.getByRole("dialog", { name: "Properties" });
    await properties.waitFor();
    await page.keyboard.press("Escape");
    await properties.waitFor({ state: "detached" });

    await chooseMenu(page, "New graph");
    await replaceCandidate(page, "Start a new graph?");
    await factsButton.click();
    await card.waitFor();
    assert.ok(
      ((await card.textContent()) ?? "").includes("No stated facts yet."),
    );
    await page.keyboard.press("Escape");
    await card.waitFor({ state: "detached" });

    // Dragging empty board still pans and dragging a node still moves it.
    await loadSample(page, "Try Example", /Open "Example"\?/);
    await waitForClass(page, "Person");
    const beforePan = await page.locator("main svg g.wire").first().boundingBox();
    const emptySpot = await page.evaluate(() => {
      const board = document.querySelector("main");
      if (!board) return null;
      const rect = board.getBoundingClientRect();
      for (let fy = 0.12; fy <= 0.88; fy += 0.04) {
        for (let fx = 0.12; fx <= 0.88; fx += 0.04) {
          const x = rect.left + rect.width * fx;
          const y = rect.top + rect.height * fy;
          if (document.elementFromPoint(x, y) === board) return { x, y };
        }
      }
      return null;
    });
    assert.ok(emptySpot, "found empty board point");
    await page.mouse.move(emptySpot.x, emptySpot.y);
    await page.mouse.down();
    await page.mouse.move(emptySpot.x + 60, emptySpot.y, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    const afterPan = await page.locator("main svg g.wire").first().boundingBox();
    assert.ok(afterPan.x > beforePan.x + 20, "empty-board drag pans");

    const person = nodeButton(page, "class", "Person");
    const personBefore = await person.boundingBox();
    const personCenter = centerOf(personBefore);
    await page.mouse.move(personCenter.x, personCenter.y);
    await page.mouse.down();
    await page.mouse.move(personCenter.x + 50, personCenter.y, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    const personAfter = await person.boundingBox();
    assert.ok(personAfter.x > personBefore.x + 15, "node drag still moves");

    // Mobile layout: the facts card fits the viewport without horizontal scroll.
    await page.setViewportSize({ width: 390, height: 844 });
    await noHorizontalScroll(page);
    await factsButton.click();
    await card.waitFor();
    await page.waitForFunction(() => {
      const el = document.querySelector("#facts-drawer");
      return el ? getComputedStyle(el).transform === "none" : false;
    });
    await noHorizontalScroll(page);
    const mobileCard = await card.boundingBox();
    assert.ok(
      mobileCard.x >= 0 && mobileCard.x + mobileCard.width <= 390,
      "facts card fits mobile",
    );
    await card.getByRole("button", { name: "Close Stated facts", exact: true }).click();
    await card.waitFor({ state: "detached" });
  });
});

await scenario("K — drawer slide-out", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);
    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");

    const reasonDrawer = page.locator("#reason-drawer");
    const owlDrawer = page.locator("#owl-drawer");

    // 1. Open: state entering → open, content mounted, non-modal card.
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    assert.equal(await page.getByRole("dialog", { name: "Reasoner" }).count(), 1);
    assert.equal(await reasonDrawer.getAttribute("aria-modal"), null);
    assert.equal(await reasonDrawer.getAttribute("data-drawer"), "true");
    await page.waitForFunction(() => {
      const el = document.querySelector("#reason-drawer");
      return el ? getComputedStyle(el).transform === "none" : false;
    });
    assert.equal(
      await reasonDrawer.evaluate((el) => getComputedStyle(el).transform),
      "none",
    );

    // Tab is not trapped inside the non-modal card.
    await page.evaluate(() => {
      const drawer = document.querySelector("#reason-drawer");
      const focusable = [
        ...drawer.querySelectorAll(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ];
      focusable[focusable.length - 1]?.focus();
    });
    await page.keyboard.press("Tab");
    const tabInfo = await page.evaluate(() => ({
      inside: Boolean(document.activeElement?.closest("#reason-drawer")),
      state: document
        .querySelector("#reason-drawer")
        ?.getAttribute("data-state"),
    }));
    assert.equal(tabInfo.inside, false, "Tab leaves the non-modal card");
    assert.equal(tabInfo.state, "open");

    // 2. Close via X: closing state is observable for a frame, then detached;
    //    focus returns to the rail tab.
    await page.getByRole("button", { name: "Close Reasoner", exact: true }).click();
    await page.waitForSelector("#reason-drawer[data-state='closing']");
    const midClose = await reasonDrawer.evaluate((el) => ({
      state: el.getAttribute("data-state"),
      transform: getComputedStyle(el).transform,
      ariaHidden: el.getAttribute("aria-hidden"),
    }));
    assert.equal(midClose.state, "closing");
    assert.equal(midClose.ariaHidden, "true");
    assert.notEqual(midClose.transform, "none");
    await reasonDrawer.waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() => document.activeElement?.id),
      "rail-reason",
    );

    // 3. Escape close.
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#reason-drawer[data-state='closing']");
    await reasonDrawer.waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() => document.activeElement?.id),
      "rail-reason",
    );

    // 4. No overlay: the canvas outside the card stays interactive; a click on
    //    the board selects and dismisses the card (revision 4).
    await page.locator("#rail-owl").click();
    await page.waitForSelector("#owl-drawer[data-state='open']");
    assert.equal(await owlDrawer.getAttribute("aria-modal"), null);
    assert.equal(await owlDrawer.getAttribute("data-drawer"), "true");
    assert.equal(
      await page.evaluate(() => {
        const el = document.elementFromPoint(80, 300);
        return Boolean(el?.closest("main"));
      }),
      true,
      "no overlay covers the canvas left of the card",
    );
    const person = nodeButton(page, "class", "Person");
    await person.click();
    assert.equal(
      await person.evaluate((el) => el.classList.contains("selected")),
      true,
      "canvas node is selectable while a card is open",
    );
    await page.waitForSelector("#owl-drawer[data-state='closing']");
    await owlDrawer.waitFor({ state: "detached" });

    // Reopen with the node still selected: a canvas click clears the selection
    // and also closes the card (click-away; see also scenario P step 4).
    await page.locator("#rail-owl").click();
    await page.waitForSelector("#owl-drawer[data-state='open']");
    await page.mouse.click(80, 300);
    assert.equal(
      await person.evaluate((el) => el.classList.contains("selected")),
      false,
      "outside click deselects on the canvas",
    );
    await page.waitForSelector("#owl-drawer[data-state='closing']");
    await owlDrawer.waitFor({ state: "detached" });

    await page.locator("#rail-owl").click();
    await page.waitForSelector("#owl-drawer[data-state='open']");
    await page.getByRole("button", { name: "Close OWL", exact: true }).click();
    await owlDrawer.waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() => document.activeElement?.id),
      "rail-owl",
    );

    // 5. Clicking the active rail tab closes; opening another rail panel swaps
    //    content in place (no detach/re-create gap).
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='closing']");
    await reasonDrawer.waitFor({ state: "detached" });

    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page.locator("#rail-owl").click();
    await page.waitForSelector("#owl-drawer[data-state='open']");
    assert.equal(await reasonDrawer.count(), 0);
    assert.equal(await page.getByRole("dialog", { name: "OWL" }).count(), 1);
    // Still the same open phase, no closing/entering gap.
    assert.equal(
      await owlDrawer.getAttribute("data-state"),
      "open",
    );
    await page.getByRole("button", { name: "Close OWL", exact: true }).click();
    await owlDrawer.waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() => document.activeElement?.id),
      "rail-owl",
    );

    // Opening another panel (title menu) slides the drawer out as well.
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page.locator("button[data-file-menu-trigger]").click();
    await page.waitForSelector("#reason-drawer[data-state='closing']");
    await reasonDrawer.waitFor({ state: "detached" });
    assert.equal(await page.getByRole("menu", { name: "File menu" }).count(), 1);
    await page.keyboard.press("Escape");
    await page.getByRole("menu", { name: "File menu" }).waitFor({ state: "detached" });

    // 6. Reopen mid-exit resumes open; stale exit does not unmount it.
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page.getByRole("button", { name: "Close Reasoner", exact: true }).click();
    await page.waitForSelector("#reason-drawer[data-state='closing']");
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page.waitForTimeout(400);
    assert.equal(await reasonDrawer.count(), 1);
    assert.equal(await reasonDrawer.getAttribute("data-state"), "open");
    await page.keyboard.press("Escape");
    await reasonDrawer.waitFor({ state: "detached" });

    // 7. Tool drawer: the same host/geometry; close shows closing → detached.
    await page.locator('button[aria-label="Properties"]').click();
    await page.waitForSelector("#properties-drawer[data-state='open']");
    await page.waitForFunction(() => {
      const el = document.querySelector("#properties-drawer");
      return el ? getComputedStyle(el).transform === "none" : false;
    });
    assert.equal(
      await page
        .locator("#properties-drawer")
        .evaluate((el) => getComputedStyle(el).transform),
      "none",
    );
    await page
      .getByRole("button", { name: "Close Properties", exact: true })
      .click();
    await page.waitForSelector("#properties-drawer[data-state='closing']");
    const toolMidClose = await page
      .locator("#properties-drawer")
      .evaluate((el) => ({
        state: el.getAttribute("data-state"),
        transform: getComputedStyle(el).transform,
        ariaHidden: el.getAttribute("aria-hidden"),
      }));
    assert.equal(toolMidClose.state, "closing");
    assert.equal(toolMidClose.ariaHidden, "true");
    assert.notEqual(toolMidClose.transform, "none");
    await page.locator("#properties-drawer").waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(
        () => document.activeElement?.getAttribute("aria-label"),
      ),
      "Properties",
    );

    // 8. Reduced motion: close removes the node quickly without the exit wait.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page.getByRole("button", { name: "Close Reasoner", exact: true }).click();
    await reasonDrawer.waitFor({ state: "detached", timeout: 500 });
    assert.equal(
      await page.evaluate(() => document.activeElement?.id),
      "rail-reason",
    );
  });
});

await scenario("L — inferred curves", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);
    await loadSample(page, "Try Example", /Open "Example"\?/);
    await waitForClass(page, "Person");

    // Show both layers before capturing stated paths, so the reasoner's
    // auto-reveal cannot change which stated edges exist.
    if (!(await isLayerOn(page, "individuals"))) {
      await toggleLayer(page, "individuals");
    }
    await nodeButton(page, "individual", "Fluffy").waitFor();
    const statedBefore = await readStatedPaths(page);
    assert.equal(statedBefore.length, 18);

    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    const drawer = page.getByRole("dialog", { name: "Reasoner" });
    assert.ok(
      (await drawer.textContent()).includes(
        "Inferred facts appear as dotted curves: green, or red when they take part in a contradiction.",
      ),
    );

    const runButtonState = (button) =>
      button.evaluate((el) => {
        const cs = getComputedStyle(el);
        const dot = el.querySelector("[data-reasoner-run-dot]");
        return {
          bg: cs.backgroundColor,
          dot: dot ? getComputedStyle(dot).backgroundColor : null,
          pressed: el.getAttribute("aria-pressed"),
        };
      });

    const switchStyle = await drawer.locator('[role="tablist"]').evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        height: el.getBoundingClientRect().height,
        shadow: cs.boxShadow,
        radius: parseFloat(cs.borderTopLeftRadius),
      };
    });
    assert.ok(
      Math.abs(switchStyle.height - 38) <= 0.6,
      `switch well height ${switchStyle.height}`,
    );
    assert.ok(switchStyle.shadow.includes("inset"), "switch is a clay well");
    assert.ok(switchStyle.radius >= 19, "switch well is pill-shaped");

    const inferredTab = drawer.getByRole("tab", { name: /Inferred/ });
    const issuesTab = drawer.getByRole("tab", { name: /Issues/ });
    assert.equal(await inferredTab.getAttribute("aria-selected"), "true");
    assert.equal(await issuesTab.getAttribute("aria-selected"), "false");
    assert.equal(
      await inferredTab.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(255, 254, 251)",
      "selected switch tab is the white latch",
    );
    assert.equal(
      await issuesTab.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(245, 240, 231)",
      "unselected switch tab is a clay pebble",
    );

    const chipStyle = (tone) =>
      drawer.locator(`[data-tone="${tone}"]`).evaluate((el) => {
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundColor, color: cs.color };
      });
    assert.deepEqual(await chipStyle("inferred"), {
      bg: "rgb(255, 233, 224)",
      color: "rgb(255, 106, 61)",
    });
    assert.deepEqual(await chipStyle("issues"), {
      bg: "rgb(250, 230, 227)",
      color: "rgb(159, 39, 39)",
    });

    // Idle Start is a rest clay pebble with a taupe dot.
    await page.mouse.move(4, 500);
    await page.waitForTimeout(200);
    const startButton = drawer.getByRole("button", { name: "Start reasoner", exact: true });
    const startState = await runButtonState(startButton);
    assert.equal(startState.bg, "rgb(245, 240, 231)", "idle Start is rest clay");
    assert.equal(startState.dot, "rgb(181, 167, 150)", "idle Start dot is taupe");
    assert.equal(startState.pressed, "false");

    await startButton.click();
    await drawer.getByRole("button", { name: "Stop reasoner", exact: true }).waitFor();
    await page.waitForTimeout(240);
    const stopButton = drawer.getByRole("button", { name: "Stop reasoner", exact: true });
    const stopState = await runButtonState(stopButton);
    assert.equal(stopState.bg, "rgb(255, 254, 251)", "running Stop is the white latch");
    assert.equal(stopState.dot, "rgb(255, 106, 61)", "running Stop dot is orange");
    assert.equal(stopState.pressed, "true");

    const runningReason = await page.locator("#rail-reason").evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, color: cs.color };
    });
    assert.equal(runningReason.bg, "rgb(255, 254, 251)", "running Reason is the white latch");
    assert.equal(runningReason.color, "rgb(37, 47, 28)", "running Reason uses ink");
    const runningDot = page.locator(
      '#rail-reason [data-reasoner-dot][data-reasoner-active="true"]',
    );
    const dotStyle = await runningDot.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, shadow: cs.boxShadow };
    });
    assert.equal(dotStyle.bg, "rgb(255, 106, 61)", "running dot uses the inferred colour");
    assert.equal(dotStyle.shadow, "none", "running dot has no ring");
    const drawerText = (await drawer.textContent()) ?? "";
    assert.ok(drawerText.includes("The reasoner found 3 new facts and 2 contradictions."));
    assert.ok((await drawer.getByRole("tab", { name: /Inferred/ }).textContent()).includes("3"));
    assert.ok((await drawer.getByRole("tab", { name: /Issues/ }).textContent()).includes("2"));

    // Rule badges carry the issue state: inferred colour by default, red + warning
    // triangle + hidden phrase for the two Fluffy inferences.
    for (const [text, issue] of [
      ["Rex is a Pet", false],
      ["Fluffy is a Pet", true],
      ["Fluffy is a Person", true],
    ]) {
      const badge = drawer
        .locator('[role="tabpanel"] button')
        .filter({ hasText: text })
        .locator('[class*="ruleBadge"]')
        .first();
      const style = await badge.evaluate((el) => {
        const cs = getComputedStyle(el);
        const icon = el.querySelector("svg");
        return {
          bg: cs.backgroundColor,
          color: cs.color,
          dataIssue: el.getAttribute("data-issue") === "true",
          hasIcon: Boolean(icon),
          iconColor: icon ? getComputedStyle(icon).color : null,
          text: el.textContent ?? "",
        };
      });
      assert.equal(style.bg, issue ? "rgb(250, 230, 227)" : "rgb(255, 233, 224)", `${text} badge bg`);
      assert.equal(style.color, issue ? "rgb(159, 39, 39)" : "rgb(255, 106, 61)", `${text} badge text`);
      assert.equal(style.dataIssue, issue, `${text} badge data-issue`);
      assert.equal(style.hasIcon, issue, `${text} warning icon`);
      assert.equal(style.text.includes("has an issue"), issue, `${text} sr-only issue text`);
      if (issue) {
        assert.equal(style.iconColor, "rgb(159, 39, 39)", `${text} icon is red`);
        const badgeBox = await badge.boundingBox();
        const iconBox = await badge.locator("svg").boundingBox();
        assert.ok(badgeBox && iconBox);
        assert.ok(
          iconBox.x > badgeBox.x + badgeBox.width / 2,
          `${text} warning icon sits to the right of the badge text`,
        );
      }
    }
    await page.keyboard.press("Escape");
    await page.locator("#reason-drawer").waitFor({ state: "detached" });

    // Stated wires must be byte-identical while the reasoner is on.
    assert.deepEqual(await readStatedPaths(page), statedBefore);
    await shot(page, "rev3-inferred-curves");

    const inferredInfo = await page.evaluate(() =>
      [...document.querySelectorAll("main svg g.wire.inferred")].map((group) => {
        const trace = group.querySelector("path[data-part='trace']");
        const cs = trace ? getComputedStyle(trace) : null;
        const label = document.querySelector(
          `button.edge.inferred[data-edge-id="${group.getAttribute("data-edge-id")}"]`,
        );
        const lcs = label ? getComputedStyle(label) : null;
        return {
          d: trace?.getAttribute("d") ?? "",
          stroke: cs?.stroke ?? "",
          dasharray: cs?.strokeDasharray ?? "",
          linecap: cs?.strokeLinecap ?? "",
          animationName: cs?.animationName ?? "",
          animationDuration: cs?.animationDuration ?? "",
          period: trace?.style.getPropertyValue("--inferred-period") ?? "",
          offset: trace?.style.getPropertyValue("--inferred-offset") ?? "",
          labelColor: lcs?.color ?? "",
          labelBg: lcs?.backgroundColor ?? "",
          labelBorderColor: lcs?.borderTopColor ?? "",
          labelBorderStyle: lcs?.borderTopStyle ?? "",
          labelName: label?.getAttribute("aria-label") ?? "",
          dataIssue: group.getAttribute("data-issue") === "true",
          labelIssue: label?.getAttribute("data-issue") === "true",
        };
      }),
    );
    const ISSUE_INFERRED_LABELS = new Set([
      "inferred type Fluffy Pet",
      "inferred type Fluffy Person",
    ]);
    assert.equal(inferredInfo.length, 3);
    for (const info of inferredInfo) {
      const issue = ISSUE_INFERRED_LABELS.has(info.labelName);
      // Exactly one M and one C, no L/Q — a single gently bowed cubic arc.
      const commands = info.d.match(/[A-Za-z]/g) ?? [];
      assert.deepEqual(commands, ["M", "C"], `single cubic arc: ${info.d}`);
      assertGentleInferredArc(info.d, "example inferred arc");
      assert.ok(!/NaN|undefined|Infinity/.test(info.d), info.d);
      assert.equal(info.linecap, "round");
      const parts = info.dasharray.split(/[ ,]+/).filter(Boolean).map((value) => parseFloat(value));
      assert.equal(parts.length, 2, info.dasharray);
      assert.ok(parts[0] < parts[1] / 4, `dotted dash array: ${info.dasharray}`);
      assert.notEqual(info.animationName, "none");
      assert.ok(parseFloat(info.animationDuration) > 0);
      assert.ok(parseFloat(info.offset) < 0, `negative offset: ${info.offset}`);
      assert.ok(parseFloat(info.period) > 0);
      assert.equal(info.dataIssue, issue, `${info.labelName} edge issue flag`);
      assert.equal(info.labelIssue, issue, `${info.labelName} label issue flag`);
      assert.equal(
        info.stroke,
        issue ? "rgb(203, 52, 52)" : "rgb(255, 106, 61)",
        `${info.labelName} stroke`,
      );
      assert.equal(
        info.labelColor,
        issue ? "rgb(159, 39, 39)" : "rgb(255, 106, 61)",
        `${info.labelName} label text`,
      );
      assert.equal(
        info.labelBg,
        issue ? "rgb(250, 230, 227)" : "rgb(255, 233, 224)",
        `${info.labelName} label bg`,
      );
      assert.equal(
        info.labelBorderColor,
        issue ? "rgb(159, 39, 39)" : "rgb(255, 106, 61)",
        `${info.labelName} label border`,
      );
      assert.equal(info.labelBorderStyle, "dotted");
    }
    assert.equal(inferredInfo.filter((info) => info.dataIssue).length, 2);
    assert.equal(inferredInfo.filter((info) => !info.dataIssue).length, 1);

    // Revision 3 — inferred terminals are closed triangles filled with the wire colour.
    const inferredTerminalInfo = await page.evaluate(() =>
      [...document.querySelectorAll("main svg g.wire.inferred")].map((group) => {
        const trace = group.querySelector("path[data-part='trace']");
        const terminal = group.querySelector("g[class*='terminals'] path");
        return {
          id: group.getAttribute("data-edge-id") ?? "",
          d: terminal?.getAttribute("d") ?? "",
          fill: terminal ? getComputedStyle(terminal).fill : "",
          stroke: trace ? getComputedStyle(trace).stroke : "",
        };
      }),
    );
    assert.equal(inferredTerminalInfo.length, 3);
    for (const info of inferredTerminalInfo) {
      assert.deepEqual(info.d.match(/[A-Z]/g), ["M", "L", "L", "Z"], `${info.id} closed triangle`);
      assert.equal(info.fill, info.stroke, `${info.id} terminal fill follows the wire`);
    }
    assert.equal(
      inferredTerminalInfo.filter((info) => info.fill === "rgb(255, 106, 61)").length,
      1,
      "one clean inferred triangle",
    );
    assert.equal(
      inferredTerminalInfo.filter((info) => info.fill === "rgb(203, 52, 52)").length,
      2,
      "two issue-red inferred triangles",
    );

    const classLinks = await page.evaluate(() => {
      const read = (selector) => {
        const group = document.querySelector(selector);
        const trace = group?.querySelector("path[data-part='trace']");
        const terminal = group?.querySelector("g[class*='terminals'] path");
        return terminal && trace
          ? {
              d: terminal.getAttribute("d") ?? "",
              fill: getComputedStyle(terminal).fill,
              stroke: getComputedStyle(trace).stroke,
            }
          : null;
      };
      return {
        subclass: read("main svg g.wire.subclass"),
        disjoint: read("main svg g.wire.disjoint"),
      };
    });
    assert.ok(classLinks.subclass, "the Example subclass wire is visible");
    assert.deepEqual(classLinks.subclass.d.match(/[A-Z]/g), ["M", "L", "L", "Z"]);
    assert.equal(classLinks.subclass.fill, classLinks.subclass.stroke);
    assert.equal(classLinks.subclass.fill, "rgb(45, 63, 29)");
    assert.notEqual(classLinks.subclass.fill, "rgb(255, 255, 255)", "subclass is no longer hollow");
    assert.ok(classLinks.disjoint, "the Example disjoint wire is visible");
    assert.equal(classLinks.disjoint.fill, "none");
    assert.equal((classLinks.disjoint.d.match(/M/g) ?? []).length, 2);
    assert.ok(!classLinks.disjoint.d.includes("Z"), "disjoint ends are bars, not triangles");

    // Stated wires: straight (M…L), rounded orthogonal (M/L/Q), or one near-straight cubic (M…C).
    const statedPaths = await page
      .locator("main svg g.wire:not(.inferred) path[data-part='trace']")
      .evaluateAll((paths) => paths.map((path) => path.getAttribute("d") ?? ""));
    assert.equal(statedPaths.length, 18, "Example has 18 stated traces");
    const cPaths = statedPaths.filter((d) => d.includes("C"));
    const qPaths = statedPaths.filter((d) => d.includes("Q"));
    assert.equal(cPaths.length, 9, "9 near-straight cubics");
    assert.equal(qPaths.length, 8, "8 rounded orthogonal wires");
    assert.equal(
      statedPaths.filter((d) => !d.includes("C") && !d.includes("Q")).length,
      1,
      "one straight wire",
    );
    for (const d of statedPaths) {
      if (d.includes("C")) {
        assertSmoothStatedCubic(d);
      } else {
        const parsed = assertRoundedOrthogonalPath(d);
        for (const corner of parsed.corners) {
          const radius = Math.hypot(
            corner.via.x - corner.from.x,
            corner.via.y - corner.from.y,
          );
          assert.ok(radius >= 10, `no micro rounded corner remains: ${d}`);
        }
      }
    }

    // Focused inferred fact keeps the inferred-colour label outline and wire.
    await page
      .getByRole("button", { name: "inferred type Rex Pet", exact: true })
      .click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    const focusedLabel = page.getByRole("button", {
      name: "inferred type Rex Pet",
      exact: true,
    });
    await page.waitForFunction(
      () =>
        document
          .querySelector('button.edge.inferred[aria-label="inferred type Rex Pet"]')
          ?.classList.contains("focused") === true,
    );
    const focusedColours = await focusedLabel.evaluate((el) => ({
      color: getComputedStyle(el).color,
      outline: getComputedStyle(el).outlineColor,
    }));
    assert.equal(focusedColours.color, "rgb(255, 106, 61)");
    assert.equal(focusedColours.outline, "rgb(255, 106, 61)");
    await page.keyboard.press("Escape");
    await page.locator("#reason-drawer").waitFor({ state: "detached" });

    // An issue-inferred label stays red while focused.
    await page
      .getByRole("button", { name: "inferred type Fluffy Pet", exact: true })
      .click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page.waitForFunction(
      () =>
        document
          .querySelector('button.edge.inferred[aria-label="inferred type Fluffy Pet"]')
          ?.classList.contains("focused") === true,
    );
    const focusedIssueColours = await page
      .getByRole("button", { name: "inferred type Fluffy Pet", exact: true })
      .evaluate((el) => ({
        color: getComputedStyle(el).color,
        outline: getComputedStyle(el).outlineColor,
      }));
    assert.equal(focusedIssueColours.color, "rgb(159, 39, 39)");
    assert.equal(focusedIssueColours.outline, "rgb(159, 39, 39)");
    await page.keyboard.press("Escape");
    await page.locator("#reason-drawer").waitFor({ state: "detached" });

    // Highlighting a node keeps its connected inferred edge and ports in the inferred colour.
    await nodeButton(page, "individual", "Rex").click();
    await page
      .getByRole("button", { name: "Highlight connections", exact: true })
      .click();
    await page.waitForTimeout(200);
    const connectedInferred = page.locator(
      "main svg g.wire.inferred[data-connected='true']",
    );
    assert.equal(await connectedInferred.count(), 1);
    const portFill = await connectedInferred
      .locator("circle")
      .first()
      .evaluate((el) => getComputedStyle(el).fill);
    assert.equal(portFill, "rgb(255, 106, 61)");
    await page.keyboard.press("Escape");

    // Highlighting Fluffy keeps both connected issue edges and their ports red.
    await nodeButton(page, "individual", "Fluffy").click();
    await page
      .getByRole("button", { name: "Highlight connections", exact: true })
      .click();
    await page.waitForTimeout(200);
    const connectedIssue = page.locator(
      "main svg g.wire.inferred[data-connected='true'][data-issue='true']",
    );
    assert.equal(await connectedIssue.count(), 2);
    const issuePortFills = await connectedIssue
      .locator("circle")
      .evaluateAll((circles) => circles.map((el) => getComputedStyle(el).fill));
    assert.ok(issuePortFills.length > 0);
    for (const fill of issuePortFills) assert.equal(fill, "rgb(203, 52, 52)");
    await page.keyboard.press("Escape");

    // Reduced motion freezes the flow animation.
    await page.emulateMedia({ reducedMotion: "reduce" });
    const reducedNames = await page
      .locator("main svg g.wire.inferred path[data-part='trace']")
      .evaluateAll((paths) => paths.map((path) => getComputedStyle(path).animationName));
    assert.ok(reducedNames.length === 3);
    for (const name of reducedNames) assert.equal(name, "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });

    // Stop reasoner removes all inferred curves; labels detach.
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    const reasonDrawer = page.getByRole("dialog", { name: "Reasoner" });
    await reasonDrawer.getByRole("button", { name: "Stop reasoner", exact: true }).click();
    await reasonDrawer.getByRole("button", { name: "Start reasoner", exact: true }).waitFor();
    assert.equal(await page.locator("main svg g.wire.inferred").count(), 0);
    assert.equal(await page.locator("button.edge.inferred").count(), 0);
    // Stopping the reasoner does not move stated wires either.
    assert.deepEqual(await readStatedPaths(page), statedBefore);
    assert.ok(
      ((await reasonDrawer.textContent()) ?? "").includes(
        "Inferred facts appear as dotted curves: green, or red when they take part in a contradiction.",
      ),
    );
    await page.mouse.move(4, 500);
    await page.waitForTimeout(240);
    const stoppedStart = await runButtonState(
      reasonDrawer.getByRole("button", { name: "Start reasoner", exact: true }),
    );
    assert.equal(stoppedStart.bg, "rgb(245, 240, 231)", "stopped Start is rest clay");
    assert.equal(stoppedStart.dot, "rgb(181, 167, 150)", "stopped Start dot is taupe");
    assert.equal(stoppedStart.pressed, "false");
    const stoppedDot = await page
      .locator("#rail-reason [data-reasoner-dot]")
      .evaluate((el) => ({
        active: el.getAttribute("data-reasoner-active"),
        bg: getComputedStyle(el).backgroundColor,
      }));
    assert.equal(stoppedDot.active, "false");
    assert.equal(stoppedDot.bg, "rgb(181, 167, 150)");
  });
});

await scenario("M — floating top chrome and full-window canvas", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);
    await noHorizontalScroll(page);

    // No header band; the canvas is the full viewport.
    assert.equal(await page.locator("header").count(), 0);
    const windowSize = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }));
    const board = await page.locator("main").boundingBox();
    assert.ok(
      Math.abs(board.x) <= 1 && Math.abs(board.y) <= 1,
      `board at origin: ${JSON.stringify(board)}`,
    );
    assert.ok(Math.abs(board.width - windowSize.width) <= 1, "board full width");
    assert.ok(Math.abs(board.height - windowSize.height) <= 1, "board full height");

    const chrome = topChrome(page);
    await chrome.waitFor();
    assert.equal(
      await chrome.evaluate((el) => getComputedStyle(el).pointerEvents),
      "none",
    );
    assert.equal(
      await chrome.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgba(0, 0, 0, 0)",
    );
    assert.equal(
      await chrome.evaluate((el) => getComputedStyle(el).borderBottomWidth),
      "0px",
    );

    // Removed chrome.
    assert.equal(await button(page, "Saved locally").count(), 0);
    assert.equal(await page.getByRole("group", { name: "Zoom controls" }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Zoom in", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Zoom out", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Export JSON", exact: true }).count(), 0);
    assert.equal(
      await page.locator("[data-save-status]").getAttribute("data-save-status"),
      "Saved locally",
    );

    // Required controls are in the top band and ordered left → tools → views.
    const band = await topBand(page);
    assert.equal(band, 64);
    const clusterHeights = await page.evaluate(() => {
      const height = (el) => el?.getBoundingClientRect().height ?? 0;
      return {
        tools: height(document.querySelector('aside[aria-label="Tools"]')),
        layers: height(
          document.querySelector('[aria-label="Visible layers"]'),
        ),
        semantic: height(
          document.querySelector("#rail-owl")?.parentElement?.parentElement,
        ),
      };
    });
    assert.deepEqual(
      clusterHeights,
      { tools: 44, layers: 38, semantic: 44 },
      "wells keep v0.6 outer heights after border removal",
    );
    const titleBox = await page.locator("button[data-file-menu-trigger]").boundingBox();
    const classesBox = await layerButton(page, "classes").boundingBox();
    const individualsBox = await layerButton(page, "individuals").boundingBox();
    const reasonBox = await page.locator("#rail-reason").boundingBox();
    const owlBox = await page.locator("#rail-owl").boundingBox();
    const fitBox = await page.getByRole("button", { name: "Fit graph", exact: true }).boundingBox();
    const toolsBox = await tools(page).boundingBox();
    for (const [name, box] of Object.entries({
      titleBox,
      toolsBox,
      classesBox,
      individualsBox,
      reasonBox,
      owlBox,
      fitBox,
    })) {
      assert.ok(box && box.width > 0 && box.height > 0, `${name} visible`);
      assert.ok(box.y >= 0 && box.y + box.height <= band, `${name} inside top band`);
    }
    assert.ok(reasonBox.x > classesBox.x, "Reason right of layer switch");
    assert.ok(owlBox.x > reasonBox.x, "OWL right of Reason");
    assert.ok(fitBox.x > owlBox.x, "Fit graph right of OWL");
    assert.ok(titleBox.x + titleBox.width < toolsBox.x, "title left of tools");
    assert.ok(toolsBox.x + toolsBox.width < classesBox.x, "tools left of right cluster");
    const toolsCentre = toolsBox.x + toolsBox.width / 2;
    assert.ok(
      Math.abs(toolsCentre - windowSize.width / 2) <= 2,
      `tools pill centred: ${toolsCentre} vs ${windowSize.width / 2}`,
    );
    assert.ok((await page.locator("#rail-reason").textContent()).includes("Reason"));
    assert.ok((await page.locator("#rail-owl").textContent()).includes("OWL"));

    // Export lives only in the title menu.
    const m = await openTitleMenu(page);
    assert.equal(
      await m.getByRole("button", { name: "Export JSON", exact: true }).count(),
      1,
    );
    await shot(page, "M-title-menu");
    const downloadPromise = page.waitForEvent("download");
    await m.getByRole("button", { name: "Export JSON", exact: true }).click();
    const download = await downloadPromise;
    assert.ok((await download.suggestedFilename()).endsWith(".json"));

    await loadSample(page, "Try Example", /Open "Example"\?/);
    await waitForClass(page, "Person");
    await noHorizontalScroll(page);
    await shot(page, "M-example");

    // Fit frames nodes below the chrome.
    await click(page, "Fit graph");
    await page.waitForTimeout(160);
    const fitBoard = await page.locator("main").boundingBox();
    for (const name of ["Car", "Person", "Pet", "Dog", "Cat", "Water"]) {
      const box = await page
        .getByRole("button", { name: `class ${name}`, exact: true })
        .boundingBox();
      assert.ok(isInsideBox(box, fitBoard), `${name} inside board`);
      assert.ok(box.y >= band - 1, `${name} below chrome after fit: ${box.y}`);
    }

    // Panning moves the graph up under the transparent parts of the chrome.
    // With both layers on at the 12-node fit, the centred tools pill sits above
    // class Person's x (731); pan diagonally so the card lands in the transparent
    // gap left of the tools (x 531, y 45 — still inside the top band).
    const person = page.getByRole("button", { name: "class Person", exact: true });
    const personBefore = await person.boundingBox();
    await page.mouse.move(300, 520);
    await page.mouse.down();
    await page.mouse.move(100, 180, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(140);
    const personAfter = await person.boundingBox();
    assert.ok(personAfter.y < personBefore.y - 200, "pan moves the graph up");
    assert.ok(personAfter.y < 64, "a card can sit under the top chrome band");
    const personCentre = centerOf(personAfter);
    const stillHittable = await page.evaluate(
      ({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return Boolean(
          el?.closest?.('button.plate[aria-label="class Person"]'),
        );
      },
      personCentre,
    );
    assert.ok(stillHittable, "a card under the chrome is not clipped or blocked");
    const boardAfterPan = await page.locator("main").boundingBox();
    assert.ok(Math.abs(boardAfterPan.height - windowSize.height) <= 1);
    await shot(page, "M-panned-under-chrome");

    // Reset framing; drawers start below the chrome, flush right, and the top
    // chrome stays clickable above the card (there is no overlay).
    await click(page, "Fit graph");
    await page.waitForTimeout(140);
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    assert.equal(
      await page.locator('[role="dialog"][aria-modal="true"]').count(),
      0,
      "Reasoner card is non-modal (no overlay/modal backdrop)",
    );
    await page.waitForTimeout(350);
    const reasonDrawer = page.locator("#reason-drawer");
    const reasonDrawerBox = await reasonDrawer.boundingBox();
    assert.ok(
      Math.abs(reasonDrawerBox.y - band) <= 1,
      `drawer top below chrome: ${reasonDrawerBox.y}`,
    );
    assert.ok(
      Math.abs(reasonDrawerBox.x + reasonDrawerBox.width - windowSize.width) <= 1,
      "drawer flush right",
    );
    assert.equal(await page.getByRole("dialog", { name: "Reasoner" }).count(), 1);
    await shot(page, "M-reasoner-drawer");
    await page.locator("#rail-owl").click();
    await page.waitForSelector("#owl-drawer[data-state='open']");
    await page.waitForTimeout(350);
    const owlDrawerBox = await page.locator("#owl-drawer").boundingBox();
    assert.ok(Math.abs(owlDrawerBox.y - band) <= 1);
    assert.ok(Math.abs(owlDrawerBox.width - 600) <= 1);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "OWL" }).waitFor({ state: "detached" });
    await page.locator("#owl-drawer").waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement?.id), "rail-owl");

    // Panels open below the chrome and Escape returns focus to the tool button.
    await tools(page).getByRole("button", { name: "Properties", exact: true }).click();
    const properties = page.getByRole("dialog", { name: "Properties" });
    await properties.waitFor();
    await page.waitForFunction(() => {
      const el = document.querySelector("#properties-drawer");
      return el ? getComputedStyle(el).transform === "none" : false;
    });
    const propertiesBox = await properties.boundingBox();
    assert.ok(propertiesBox.y >= band, `panel below chrome: ${propertiesBox.y}`);
    assert.ok(
      Math.abs(propertiesBox.y - 64) <= 1,
      `properties drawer top: ${propertiesBox.y}`,
    );
    assert.ok(
      Math.abs(propertiesBox.width - 480) <= 1,
      `properties drawer width: ${propertiesBox.width}`,
    );
    assert.ok(
      Math.abs(propertiesBox.x + propertiesBox.width - windowSize.width) <= 1,
      "properties drawer flush right",
    );
    await shot(page, "M-properties-panel");
    await page.keyboard.press("Escape");
    await properties.waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "Properties",
    );

    // The Reason button closes its own drawer.
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page.locator("#rail-reason").click();
    await page.locator("#reason-drawer").waitFor({ state: "detached" });
  });

  // Memory-only warning stays visible in the top chrome; it is icon-only on
  // phones. Also check the two-row chrome's drawer/panel offsets.
  await withHandle(
    {
      viewport: { width: 390, height: 844 },
      initScript: () => {
        Object.defineProperty(window, "indexedDB", {
          configurable: true,
          value: {
            open() {
              throw new Error("indexedDB blocked");
            },
          },
        });
      },
    },
    async ({ page }) => {
      await startup(page, "Memory only");
      await noHorizontalScroll(page);
      const warning = page.getByRole("button", { name: "Memory only", exact: true });
      await warning.waitFor();
      const warningBox = await warning.boundingBox();
      assert.ok(warningBox && warningBox.width > 0 && warningBox.height > 0);
      assert.ok(warningBox.y >= 0 && warningBox.y + warningBox.height <= 116);
      assert.ok(
        (await page.getByRole("status").textContent()).includes(
          "Local data unavailable",
        ),
      );
      assert.equal(await button(page, "Saved locally").count(), 0);
      await shot(page, "M-mobile-memory");

      await page.locator("#rail-reason").click();
      await page.waitForSelector("#reason-drawer[data-state='open']");
      assert.equal(
        await page.locator('[role="dialog"][aria-modal="true"]').count(),
        0,
        "mobile Reasoner card is non-modal",
      );
      await page.waitForTimeout(350);
      const drawerBox = await page.locator("#reason-drawer").boundingBox();
      assert.ok(
        Math.abs(drawerBox.y - 116) <= 1,
        `mobile drawer starts below two-row chrome: ${drawerBox.y}`,
      );
      await page.keyboard.press("Escape");
      await page.locator("#reason-drawer").waitFor({ state: "detached" });

      await tools(page).getByRole("button", { name: "Properties", exact: true }).click();
      const props = page.getByRole("dialog", { name: "Properties" });
      await props.waitFor();
      await page.waitForFunction(() => {
        const el = document.querySelector("#properties-drawer");
        return el ? getComputedStyle(el).transform === "none" : false;
      });
      const propsBox = await props.boundingBox();
      assert.ok(propsBox.y >= 116, "mobile panel below two-row chrome");
      assert.ok(propsBox.x >= 0 && propsBox.x + propsBox.width <= 390);
      assert.ok(
        Math.abs(propsBox.y - 116) <= 1,
        `mobile properties drawer starts at 116: ${propsBox.y}`,
      );
      assert.ok(
        Math.abs(propsBox.width - 390) <= 1,
        `mobile properties drawer full width: ${propsBox.width}`,
      );
      await page.keyboard.press("Escape");
      await props.waitFor({ state: "detached" });
    },
  );

  // Breakpoint audit: no overflow, clusters ordered, labels hide at the
  // documented widths, tools centred on ≥1024 and on a second row on ≤640.
  for (const width of [1200, 1024, 900, 780, 640, 390, 360]) {
    await withHandle({ viewport: { width, height: 800 } }, async ({ page }) => {
      await startup(page);
      await noHorizontalScroll(page);
      const band = await topBand(page);
      assert.equal(band, width <= 640 ? 116 : 64, `${width}: safe band`);
      const boxes = {
        title: await page.locator("button[data-file-menu-trigger]").boundingBox(),
        tools: await tools(page).boundingBox(),
        layers: await page.locator('[aria-label="Visible layers"]').boundingBox(),
        reason: await page.locator("#rail-reason").boundingBox(),
        owl: await page.locator("#rail-owl").boundingBox(),
        fit: await page.getByRole("button", { name: "Fit graph", exact: true }).boundingBox(),
      };
      for (const [name, box] of Object.entries(boxes)) {
        assert.ok(box && box.width > 0 && box.height > 0, `${width}: ${name} visible`);
        assert.ok(
          box.y >= 0 && box.y + box.height <= band,
          `${width}: ${name} in top band`,
        );
      }
      assert.ok(boxes.reason.x > boxes.layers.x, `${width}: Reason right of layers`);
      assert.ok(boxes.owl.x > boxes.reason.x, `${width}: OWL right of Reason`);
      assert.ok(boxes.fit.x > boxes.owl.x, `${width}: Fit right of OWL`);
      if (width >= 1024) {
        const centre = boxes.tools.x + boxes.tools.width / 2;
        assert.ok(Math.abs(centre - width / 2) <= 2, `${width}: tools centred`);
      }
      if (width > 640) {
        assert.ok(
          boxes.tools.y + boxes.tools.height <= 56 + 1,
          `${width}: tools in first row`,
        );
      } else {
        assert.ok(boxes.tools.y > boxes.title.y + 20, `${width}: tools on second row`);
        assert.ok(
          Math.abs(boxes.tools.x + boxes.tools.width / 2 - width / 2) <= 2,
          `${width}: tools centred on second row`,
        );
      }
      const wordmarkSize = await page
        .locator("h1")
        .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
      assert.equal(wordmarkSize > 10, width >= 1024, `${width}: wordmark visibility`);
      const layerLabelVisible = await layerButton(page, "classes")
        .locator("span")
        .filter({ hasText: "Classes" })
        .isVisible();
      assert.equal(layerLabelVisible, width >= 781, `${width}: layer label visibility`);
      const semanticLabelVisible = await page
        .locator("#rail-reason")
        .locator("span")
        .filter({ hasText: "Reason" })
        .isVisible();
      assert.equal(
        semanticLabelVisible,
        width >= 1200,
        `${width}: Reason label visibility`,
      );
      assert.equal(await page.getByRole("button", { name: "Reasoner", exact: true }).count(), 1);
      assert.equal(await page.getByRole("button", { name: "OWL", exact: true }).count(), 1);
      assert.equal(await page.getByRole("button", { name: "Fit graph", exact: true }).count(), 1);
      assert.equal(
        await tools(page).getByRole("button", { name: "Add class", exact: true }).count(),
        1,
      );
      await shot(page, `M-responsive-${width}`);
    });
  }
});

await scenario("N — non-modal cards, live canvas and surface styling", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);
    await expectCardShadow(welcome(page), "Welcome card");

    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");

    const person = nodeButton(page, "class", "Person");
    const pet = nodeButton(page, "class", "Pet");
    const reasonDrawer = page.locator("#reason-drawer");
    const owlDrawer = page.locator("#owl-drawer");
    const drawerLeftEdge = 1440 - 480;

    // Canvas node cards keep their old elevation.
    const nodeShadow = await person.evaluate(
      (el) => getComputedStyle(el).boxShadow,
    );
    assert.ok(
      nodeShadow.includes("0px 3px 8px") &&
        !nodeShadow.includes("0px 24px 48px"),
      `canvas node shadow unchanged: ${nodeShadow}`,
    );

    // 1. Non-modal open: no overlay, no dim, no aria-modal.
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page.waitForTimeout(320);
    assert.equal(await reasonDrawer.getAttribute("aria-modal"), null);
    assert.equal(await reasonDrawer.getAttribute("data-drawer"), "true");
    assert.equal(
      await page.locator('[role="dialog"][aria-modal="true"]').count(),
      0,
      "the drawer is not a modal dialog",
    );
    const outside = await page.evaluate(() => {
      const el = document.elementFromPoint(80, 300);
      return Boolean(el?.closest("main"));
    });
    assert.ok(outside, "canvas is not covered by an overlay with a card open");
    assert.equal(
      await page
        .locator("main")
        .evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(245, 241, 232)",
      "canvas keeps --canvas (no dimming layer)",
    );
    await expectCardShadow(reasonDrawer, "Reasoner card");
    await shot(page, "N-reasoner-open");

    // 2. Pointer interaction with the card open: a canvas click selects and
    //    dismisses the card; the selection bar appears once the card is gone.
    const beforePerson = await person.boundingBox();
    assert.ok(
      beforePerson && beforePerson.x + beforePerson.width < drawerLeftEdge,
      "Person is left of the Reasoner card",
    );
    await person.click();
    assert.equal(
      await person.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    await page.waitForSelector("#reason-drawer[data-state='closing']");
    await reasonDrawer.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Edit", exact: true }).waitFor();

    // Re-open Reasoner with the person still selected: the selection bar is
    // rendered again and sits above the drawer.
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    const barInfo = await page.evaluate(() => {
      const edit = document.querySelector('button[aria-label="Edit"]');
      const bar = edit?.parentElement;
      return bar
        ? {
            z: Number(getComputedStyle(bar).zIndex),
            shadow: getComputedStyle(bar).boxShadow,
          }
        : null;
    });
    assert.ok(barInfo && barInfo.z > 31, `selection bar above drawer: ${JSON.stringify(barInfo)}`);
    assert.ok(
      barInfo.shadow.includes("0px 24px 48px"),
      `selection bar uses --shadow-card: ${barInfo.shadow}`,
    );

    // A node drag also selects at pointerup, so it closes the card too.
    const p0 = centerOf(await person.boundingBox());
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    await page.mouse.move(p0.x + 80, p0.y + 40, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(140);
    const afterDrag = await person.boundingBox();
    assert.ok(afterDrag.x > beforePerson.x + 30, "node drag works with the card open");
    await page.waitForSelector("#reason-drawer[data-state='closing']");
    await reasonDrawer.waitFor({ state: "detached" });

    // Re-open Reasoner: panning the board and wheel-zoom keep the card open.
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    const petBeforePan = await pet.boundingBox();
    await page.mouse.move(80, 300);
    await page.mouse.down();
    await page.mouse.move(80, 220, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(140);
    const petAfterPan = await pet.boundingBox();
    assert.ok(petAfterPan.y < petBeforePan.y - 40, "board pan works with the card open");
    assert.equal(await reasonDrawer.getAttribute("data-state"), "open");

    const scaleBefore = await worldScale(page);
    await page.mouse.move(80, 300);
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(120);
    const scaleAfter = await worldScale(page);
    assert.ok(
      scaleAfter > scaleBefore,
      `wheel zoom works with the card open: ${scaleBefore} -> ${scaleAfter}`,
    );
    assert.equal(await reasonDrawer.getAttribute("data-state"), "open");
    await click(page, "Fit graph");
    await page.waitForTimeout(160);

    // Empty canvas click deselects and closes the card.
    await clickEmptyBoard(page);
    assert.equal(
      await person.evaluate((el) => el.classList.contains("selected")),
      false,
    );
    await page.waitForSelector("#reason-drawer[data-state='closing']");
    await reasonDrawer.waitFor({ state: "detached" });

    // Select the node with no card open, then open Reasoner: the selection
    // popover and editor form sit above the card; Escape closes the form first
    // and the card on the next press.
    await person.click();
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page
      .getByRole("button", { name: "Add connection", exact: true })
      .click();
    const connect = page.getByRole("button", {
      name: "Connect class",
      exact: true,
    });
    await connect.waitFor();
    const popoverShadow = await connect.evaluate((btn) => {
      const pop = btn.parentElement;
      return pop ? getComputedStyle(pop).boxShadow : "";
    });
    assert.ok(
      popoverShadow.includes("0px 24px 48px"),
      `Add popover uses --shadow-card: ${popoverShadow}`,
    );
    await page.keyboard.press("Escape");
    assert.equal(
      await page.getByRole("button", { name: "Connect class", exact: true }).count(),
      0,
    );
    assert.equal(await reasonDrawer.getAttribute("data-state"), "open");

    await click(page, "Edit");
    const form = page.locator("form");
    await form.waitFor();
    await expectCardShadow(form, "Editor form");
    assert.ok(
      (await form.evaluate((el) => Number(getComputedStyle(el).zIndex))) > 31,
      "editor form sits above the drawer",
    );
    const nameBox = await form.getByLabel("Name", { exact: true }).boundingBox();
    const inputHit = await page.evaluate(
      ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest("form")),
      centerOf(nameBox),
    );
    assert.ok(inputHit, "editor form is hittable above the drawer");
    await page.keyboard.press("Escape");
    await form.waitFor({ state: "detached" });
    assert.equal(
      await reasonDrawer.getAttribute("data-state"),
      "open",
      "first Escape closes the form, not the card",
    );
    await page.keyboard.press("Escape");
    await page.waitForSelector("#reason-drawer[data-state='closing']");
    await reasonDrawer.waitFor({ state: "detached" });

    // 3. Tab is not trapped; focus returns to the toggle when focus was inside.
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page.waitForTimeout(320);
    assert.equal(
      await page.evaluate(
        () => document.activeElement?.getAttribute("aria-label"),
      ),
      "Close Reasoner",
    );
    await page.evaluate(() => {
      const drawer = document.querySelector("#reason-drawer");
      const focusable = [
        ...drawer.querySelectorAll(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ];
      focusable[focusable.length - 1]?.focus();
    });
    await page.keyboard.press("Tab");
    const afterTab = await page.evaluate(() => ({
      inside: Boolean(document.activeElement?.closest("#reason-drawer")),
      state: document
        .querySelector("#reason-drawer")
        ?.getAttribute("data-state"),
    }));
    assert.equal(afterTab.inside, false, "Tab leaves the non-modal card");
    assert.equal(afterTab.state, "open");
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='closing']");
    await reasonDrawer.waitFor({ state: "detached" });

    // 4. Hotkey guard + conditional focus return.
    await page.locator("#rail-owl").click();
    await page.waitForSelector("#owl-drawer[data-state='open']");
    await page.waitForTimeout(320);
    await expectCardShadow(owlDrawer, "OWL card");
    await person.focus(); // focus only — no canvas click while the card is open
    assert.equal(await owlDrawer.getAttribute("data-state"), "open");
    await page
      .getByRole("button", { name: "Close OWL", exact: true })
      .focus();
    await page.keyboard.press("Delete");
    await page.waitForTimeout(120);
    assert.equal(
      await page
        .getByRole("dialog", {
          name: /Remove (class|connection|individual|fact|membership|class link)\?/,
        })
        .count(),
      0,
      "Delete while focus is inside the card is ignored",
    );
    assert.equal(await owlDrawer.getAttribute("data-state"), "open");
    await person.focus();
    await page.keyboard.press("Delete");
    const removeDialog = page.getByRole("dialog", {
      name: /Remove (class|connection|individual|fact|membership|class link)\?/,
    });
    await removeDialog.waitFor();
    await page.keyboard.press("Escape");
    await removeDialog.waitFor({ state: "detached" });
    assert.equal(await owlDrawer.getAttribute("data-state"), "open");
    // Escape from canvas focus closes the card without stealing focus.
    await person.focus();
    await page.keyboard.press("Escape");
    await owlDrawer.waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(
        () => document.activeElement?.getAttribute("aria-label"),
      ),
      "class Person",
      "closing a card from the canvas keeps focus on the node",
    );

    // 5. Top-chrome surface/states are covered by scenario O below.

    // 6. Floating card shadows across the remaining card types.
    for (const name of ["Properties", "Stated facts", "Find"]) {
      await tools(page)
        .getByRole("button", { name, exact: true })
        .click();
      const region = page.getByRole("dialog", { name });
      await region.waitFor();
      await expectCardShadow(region, `${name} panel`);
      await page.keyboard.press("Escape");
      await region.waitFor({ state: "detached" });
    }

    await page.getByRole("button", { name: "Help", exact: true }).click();
    const help = page.getByRole("region", { name: "Help" });
    await help.waitFor();
    await expectCardShadow(help, "Help panel");
    await page.keyboard.press("Escape");
    await help.waitFor({ state: "detached" });

    await layerButton(page, "classes").click();
    const hidden = page.getByRole("region", { name: "Hidden layers" });
    await hidden.waitFor();
    await expectCardShadow(hidden, "Hidden layers card");
    await hidden.getByRole("button", { name: "Show classes", exact: true }).click();
    await hidden.waitFor({ state: "detached" });

    const fileMenu = await openTitleMenu(page);
    await expectCardShadow(fileMenu, "File menu");
    await page.keyboard.press("Escape");
    await fileMenu.waitFor({ state: "detached" });

    const sampleMenu = await openTitleMenu(page);
    await sampleMenu
      .getByRole("button", { name: "Try Example", exact: true })
      .click();
    const replaceDialog = page.getByRole("dialog", { name: 'Open "Example"?' });
    await replaceDialog.waitFor();
    await expectCardShadow(replaceDialog, "Replace dialog");
    await replaceDialog
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await replaceDialog.waitFor({ state: "detached" });

    await nodeButton(page, "class", "Person").click();
    await page.keyboard.press("Delete");
    const remove = page.getByRole("dialog", { name: "Remove class?" });
    await remove.waitFor();
    await expectCardShadow(remove, "Remove dialog");
    await remove.getByRole("button", { name: "Cancel", exact: true }).click();
    await remove.waitFor({ state: "detached" });
  });
});

await scenario("O — soft-clay top chrome", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);
    const cluster = (name) => page.locator(`[data-top-cluster="${name}"]`);
    const toolsIn = (name) =>
      tools(page).getByRole("button", { name, exact: true });
    const topButton = (name) =>
      page.getByRole("button", { name, exact: true });
    const titleTrigger = page.locator("button[data-file-menu-trigger]");
    const reason = page.locator("#rail-reason");
    const owl = page.locator("#rail-owl");
    const read = (locator) =>
      locator.evaluate((el) => {
        const cs = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return {
          bg: cs.backgroundColor,
          image: cs.backgroundImage,
          shadow: cs.boxShadow,
          radius: parseFloat(cs.borderTopLeftRadius),
          borderWidth: cs.borderTopWidth,
          height: rect.height,
          transform: cs.transform,
          color: cs.color,
          transitionDuration: cs.transitionDuration,
        };
      });
    const rest = "rgb(245, 240, 231)";
    const hover = "rgb(253, 251, 246)";
    const latched = "rgb(255, 254, 251)";
    const selectedAccent = "rgb(255, 106, 61)"; // .iconButton.clay.active colour = var(--accent)
    const selectedInk = "rgb(37, 47, 28)";
    // Focus ring only; not a selected-state colour.
    const accentStrong = "rgb(194, 65, 12)";
    const moveAway = async () => {
      await page.mouse.move(4, 500);
      await page.waitForTimeout(320);
    };

    // 1. Three wells: borderless, gradient, inset shadow, pill radius, same heights.
    for (const [name, expectedHeight] of [
      ["tools", 44],
      ["layers", 38],
      ["semantic", 44],
    ]) {
      const s = await read(cluster(name));
      assert.equal(s.borderWidth, "0px", `${name} well has no border`);
      assert.ok(
        s.image.includes("linear-gradient"),
        `${name} well has gradient fill`,
      );
      assert.ok(s.shadow.includes("inset"), `${name} well has inset shadow`);
      assert.ok(
        !s.shadow.includes("0px 24px 48px"),
        `${name} well has no floating-card shadow`,
      );
      assert.ok(
        s.radius >= expectedHeight / 2,
        `${name} well is pill-shaped: ${s.radius}`,
      );
      assert.ok(
        Math.abs(s.height - expectedHeight) < 0.6,
        `${name} well height ${s.height} vs ${expectedHeight}`,
      );
    }

    // 2. Every top control has a visible resting button body before hover.
    const restControls = [
      ["title", titleTrigger],
      ["Add class", toolsIn("Add class")],
      ["Properties", toolsIn("Properties")],
      ["Stated facts", toolsIn("Stated facts")],
      ["Find", toolsIn("Find")],
      ["Individuals", layerButton(page, "individuals")],
      ["Reason", page.locator("#rail-reason")],
      ["OWL", page.locator("#rail-owl")],
      ["Fit graph", topButton("Fit graph")],
    ];
    for (const [name, locator] of restControls) {
      const s = await read(locator);
      assert.equal(s.bg, rest, `${name} rest face`);
      assert.ok(
        s.image.includes("linear-gradient"),
        `${name} rest face has a sheen`,
      );
      assert.ok(
        s.shadow.includes("inset"),
        `${name} rest face has a raised shadow`,
      );
      assert.ok(s.radius >= 15, `${name} rest face is a pill/circle`);
    }
    // Classes is on by default: white latch + orange dot. Individuals off: rest + taupe.
    const classesButton = layerButton(page, "classes");
    assert.equal(
      (await read(classesButton)).bg,
      latched,
      "Classes starts as a latched white key",
    );
    const dotColor = (locator) =>
      locator
        .locator('[class*="dot"]')
        .evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(await dotColor(classesButton), "rgb(255, 106, 61)");
    assert.equal(
      await dotColor(layerButton(page, "individuals")),
      "rgb(181, 167, 150)",
    );
    // Reason carries a permanent right-hand status dot (taupe while idle).
    const reasonDot = page.locator("#rail-reason [data-reasoner-dot]");
    assert.equal(await reasonDot.count(), 1, "Reason has one status dot");
    assert.equal(
      await reasonDot.getAttribute("data-reasoner-active"),
      "false",
      "idle Reason dot reports not running",
    );
    assert.equal(
      await reasonDot.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(181, 167, 150)",
      "idle Reason dot is taupe",
    );
    const reasonLabelBox = await page
      .locator("#rail-reason span")
      .filter({ hasText: "Reason" })
      .boundingBox();
    const reasonDotBox = await reasonDot.boundingBox();
    assert.ok(reasonLabelBox && reasonDotBox, "Reason label + dot boxes");
    assert.ok(
      reasonDotBox.x >= reasonLabelBox.x + reasonLabelBox.width,
      "Reason dot sits to the right of the label",
    );
    assert.equal(
      await page.locator("#rail-owl [data-reasoner-dot]").count(),
      0,
      "OWL has no status dot",
    );
    await shot(page, "O-top-clay-rest");

    // 3. Hover brightens the pebble without moving it; leaving restores rest.
    const properties = toolsIn("Properties");
    const propertiesRest = await read(properties);
    const boxBefore = await properties.boundingBox();
    await properties.hover();
    await page.waitForTimeout(240);
    const propertiesHover = await read(properties);
    assert.equal(propertiesHover.bg, hover, "Properties hover face");
    assert.notEqual(
      propertiesHover.shadow,
      propertiesRest.shadow,
      "hover shadow deepens",
    );
    const boxHover = await properties.boundingBox();
    assert.ok(boxBefore && boxHover);
    assert.ok(
      Math.abs(boxBefore.x - boxHover.x) < 0.5 &&
        Math.abs(boxBefore.y - boxHover.y) < 0.5 &&
        Math.abs(boxBefore.width - boxHover.width) < 0.5 &&
        Math.abs(boxBefore.height - boxHover.height) < 0.5,
      "hover does not move or resize the control",
    );
    await shot(page, "O-top-clay-hover");
    await moveAway();
    assert.equal((await read(properties)).bg, rest, "rest returns after hover");
    await reason.hover();
    await page.waitForTimeout(240);
    assert.equal((await read(reason)).bg, hover, "Reason hover face");
    await moveAway();
    assert.equal((await read(reason)).bg, rest, "Reason returns to rest");

    // 4. Press feedback on a momentary control (Fit graph).
    const fit = topButton("Fit graph");
    const fitBox = await fit.boundingBox();
    assert.ok(fitBox);
    await page.mouse.move(
      fitBox.x + fitBox.width / 2,
      fitBox.y + fitBox.height / 2,
    );
    await page.mouse.down();
    await page.waitForTimeout(120);
    const pressed = await read(fit);
    assert.ok(pressed.shadow.includes("inset"), "pressed shadow is inset");
    assert.notEqual(pressed.transform, "none", "pressed pebble translates");
    await page.mouse.up();
    await moveAway();
    assert.equal((await read(fit)).bg, rest, "Fit returns to rest");

    // 5. Tool latch: white latch + accent; hover keeps the selected face.
    await properties.click();
    await page.getByRole("dialog", { name: "Properties" }).waitFor();
    assert.equal(await properties.getAttribute("aria-pressed"), "true");
    await page.waitForTimeout(240);
    let toolState = await read(properties);
    assert.equal(toolState.bg, latched, "open tool face");
    assert.equal(toolState.color, selectedAccent, "open tool icon colour");
    assert.ok(
      toolState.image.includes("linear-gradient"),
      "selected tool keeps a sheen",
    );
    await properties.hover();
    await page.waitForTimeout(240);
    assert.equal(
      (await read(properties)).bg,
      latched,
      "selected tool keeps the white latch on hover",
    );
    assert.equal(
      (await read(properties)).color,
      selectedAccent,
      "selected tool keeps the accent icon on hover",
    );
    await shot(page, "O-top-clay-tool-latched");
    await properties.click();
    await page
      .getByRole("dialog", { name: "Properties" })
      .waitFor({ state: "detached" });
    assert.equal(await properties.getAttribute("aria-pressed"), "false");
    await moveAway();
    assert.equal((await read(properties)).bg, rest, "closed tool returns to rest");

    // Find shares the selected face.
    const find = toolsIn("Find");
    await find.click();
    await page.waitForTimeout(240);
    const findState = await read(find);
    assert.equal(findState.bg, latched, "open Find face");
    assert.equal(findState.color, selectedAccent, "open Find icon colour");
    assert.ok(
      findState.image.includes("linear-gradient"),
      "selected Find keeps a sheen",
    );
    await shot(page, "O-top-clay-find-latched");
    await find.click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('button[aria-label="Find"]')
          ?.getAttribute("aria-pressed") === "false",
    );
    await moveAway();
    assert.equal((await read(find)).bg, rest, "closed Find returns to rest");

    // 6. Layer latch: white key + orange dot; hover keeps the latch face.
    const individuals = layerButton(page, "individuals");
    await individuals.click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('button[data-layer="individuals"]')
          ?.getAttribute("aria-pressed") === "true",
    );
    await page.waitForTimeout(240);
    assert.equal((await read(individuals)).bg, latched, "layer on is white latch");
    assert.equal(await dotColor(individuals), "rgb(255, 106, 61)");
    await individuals.hover();
    await page.waitForTimeout(200);
    assert.equal(
      (await read(individuals)).bg,
      latched,
      "latched layer keeps its face on hover",
    );
    await moveAway();

    // 7. Semantic latch: white key + ink; hover keeps it.
    await reason.click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page.waitForTimeout(320);
    const reasonOpen = await read(reason);
    assert.equal(reasonOpen.bg, latched, "open Reason face is the white latch");
    assert.equal(reasonOpen.color, selectedInk, "open Reason text is ink");
    assert.ok(reasonOpen.shadow.includes("inset"), "open Reason raised shadow");
    await reason.hover();
    await page.waitForTimeout(220);
    assert.equal(
      (await read(reason)).bg,
      latched,
      "open Reason keeps the white latch on hover",
    );
    await shot(page, "O-top-clay-reason-latched");

    // Opening the card leaves the idle dot taupe (reasoner not started).
    assert.equal(
      await reasonDot.getAttribute("data-reasoner-active"),
      "false",
    );
    assert.equal(
      await reasonDot.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(181, 167, 150)",
    );

    // Open OWL while Reason is open: the white latch moves to OWL.
    await owl.click();
    await page.waitForSelector("#owl-drawer[data-state='open']");
    await page.waitForTimeout(320);
    const owlOpen = await read(owl);
    assert.equal(owlOpen.bg, latched, "open OWL face is the white latch");
    assert.equal(owlOpen.color, selectedInk, "open OWL text is ink");
    assert.equal(
      (await read(reason)).bg,
      rest,
      "Reason returns to rest when OWL opens",
    );
    await shot(page, "O-top-clay-owl-latched");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#owl-drawer", { state: "detached" });
    await moveAway();
    assert.equal((await read(owl)).bg, rest, "closed OWL returns to rest");

    // 8. Title latch while the file menu is open.
    await titleTrigger.click();
    await menu(page).waitFor();
    await page.waitForTimeout(220);
    assert.equal((await read(titleTrigger)).bg, latched, "open title latches white");
    await page.keyboard.press("Escape");
    await menu(page).waitFor({ state: "detached" });
    await moveAway();
    assert.equal((await read(titleTrigger)).bg, rest, "closed title returns to rest");

    // 9. Reload to a fresh boot so Tab starts at the first focusable top control
    // (the title trigger), then check the accent-strong ring on every control.
    await startup(page);
    const focusRing = [];
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const el = document.activeElement;
        if (!(el instanceof HTMLElement)) return null;
        if (!el.closest('[data-top-chrome="true"]')) return null;
        const cs = getComputedStyle(el);
        return {
          name: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "",
          style: cs.outlineStyle,
          width: cs.outlineWidth,
          color: cs.outlineColor,
        };
      });
      if (!info) break;
      focusRing.push(info);
    }
    assert.ok(focusRing.length >= 10, `tabbed ${focusRing.length} top controls`);
    for (const item of focusRing) {
      assert.equal(item.style, "solid", `${item.name} focus style`);
      assert.equal(item.width, "2px", `${item.name} focus width`);
      assert.equal(item.color, accentStrong, `${item.name} focus colour`);
    }

    // 10. Reduced motion removes transitions and press translation.
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal((await read(properties)).transitionDuration, "0s");
    assert.equal((await read(titleTrigger)).transitionDuration, "0s");
    const fitFast = topButton("Fit graph");
    const fastBox = await fitFast.boundingBox();
    assert.ok(fastBox);
    await page.mouse.move(
      fastBox.x + fastBox.width / 2,
      fastBox.y + fastBox.height / 2,
    );
    await page.mouse.down();
    await page.waitForTimeout(80);
    assert.equal(
      (await read(fitFast)).transform,
      "none",
      "no press translation under reduced motion",
    );
    await page.mouse.up();
    await page.emulateMedia({ reducedMotion: "no-preference" });

    // 11. Responsive state screenshots; M owns the strict layout audit.
    await moveAway();
    for (const width of [1440, 1200, 1024, 900, 780, 640, 390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(120);
      await noHorizontalScroll(page);
      await shot(page, `O-top-clay-${width}`);
    }
  });
});

await scenario("P — revision 4: solid type wires, right-hand cards, click-away", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);
    await loadSample(page, "Try Example", /Open "Example"\?/);
    await waitForClass(page, "Person");
    if (!(await isLayerOn(page, "individuals"))) {
      await toggleLayer(page, "individuals");
    }
    await click(page, "Fit graph");
    await page.waitForTimeout(200);

    const person = nodeButton(page, "class", "Person");
    const emptyBoardPoint = () =>
      page.evaluate(() => {
        const board = document.querySelector("main");
        if (!board) return null;
        const rect = board.getBoundingClientRect();
        for (let fy = 0.2; fy <= 0.8; fy += 0.1) {
          for (let fx = 0.12; fx <= 0.88; fx += 0.08) {
            const x = rect.left + rect.width * fx;
            const y = rect.top + rect.height * fy;
            if (document.elementFromPoint(x, y) === board) return { x, y };
          }
        }
        return null;
      });

    // 1. Solid membership wires; inferred arcs stay dotted and animated.
    const solid = await page.evaluate(() => {
      const traces = [
        ...document.querySelectorAll(
          "main svg g.wire.membership path[data-part='trace']",
        ),
      ];
      const assertion = document.querySelector(
        "main svg g.wire.assertion path[data-part='trace']",
      );
      const acs = assertion ? getComputedStyle(assertion) : null;
      return {
        count: traces.length,
        dashes: traces.map((trace) => getComputedStyle(trace).strokeDasharray),
        strokes: traces.map((trace) => getComputedStyle(trace).stroke),
        widths: traces.map((trace) =>
          parseFloat(getComputedStyle(trace).strokeWidth),
        ),
        assertionStroke: acs?.stroke ?? null,
        assertionWidth: acs ? parseFloat(acs.strokeWidth) : null,
        terminals: [
          ...document.querySelectorAll(
            "main svg g.wire.membership g[class*='terminals'] path",
          ),
        ].map((terminal) => ({
          commands: (terminal.getAttribute("d") ?? "").match(/[A-Z]/g),
          fillAttr: terminal.getAttribute("fill"),
          fill: getComputedStyle(terminal).fill,
        })),
      };
    });
    assert.equal(solid.count, 6, "six membership traces in Example");
    assert.ok(solid.dashes.every((dash) => dash === "none"));
    assert.ok(solid.strokes.every((stroke) => stroke === "rgb(194, 159, 149)"));
    assert.ok(solid.strokes.every((stroke) => stroke === solid.assertionStroke));
    assert.ok(solid.widths.every((width) => width === solid.assertionWidth));
    assert.equal(solid.terminals.length, 6);
    for (const terminal of solid.terminals) {
      assert.deepEqual(terminal.commands, ["M", "L", "L", "Z"]);
      assert.equal(terminal.fillAttr, "currentColor");
      assert.equal(terminal.fill, "rgb(194, 159, 149)");
    }
    await shot(page, "P-membership-solid");

    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await page
      .locator("#reason-drawer")
      .getByRole("button", { name: "Start reasoner", exact: true })
      .click();
    await page.waitForSelector("main svg g.wire.inferred");
    const inferred = await page.evaluate(() => ({
      arcs: [
        ...document.querySelectorAll("main svg g.wire.inferred path[data-part='trace']"),
      ].map((trace) => {
        const cs = getComputedStyle(trace);
        return { dash: cs.strokeDasharray, animation: cs.animationName };
      }),
      pills: [...document.querySelectorAll("button.edge.inferred")].map(
        (pill) => getComputedStyle(pill).borderTopStyle,
      ),
    }));
    assert.ok(inferred.arcs.length > 0, "inferred arcs appear after Start");
    for (const arc of inferred.arcs) {
      assert.equal(arc.dash.split(/[ ,]+/).filter(Boolean).length, 2, arc.dash);
      assert.notEqual(arc.animation, "none");
    }
    assert.ok(inferred.pills.length > 0);
    assert.ok(inferred.pills.every((style) => style === "dotted"));
    await page
      .locator("#reason-drawer")
      .getByRole("button", { name: "Stop reasoner", exact: true })
      .click();
    await page.waitForFunction(
      () => !document.querySelector("main svg g.wire.inferred"),
      undefined,
      { timeout: 10000 },
    );
    await page.keyboard.press("Escape");
    await page.locator("#reason-drawer").waitFor({ state: "detached" });

    // 2. Properties at the right.
    await tools(page)
      .getByRole("button", { name: "Properties", exact: true })
      .click();
    await page.waitForSelector("#properties-drawer[data-state='open']");
    await page.waitForFunction(() => {
      const el = document.querySelector("#properties-drawer");
      return el ? getComputedStyle(el).transform === "none" : false;
    });
    const propertiesBox = await page.locator("#properties-drawer").boundingBox();
    assert.ok(propertiesBox);
    assert.ok(Math.abs(propertiesBox.x - 960) <= 1, `x ${propertiesBox.x}`);
    assert.ok(Math.abs(propertiesBox.y - 64) <= 1, `y ${propertiesBox.y}`);
    assert.ok(Math.abs(propertiesBox.width - 480) <= 1, `w ${propertiesBox.width}`);
    assert.ok(Math.abs(propertiesBox.height - 836) <= 1, `h ${propertiesBox.height}`);
    const propertiesStyle = await page
      .locator("#properties-drawer")
      .evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          radius: cs.borderTopLeftRadius,
          transform: cs.transform,
          background: cs.backgroundColor,
          drawer: el.getAttribute("data-drawer"),
          ariaModal: el.getAttribute("aria-modal"),
        };
      });
    assert.equal(propertiesStyle.radius, "24px");
    assert.equal(propertiesStyle.transform, "none");
    assert.equal(propertiesStyle.background, "rgb(255, 255, 255)");
    assert.equal(propertiesStyle.drawer, "true");
    assert.equal(propertiesStyle.ariaModal, null);
    assert.equal(
      await page.getByRole("dialog", { name: "Properties" }).count(),
      1,
    );
    assert.equal(
      await page.getByRole("region", { name: "Properties" }).count(),
      0,
    );
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "Search properties",
    );
    await shot(page, "P-properties-drawer");

    // 3. Swap in place, then Find → a result closes.
    await page.evaluate(() => {
      window.__drawerNode = document.querySelector("#properties-drawer");
    });
    await tools(page)
      .getByRole("button", { name: "Stated facts", exact: true })
      .click();
    await page.waitForSelector("#facts-drawer[data-state='open']");
    assert.equal(
      await page.evaluate(
        () => window.__drawerNode === document.querySelector("#facts-drawer"),
      ),
      true,
      "same Drawer instance swaps in place",
    );
    assert.equal(await page.locator("#properties-drawer").count(), 0);
    assert.equal(
      await page.locator("#facts-drawer [data-facts-count]").textContent(),
      "14",
    );
    assert.equal(
      await page.getByRole("dialog", { name: "Stated facts" }).count(),
      1,
    );
    await shot(page, "P-facts-swap");

    await tools(page).getByRole("button", { name: "Find", exact: true }).click();
    await page.waitForSelector("#find-drawer[data-state='open']");
    assert.equal(await page.getByRole("dialog", { name: "Find" }).count(), 1);
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "Search by name",
    );
    await page.fill('input[aria-label="Search by name"]', "Person");
    await page.waitForTimeout(150);
    await page
      .locator("#find-drawer button")
      .filter({ hasText: "Person" })
      .first()
      .click();
    await page.waitForSelector("#find-drawer", { state: "detached" });
    assert.equal(
      await page
        .getByRole("button", { name: "class Person", exact: true })
        .evaluate((el) => el.classList.contains("selected")),
      true,
      "Find result selects the class and closes the drawer",
    );

    // 4. Click-away matrix.
    await tools(page)
      .getByRole("button", { name: "Properties", exact: true })
      .click();
    await page.waitForSelector("#properties-drawer[data-state='open']");
    await clickEmptyBoard(page);
    await page.waitForSelector("#properties-drawer[data-state='closing']");
    await page.locator("#properties-drawer").waitFor({ state: "detached" });
    assert.equal(
      await page.locator("button.plate.selected, button.edge.selected").count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "Edit", exact: true }).count(),
      0,
    );

    await tools(page)
      .getByRole("button", { name: "Properties", exact: true })
      .click();
    await page.waitForSelector("#properties-drawer[data-state='open']");
    await person.click();
    assert.equal(
      await person.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    await page.waitForSelector("#properties-drawer[data-state='closing']");
    await page.locator("#properties-drawer").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Edit", exact: true }).waitFor();

    const membershipLabel = edgeLabel(page, "membership Peter Person");
    await tools(page)
      .getByRole("button", { name: "Properties", exact: true })
      .click();
    await page.waitForSelector("#properties-drawer[data-state='open']");
    await membershipLabel.click();
    assert.equal(
      await membershipLabel.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    await page.waitForSelector("#properties-drawer[data-state='closing']");
    await page.locator("#properties-drawer").waitFor({ state: "detached" });

    // Pan and wheel keep the drawer open; Fit is chrome, not the canvas.
    await tools(page)
      .getByRole("button", { name: "Properties", exact: true })
      .click();
    await page.waitForSelector("#properties-drawer[data-state='open']");
    let point = await emptyBoardPoint();
    assert.ok(point, "empty board point available");
    const transformBefore = await page.evaluate(
      () => getComputedStyle(document.querySelector("main > div")).transform,
    );
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 60, point.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(140);
    const transformAfter = await page.evaluate(
      () => getComputedStyle(document.querySelector("main > div")).transform,
    );
    assert.notEqual(transformAfter, transformBefore, "pan changed the camera");
    assert.equal(
      await page.locator("#properties-drawer").getAttribute("data-state"),
      "open",
    );

    const scaleBefore = await worldScale(page);
    point = await emptyBoardPoint();
    assert.ok(point);
    await page.mouse.move(point.x, point.y);
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(120);
    assert.ok((await worldScale(page)) > scaleBefore, "wheel zoom changed the scale");
    assert.equal(
      await page.locator("#properties-drawer").getAttribute("data-state"),
      "open",
    );
    await click(page, "Fit graph");
    await page.waitForTimeout(160);
    assert.equal(
      await page.locator("#properties-drawer").getAttribute("data-state"),
      "open",
      "a top-chrome click does not dismiss the card",
    );
    await clickEmptyBoard(page);
    await page.waitForSelector("#properties-drawer[data-state='closing']");
    await page.locator("#properties-drawer").waitFor({ state: "detached" });

    // Node drag moves the node and also dismisses the card.
    await tools(page)
      .getByRole("button", { name: "Properties", exact: true })
      .click();
    await page.waitForSelector("#properties-drawer[data-state='open']");
    const beforeDrag = await person.boundingBox();
    const dragFrom = centerOf(beforeDrag);
    await page.mouse.move(dragFrom.x, dragFrom.y);
    await page.mouse.down();
    await page.mouse.move(dragFrom.x + 80, dragFrom.y + 40, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(140);
    const afterDrag = await person.boundingBox();
    assert.ok(afterDrag.x > beforeDrag.x + 30, "node drag moved the node");
    await page.waitForSelector("#properties-drawer[data-state='closing']");
    await page.locator("#properties-drawer").waitFor({ state: "detached" });
    assert.equal(
      await person.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    await shot(page, "P-clickaway");

    // 5. Help also closes and stays bottom-left; Escape returns focus to Help.
    await button(page, "Help").click();
    const help = page.getByRole("region", { name: "Help" });
    await help.waitFor();
    await clickEmptyBoard(page);
    await help.waitFor({ state: "detached" });
    await button(page, "Help").click();
    await help.waitFor();
    await page.keyboard.press("Escape");
    await help.waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "Help",
    );

    // 6. Add class drawer.
    await tools(page)
      .getByRole("button", { name: "Add class", exact: true })
      .click();
    await page.waitForSelector("#add-class-drawer[data-state='open']");
    await page.waitForFunction(() => {
      const el = document.querySelector("#add-class-drawer");
      return el ? getComputedStyle(el).transform === "none" : false;
    });
    const addBox = await page.locator("#add-class-drawer").boundingBox();
    assert.ok(addBox);
    assert.ok(Math.abs(addBox.x - 960) <= 1, `add class x ${addBox.x}`);
    assert.ok(Math.abs(addBox.y - 64) <= 1, `add class y ${addBox.y}`);
    assert.ok(Math.abs(addBox.width - 480) <= 1, `add class w ${addBox.width}`);
    assert.equal(
      await page.getByRole("dialog", { name: "Add class" }).count(),
      1,
    );
    const addActive = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      placeholder: document.activeElement?.getAttribute("placeholder"),
    }));
    assert.equal(addActive.tag, "INPUT");
    assert.equal(addActive.placeholder, "Person");

    await page.getByLabel("Name", { exact: true }).fill("Plant");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForSelector("#add-class-drawer[data-state='closing']");
    await waitForClass(page, "Plant");
    await page.locator("#add-class-drawer").waitFor({ state: "detached" });
    assert.equal(
      await page
        .getByRole("button", { name: "class Plant", exact: true })
        .evaluate((el) => el.classList.contains("selected")),
      true,
    );

    await tools(page)
      .getByRole("button", { name: "Add class", exact: true })
      .click();
    await page.waitForSelector("#add-class-drawer[data-state='open']");
    await page.getByLabel("Name", { exact: true }).fill("Fungus");
    await clickEmptyBoard(page);
    const discard = page.getByRole("dialog", { name: "Discard unsaved changes?" });
    await discard.waitFor();
    await discard.getByRole("button", { name: "Cancel", exact: true }).click();
    await discard.waitFor({ state: "detached" });
    assert.equal(
      await page.locator("#add-class-drawer").getAttribute("data-state"),
      "open",
    );
    assert.equal(
      await page.getByLabel("Name", { exact: true }).inputValue(),
      "Fungus",
    );
    await clickEmptyBoard(page);
    await discard.waitFor();
    await discard.getByRole("button", { name: "Discard", exact: true }).click();
    await discard.waitFor({ state: "detached" });
    await page.waitForSelector("#add-class-drawer[data-state='closing']");
    await page.locator("#add-class-drawer").waitFor({ state: "detached" });

    await tools(page)
      .getByRole("button", { name: "Add class", exact: true })
      .click();
    await page.waitForSelector("#add-class-drawer[data-state='open']");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#add-class-drawer[data-state='closing']");
    await page.locator("#add-class-drawer").waitFor({ state: "detached" });

    await tools(page)
      .getByRole("button", { name: "Add class", exact: true })
      .click();
    await page.waitForSelector("#add-class-drawer[data-state='open']");
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    assert.equal(await page.locator("#add-class-drawer").count(), 0);
    await page.keyboard.press("Escape");
    await page.locator("#reason-drawer").waitFor({ state: "detached" });

    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    await tools(page)
      .getByRole("button", { name: "Add class", exact: true })
      .click();
    await page.waitForSelector("#add-class-drawer[data-state='open']");
    assert.equal(await page.locator("#reason-drawer").count(), 0);
    await page.keyboard.press("Escape");
    await page.locator("#add-class-drawer").waitFor({ state: "detached" });

    // Add nearby class from the SelectionBar popover.
    const pet = page.getByRole("button", { name: "class Pet", exact: true });
    await pet.click();
    await page
      .getByRole("button", { name: "Add connection", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Add nearby class", exact: true })
      .click();
    await page.waitForSelector("#add-class-drawer[data-state='open']");
    await page.getByLabel("Name", { exact: true }).fill("Plant2");
    await shot(page, "P-addclass");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForSelector("#add-class-drawer[data-state='closing']");
    await waitForClass(page, "Plant2");
    await page.locator("#add-class-drawer").waitFor({ state: "detached" });
    assert.equal(
      await page
        .getByRole("button", { name: "class Plant2", exact: true })
        .evaluate((el) => el.classList.contains("selected")),
      true,
    );

    // 7. Focus / keyboard / coexistence.
    await tools(page)
      .getByRole("button", { name: "Properties", exact: true })
      .click();
    await page.waitForSelector("#properties-drawer[data-state='open']");
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "Search properties",
      undefined,
      { timeout: 5000 },
    );
    await page.keyboard.press("Escape");
    await page.locator("#properties-drawer").waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "Properties",
    );

    await tools(page)
      .getByRole("button", { name: "Properties", exact: true })
      .click();
    await page.waitForSelector("#properties-drawer[data-state='open']");
    await page.waitForTimeout(150);
    await nodeButton(page, "class", "Person").focus();
    await page.keyboard.press("Escape");
    await page.locator("#properties-drawer").waitFor({ state: "detached" });
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
      "class Person",
    );

    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    assert.equal(
      await page.getByRole("button", { name: "Edit", exact: true }).count(),
      1,
    );
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const editForm = page.locator("form.panel");
    await editForm.waitFor();
    assert.ok(
      (await editForm.evaluate((el) => Number(getComputedStyle(el).zIndex))) > 31,
      "anchored editor form sits above the drawer",
    );
    await page.keyboard.press("Escape");
    await editForm.waitFor({ state: "detached" });
    assert.equal(
      await page.locator("#reason-drawer").getAttribute("data-state"),
      "open",
    );
    await page.keyboard.press("Escape");
    await page.locator("#reason-drawer").waitFor({ state: "detached" });

    // 8. Reduced motion.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await tools(page)
      .getByRole("button", { name: "Properties", exact: true })
      .click();
    await page.waitForSelector("#properties-drawer[data-state='open']");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#properties-drawer", {
      state: "detached",
      timeout: 500,
    });
    await page.emulateMedia({ reducedMotion: "no-preference" });

    // 9. Mobile drawers.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await noHorizontalScroll(page);
    for (const [name, id] of [
      ["Properties", "#properties-drawer"],
      ["Find", "#find-drawer"],
    ]) {
      await tools(page)
        .getByRole("button", { name, exact: true })
        .click();
      await page.waitForSelector(`${id}[data-state='open']`);
      await page.waitForFunction(
        (selector) => {
          const el = document.querySelector(selector);
          return el ? getComputedStyle(el).transform === "none" : false;
        },
        id,
      );
      const box = await page.locator(id).boundingBox();
      assert.ok(box);
      assert.ok(Math.abs(box.y - 116) <= 1, `${name} mobile top: ${box.y}`);
      assert.ok(Math.abs(box.width - 390) <= 1, `${name} mobile width: ${box.width}`);
      assert.ok(box.x >= 0 && box.x + box.width <= 390, `${name} in viewport`);
      await noHorizontalScroll(page);
      await page.keyboard.press("Escape");
      await page.locator(id).waitFor({ state: "detached" });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });
});

await scenario("Q — revision 5: near-straight wires are smooth S-curves", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);
    await loadSample(page, "Try Example", /Open "Example"\?/);
    await waitForClass(page, "Person");
    if (!(await isLayerOn(page, "individuals"))) {
      await toggleLayer(page, "individuals");
    }
    await click(page, "Fit graph");
    await page.waitForFunction(
      () =>
        document.querySelectorAll(
          "main svg g.wire:not(.inferred) path[data-part='trace']",
        ).length === 18,
    );

    const EXPECTED_SMOOTH = {
      "membership Rex Dog":
        "M-284.85 383.15 C-284.85 335.76 -283.18 288.37 -283.18 240.98",
      "membership Fluffy Cat":
        "M-124.39 386.79 C-124.39 338.87 -121.93 290.95 -121.93 243.03",
      "membership Hundu Deluxe Car":
        "M-393.76 -490.66 C-351.32 -490.66 -308.88 -492.56 -266.44 -492.56",
      "membership Peter Person":
        "M-644.48 -204.55 C-518.43 -204.55 -392.37 -203.01 -266.32 -203.01",
    };
    const readNamedTrace = (label) =>
      page.evaluate((label) => {
        const pill = [...document.querySelectorAll("button.edge")].find(
          (b) => b.getAttribute("aria-label") === label,
        );
        const id = pill?.getAttribute("data-edge-id") ?? null;
        const d = id
          ? document
              .querySelector(
                `g.wire[data-edge-id="${id}"] path[data-part="trace"]`,
              )
              ?.getAttribute("d") ?? null
          : null;
        return { id, d };
      }, label);

    // 1. Census and the four exact cubic paths.
    const census = await page.evaluate(() => {
      const ds = [
        ...document.querySelectorAll(
          "main svg g.wire:not(.inferred) path[data-part='trace']",
        ),
      ].map((trace) => trace.getAttribute("d") ?? "");
      return {
        total: ds.length,
        cubic: ds.filter((d) => d.includes("C")).length,
        rounded: ds.filter((d) => !d.includes("C") && d.includes("Q")).length,
        straight: ds.filter((d) => !d.includes("C") && !d.includes("Q")).length,
        ds,
      };
    });
    assert.equal(census.total, 18, "18 stated traces");
    assert.equal(census.cubic, 9, "9 near-straight cubics");
    assert.equal(census.rounded, 8, "8 rounded orthogonal wires");
    assert.equal(census.straight, 1, "one straight wire");
    const named = {};
    for (const [label, d] of Object.entries(EXPECTED_SMOOTH)) {
      const trace = await readNamedTrace(label);
      assert.ok(trace.id, `${label}: label resolves an edge id`);
      assert.equal(trace.d, d, `${label}: exact cubic path`);
      named[label] = trace;
    }
    await shot(page, "rev5-example-fit");

    // 2. Geometry of the four named cubics: endpoints, direction, box, bow.
    const endpoints = {
      "membership Rex Dog": [
        { x: -284.85, y: 383.15 },
        { x: -283.18, y: 240.98 },
      ],
      "membership Fluffy Cat": [
        { x: -124.39, y: 386.79 },
        { x: -121.93, y: 243.03 },
      ],
      "membership Hundu Deluxe Car": [
        { x: -393.76, y: -490.66 },
        { x: -266.44, y: -492.56 },
      ],
      "membership Peter Person": [
        { x: -644.48, y: -204.55 },
        { x: -266.32, y: -203.01 },
      ],
    };
    const cubicAt = (c, t) => {
      const u = 1 - t;
      return {
        x:
          u * u * u * c.p0.x +
          3 * u * u * t * c.c1.x +
          3 * u * t * t * c.c2.x +
          t * t * t * c.p1.x,
        y:
          u * u * u * c.p0.y +
          3 * u * u * t * c.c1.y +
          3 * u * t * t * c.c2.y +
          t * t * t * c.p1.y,
      };
    };
    for (const [label, d] of Object.entries(EXPECTED_SMOOTH)) {
      const cubic = assertSmoothStatedCubic(d, label);
      const { p0, p1 } = cubic;
      const [start, end] = endpoints[label];
      assert.ok(Math.abs(p0.x - start.x) < 0.011, `${label}: start x`);
      assert.ok(Math.abs(p0.y - start.y) < 0.011, `${label}: start y`);
      assert.ok(Math.abs(p1.x - end.x) < 0.011, `${label}: end x`);
      assert.ok(Math.abs(p1.y - end.y) < 0.011, `${label}: end y`);
      const vertical = Math.abs(p1.y - p0.y) > Math.abs(p1.x - p0.x);
      if (vertical) {
        assert.ok(p1.y < p0.y, `${label}: travels up the page`);
      } else {
        assert.ok(p1.x > p0.x, `${label}: travels right`);
      }
      const vx = p1.x - p0.x;
      const vy = p1.y - p0.y;
      const chord = Math.hypot(vx, vy);
      assert.ok(chord > 1, `${label}: nontrivial chord`);
      const minX = Math.min(p0.x, p1.x) - 0.011;
      const maxX = Math.max(p0.x, p1.x) + 0.011;
      const minY = Math.min(p0.y, p1.y) - 0.011;
      const maxY = Math.max(p0.y, p1.y) + 0.011;
      let maxDistance = 0;
      for (let step = 0; step <= 16; step += 1) {
        const point = cubicAt(cubic, step / 16);
        assert.ok(point.x >= minX && point.x <= maxX, `${label}: inside x box`);
        assert.ok(point.y >= minY && point.y <= maxY, `${label}: inside y box`);
        const distance =
          Math.abs((point.x - p0.x) * vy - (point.y - p0.y) * vx) / chord;
        if (distance > maxDistance) maxDistance = distance;
      }
      assert.ok(maxDistance <= 0.3, `${label}: gentle bow ${maxDistance}`);
      if (label === "membership Rex Dog") {
        assert.ok(!d.includes("L-284.85 359.57"), "the old staircase is gone");
      }
    }
    await shot(page, "rev5-rex-dog-smooth");

    // 3. Other shapes untouched: 8 rounded wires still have 4 × 12 px corners.
    const qPaths = census.ds.filter(
      (d) => !d.includes("C") && d.includes("Q"),
    );
    assert.equal(qPaths.length, 8);
    for (const d of qPaths) {
      const parsed = assertRoundedOrthogonalPath(d);
      assert.equal(parsed.corners.length, 4, `rounded wire has four corners: ${d}`);
      for (const corner of parsed.corners) {
        const radius = Math.hypot(
          corner.via.x - corner.from.x,
          corner.via.y - corner.from.y,
        );
        assert.ok(
          Math.abs(radius - 12) <= 0.01,
          `rounded corner radius 12: ${radius} in ${d}`,
        );
      }
    }
    assert.deepEqual(
      census.ds.filter((d) => !d.includes("C") && !d.includes("Q")),
      ["M257.51 -40.88 L257.51 -175.45"],
      "Tap Water → Water is the one straight wire and is unchanged",
    );
    for (const d of census.ds) {
      if (!d.includes("Q")) continue;
      for (const corner of assertRoundedOrthogonalPath(d).corners) {
        const radius = Math.hypot(
          corner.via.x - corner.from.x,
          corner.via.y - corner.from.y,
        );
        assert.ok(radius >= 10, `no micro rounded corner remains: ${d}`);
      }
    }

    // 4. The label centre stays at the chord midpoint; the label is still a pill.
    const rexLabel = page.getByRole("button", {
      name: "membership Rex Dog",
      exact: true,
    });
    const labelGeom = await rexLabel.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        left: parseFloat(el.style.left),
        top: parseFloat(el.style.top),
        text: (el.textContent ?? "").trim(),
        radius: parseFloat(cs.borderTopLeftRadius),
        display: cs.display,
      };
    });
    const rexCubic = parseCubicPath(EXPECTED_SMOOTH["membership Rex Dog"]);
    assert.ok(
      Math.abs(labelGeom.left - (rexCubic.p0.x + rexCubic.p1.x) / 2) < 0.011,
      `Rex label left stays at the chord midpoint: ${labelGeom.left}`,
    );
    assert.ok(
      Math.abs(labelGeom.top - (rexCubic.p0.y + rexCubic.p1.y) / 2) < 0.011,
      `Rex label top stays at the chord midpoint: ${labelGeom.top}`,
    );
    assert.equal(labelGeom.text, "type", "Rex → Dog label text is type");
    assert.ok(labelGeom.radius >= 10, `Rex → Dog label stays a pill: ${labelGeom.radius}`);
    assert.notEqual(labelGeom.display, "none");

    // 5. Selection, terminal, hit path and label still agree.
    await rexLabel.click();
    await page.waitForSelector("button.edge.selected");
    await page.waitForTimeout(150);
    const rexId = named["membership Rex Dog"].id;
    const selectedInfo = await page.evaluate((id) => {
      const group = document.querySelector(`g.wire[data-edge-id="${id}"]`);
      const trace = group?.querySelector("path[data-part='trace']");
      const terminal = group?.querySelector("g[class*='terminals'] path");
      const hit = [...(group?.querySelectorAll("path") ?? [])].find((path) =>
        (path.getAttribute("class") ?? "").includes("hit"),
      );
      return {
        wireSelected: group?.classList.contains("selected") ?? false,
        stroke: trace ? getComputedStyle(trace).stroke : null,
        traceD: trace?.getAttribute("d") ?? null,
        hitD: hit?.getAttribute("d") ?? null,
        terminalCommands: (terminal?.getAttribute("d") ?? "").match(/[A-Z]/g),
        terminalFillAttr: terminal?.getAttribute("fill") ?? null,
        terminalFill: terminal ? getComputedStyle(terminal).fill : null,
      };
    }, rexId);
    assert.equal(selectedInfo.wireSelected, true, "Rex → Dog wire is selected");
    assert.equal(selectedInfo.stroke, "rgb(194, 65, 12)", "selected wire uses the accent");
    assert.equal(selectedInfo.traceD, selectedInfo.hitD, "hit corridor follows the cubic");
    assert.deepEqual(selectedInfo.terminalCommands, ["M", "L", "L", "Z"], "closed triangle terminal");
    assert.equal(selectedInfo.terminalFillAttr, "currentColor", "terminal fill is currentColor");
    assert.equal(selectedInfo.terminalFill, selectedInfo.stroke, "selected terminal follows the accent");
    await page.getByRole("button", { name: "Edit", exact: true }).waitFor();
    assert.equal(await rexLabel.isVisible(), true, "selected label stays visible");
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => document.querySelectorAll("button.edge.selected").length === 0,
    );

    // 6. Reasoner keeps all stated d byte-identical; inferred arcs stay dotted.
    const statedBefore = await readStatedPaths(page);
    await page.locator("#rail-reason").click();
    await page.waitForSelector("#reason-drawer[data-state='open']");
    const drawer = page.getByRole("dialog", { name: "Reasoner" });
    await drawer.getByRole("button", { name: "Start reasoner", exact: true }).click();
    await page.waitForFunction(
      () => document.querySelectorAll("main svg g.wire.inferred").length === 3,
    );
    assert.deepEqual(await readStatedPaths(page), statedBefore, "stated d byte-identical with reasoner on");
    const inferredTraces = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          "main svg g.wire.inferred path[data-part='trace']",
        ),
      ].map((trace) => {
        const cs = getComputedStyle(trace);
        return {
          d: trace.getAttribute("d") ?? "",
          dash: cs.strokeDasharray,
          animation: cs.animationName,
        };
      }),
    );
    assert.equal(inferredTraces.length, 3, "three inferred arcs");
    for (const arc of inferredTraces) {
      assert.deepEqual(arc.d.match(/[A-Z]/g), ["M", "C"], `inferred arc is one cubic: ${arc.d}`);
      assertGentleInferredArc(arc.d, "Q inferred arc");
      const parts = arc.dash.split(/[ ,]+/).filter(Boolean).map(parseFloat);
      assert.equal(parts.length, 2, arc.dash);
      assert.ok(parts[0] < parts[1] / 4, `dotted dash array: ${arc.dash}`);
      assert.notEqual(arc.animation, "none", "inferred dots still animate");
    }
    await drawer.getByRole("button", { name: "Stop reasoner", exact: true }).click();
    await drawer.getByRole("button", { name: "Start reasoner", exact: true }).waitFor();
    await page.waitForFunction(
      () => document.querySelectorAll("main svg g.wire.inferred").length === 0,
    );
    await page.keyboard.press("Escape");
    await page.locator("#reason-drawer").waitFor({ state: "detached" });

    // 7. Drag: a small horizontal nudge keeps the cubic; a larger shift restores corners.
    const rex = nodeButton(page, "individual", "Rex");
    await rex.click();
    const rexBefore = await rex.boundingBox();
    assert.ok(rexBefore);
    const rexBeforeD = (await readNamedTrace("membership Rex Dog")).d;
    const startCentre = centerOf(rexBefore);
    await page.mouse.move(startCentre.x, startCentre.y);
    await page.mouse.down();
    await page.mouse.move(startCentre.x + 6, startCentre.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const rexAfterSmall = await rex.boundingBox();
    assert.ok(rexAfterSmall.x > rexBefore.x + 4, "a 6 px drag moves Rex");
    const rexSmall = await readNamedTrace("membership Rex Dog");
    assert.notEqual(rexSmall.d, rexBeforeD, "the small nudge re-routes the wire");
    assert.equal(
      (rexSmall.d.match(/[A-Z]/g) ?? []).join(""),
      "MC",
      "the small nudge keeps one cubic",
    );
    assert.ok(!rexSmall.d.includes("Q"), "no Q after the small nudge");
    assertSmoothStatedCubic(rexSmall.d, "Rex → Dog after the small nudge");
    const smallCentre = centerOf(rexAfterSmall);
    await page.mouse.move(smallCentre.x, smallCentre.y);
    await page.mouse.down();
    await page.mouse.move(smallCentre.x + 20, smallCentre.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const rexAfterLarge = await rex.boundingBox();
    assert.ok(rexAfterLarge.x > rexBefore.x + 20, "cumulative drag exceeds the gate");
    const rexLarge = await readNamedTrace("membership Rex Dog");
    assert.ok(!rexLarge.d.includes("C"), "the large shift brings the rounded corners back");
    assert.ok(rexLarge.d.includes("Q"), "rounded Q corners after the large shift");
    assert.equal((rexLarge.d.match(/Q/g) ?? []).length, 4, "four rounded Q corners");
    assertRoundedOrthogonalPath(rexLarge.d);

    // Restore the clean Example before the zoom and mobile checks.
    await loadSample(page, "Try Example", /Open "Example"\?/);
    await waitForClass(page, "Person");
    if (!(await isLayerOn(page, "individuals"))) {
      await toggleLayer(page, "individuals");
    }
    await click(page, "Fit graph");
    await page.waitForFunction(
      () =>
        document.querySelectorAll(
          "main svg g.wire:not(.inferred) path[data-part='trace']",
        ).length === 18,
    );
    for (const [label, d] of Object.entries(EXPECTED_SMOOTH)) {
      assert.equal(
        (await readNamedTrace(label)).d,
        d,
        `${label}: cubic restored after reloading the Example`,
      );
    }

    // 8. Zoom changes scale only.
    const beforeScale = await worldScale(page);
    const zoomD = (await readNamedTrace("membership Rex Dog")).d;
    const board = await page.locator("main").boundingBox();
    assert.ok(board);
    await page.mouse.move(board.x + board.width / 2, board.y + board.height / 2);
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(150);
    const zoomedScale = await worldScale(page);
    assert.ok(
      zoomedScale > beforeScale,
      `wheel zoom changes scale: ${beforeScale} → ${zoomedScale}`,
    );
    assert.equal(
      (await readNamedTrace("membership Rex Dog")).d,
      zoomD,
      "zoom leaves the world-space d unchanged",
    );
    await shot(page, "rev5-zoom");
    await click(page, "Fit graph");
    await page.waitForTimeout(150);
    assert.equal(
      (await readNamedTrace("membership Rex Dog")).d,
      zoomD,
      "Fit graph restores the same d",
    );
    assert.ok(Math.abs((await worldScale(page)) - beforeScale) < 1e-3, "Fit restores the scale");

    // 9. Mobile: the four cubics still exist and nothing scrolls sideways.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await noHorizontalScroll(page);
    for (const [label, d] of Object.entries(EXPECTED_SMOOTH)) {
      const trace = await readNamedTrace(label);
      assert.equal(trace.d, d, `${label}: cubic survives the mobile viewport`);
      assertSmoothStatedCubic(trace.d, `${label} on mobile`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });
});

await scenario("R — revision 6: connection highlight survives an empty-canvas click", async () => {
  await withHandle({}, async ({ page }) => {
    await startup(page);
    await loadSample(page, "Try Example", /Open "Example"\?/);
    await waitForClass(page, "Person");
    if (!(await isLayerOn(page, "individuals"))) {
      await toggleLayer(page, "individuals");
    }
    await button(page, "Fit graph").click();
    await page.waitForFunction(
      () =>
        document.querySelectorAll("main svg g.wire").length === 18 &&
        document.querySelectorAll("button.plate").length === 12,
    );

    const person = nodeButton(page, "class", "Person");
    const dog = nodeButton(page, "class", "Dog");
    const highlight = page.getByRole("button", {
      name: "Highlight connections",
      exact: true,
    });
    const focusNodes = page.locator('button.plate[data-focus-node="true"]');

    // 1. Plain selection → Eye → the familiar one-hop highlight.
    await person.click();
    await settle(page);
    assert.equal(await page.locator("button.plate.selected").count(), 1);
    assert.equal(await dimmedCount(page), 0);
    assert.equal(await highlight.getAttribute("aria-pressed"), "false");
    assert.equal(await highlight.locator(".lucide-eye").count(), 1);

    await highlight.click();
    await settle(page);
    assert.equal(await highlight.getAttribute("aria-pressed"), "true");
    assert.equal(await highlight.locator(".lucide-eye-off").count(), 1);
    assert.equal(await dimmedCount(page), 33);
    assert.equal(
      await page.locator("main svg g.wire[data-connected='true']").count(),
      5,
    );
    assert.equal(
      await page.locator("button.edge[data-connected='true']").count(),
      5,
    );
    assert.equal(
      await page
        .locator("main svg g.wire[data-connected='true'] [data-part='ports']")
        .count(),
      5,
    );
    assert.equal(await focusNodes.count(), 1);
    assert.equal(await focusNodes.getAttribute("aria-label"), "class Person");
    assert.equal(
      await focusNodes.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(230, 225, 216)",
    );

    // 2. Empty-canvas click: selection cleared, bar gone — highlight stays.
    await clickEmptyBoard(page);
    await settle(page);
    assert.equal(
      await page.locator("button.plate.selected, button.edge.selected").count(),
      0,
    );
    assert.equal(
      await page
        .getByRole("button", { name: "Highlight connections", exact: true })
        .count(),
      0,
    );
    assert.equal(await dimmedCount(page), 33);
    assert.equal(
      await page.locator("main svg g.wire[data-connected='true']").count(),
      5,
    );
    assert.equal(
      await page.locator("button.edge[data-connected='true']").count(),
      5,
    );
    assert.equal(await focusNodes.count(), 1);
    assert.equal(await focusNodes.getAttribute("aria-label"), "class Person");
    assert.equal(await focusNodes.getAttribute("data-dimmed"), null);
    assert.equal(
      await focusNodes.evaluate((el) => getComputedStyle(el).backgroundColor),
      "rgb(230, 225, 216)",
    );
    assert.equal(await dog.getAttribute("data-dimmed"), "true");
    await shot(page, "rev6-after-empty-canvas");

    // 3. Click the anchor again: the bar is back with EyeOff still pressed.
    await person.click();
    await settle(page);
    assert.equal(
      await person.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    assert.equal(await highlight.getAttribute("aria-pressed"), "true");
    assert.equal(await highlight.locator(".lucide-eye-off").count(), 1);
    assert.equal(await dimmedCount(page), 33);

    await highlight.click();
    await settle(page);
    assert.equal(await highlight.getAttribute("aria-pressed"), "false");
    assert.equal(await highlight.locator(".lucide-eye").count(), 1);
    assert.equal(await dimmedCount(page), 0);
    assert.equal(
      await page.locator("main svg g.wire[data-connected='true']").count(),
      0,
    );
    assert.equal(await focusNodes.count(), 0);
    assert.equal(
      await person.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    await shot(page, "rev6-eye-off");

    // 4. After a canvas click the still-on highlight follows the next node.
    await highlight.click();
    await settle(page);
    assert.equal(await dimmedCount(page), 33);
    await clickEmptyBoard(page);
    await settle(page);
    assert.equal(await dimmedCount(page), 33);
    await dog.click();
    await settle(page);
    assert.equal(
      await dog.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    assert.equal(await highlight.getAttribute("aria-pressed"), "true");
    assert.equal(await focusNodes.getAttribute("aria-label"), "class Dog");
    assert.equal(await dimmedCount(page), 41);
    assert.equal(
      await page.locator("main svg g.wire[data-connected='true']").count(),
      2,
    );
    assert.equal(await person.getAttribute("data-dimmed"), "true");

    await clickEmptyBoard(page);
    await settle(page);
    assert.equal(await dimmedCount(page), 41);
    assert.equal(
      await page.locator("button.plate.selected, button.edge.selected").count(),
      0,
    );
    await dog.click();
    await settle(page);
    assert.equal(await highlight.getAttribute("aria-pressed"), "true");
    await highlight.click();
    await settle(page);
    assert.equal(await dimmedCount(page), 0);
    assert.equal(await focusNodes.count(), 0);
    await clickEmptyBoard(page);

    // 5. Escape ends the highlight: with a selection (both) and from the anchored-only state.
    await person.click();
    await settle(page);
    await highlight.click();
    await settle(page);
    await clickEmptyBoard(page);
    await settle(page);
    assert.equal(await dimmedCount(page), 33);
    await page.keyboard.press("Escape");
    await settle(page);
    assert.equal(await dimmedCount(page), 0);
    assert.equal(
      await page.locator("button.plate.selected, button.edge.selected").count(),
      0,
    );
    assert.equal(
      await page
        .getByRole("button", { name: "Highlight connections", exact: true })
        .count(),
      0,
    );

    await person.click();
    await settle(page);
    await highlight.click();
    await settle(page);
    assert.equal(await dimmedCount(page), 33);
    await page.keyboard.press("Escape");
    await settle(page);
    assert.equal(await dimmedCount(page), 0);
    assert.equal(
      await page.locator("button.plate.selected, button.edge.selected").count(),
      0,
    );

    // 6. Selecting an edge still ends highlighting; the next node starts plain.
    await person.click();
    await settle(page);
    await highlight.click();
    await settle(page);
    assert.equal(await dimmedCount(page), 33);
    await edgeLabel(page, "property Person owns Pet").click();
    await settle(page);
    assert.equal(await dimmedCount(page), 0);
    assert.equal(
      await page
        .locator('button.edge.selected[aria-label="property Person owns Pet"]')
        .count(),
      1,
    );
    assert.equal(
      await page
        .getByRole("button", { name: "Highlight connections", exact: true })
        .count(),
      0,
    );
    await person.click();
    await settle(page);
    assert.equal(await highlight.getAttribute("aria-pressed"), "false");
    assert.equal(await dimmedCount(page), 0);
  });
});

await scenario("S — revision 7: the Example opens with both layers on", async () => {
  await withHandle({}, async ({ page }) => {
    const readMatrix = () =>
      page.evaluate(() => {
        const world = document.querySelector("main > div");
        if (!world) return null;
        const match = /matrix\(([^)]+)\)/.exec(getComputedStyle(world).transform);
        return match ? match[1].split(",").map(Number) : null;
      });
    const assertBothLayersFit = async (label) => {
      assert.equal(await isLayerOn(page, "classes"), true, `${label}: classes on`);
      assert.equal(await isLayerOn(page, "individuals"), true, `${label}: individuals on`);
      assert.equal(await page.locator("button.plate.class").count(), 6, `${label}: class plates`);
      assert.equal(await page.locator("button.plate.individual").count(), 6, `${label}: individual plates`);
      assert.equal(await page.locator("button.edge").count(), 18, `${label}: edge buttons`);
      const m = await readMatrix();
      assert.ok(m, `${label}: world matrix readable`);
      assert.ok(Math.abs(m[0] - 0.618655) < 0.001, `${label}: scale ${m[0]}`);
      assert.ok(Math.abs(m[4] - 132.693) < 0.01, `${label}: translate x ${m[4]}`);
      assert.ok(Math.abs(m[5] - 60.3883) < 0.01, `${label}: translate y ${m[5]}`);
      const band = await topBand(page);
      const outside = await page.evaluate((bandTop) => {
        const board = document.querySelector("main").getBoundingClientRect();
        return [...document.querySelectorAll("button.plate")]
          .filter((plate) => {
            const box = plate.getBoundingClientRect();
            return (
              box.left < board.left - 1 ||
              box.right > board.right + 1 ||
              box.top < board.top - 1 ||
              box.bottom > board.bottom + 1 ||
              box.top < bandTop - 1
            );
          })
          .map((plate) => plate.getAttribute("aria-label"));
      }, band);
      assert.deepEqual(outside, [], `${label}: all 12 plates inside the board, below the chrome`);
      await shot(page, `rev7-${label}`);
    };

    await startup(page);
    await welcome(page).getByRole("button", { name: "Try Example", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: 'Open "Example"?' });
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Replace", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    await waitForClass(page, "Person");
    await page.waitForFunction(
      () =>
        document.querySelectorAll("button.plate").length === 12 &&
        document.querySelectorAll("main svg g.wire").length === 18,
    );
    await assertBothLayersFit("try-example-both");

    // App start: reload with the stored Example.
    await page.reload();
    await waitSaved(page);
    await page.waitForFunction(() => document.querySelectorAll("button.plate").length === 12);
    await assertBothLayersFit("reload-both");

    // Toggles are ordinary after the load; a reload re-applies the initial set.
    await toggleLayer(page, "individuals");
    assert.equal(await page.locator("button.plate").count(), 6);
    assert.equal(await page.locator("main svg g.wire").count(), 7);
    await page.waitForTimeout(250);
    assert.equal(await isLayerOn(page, "individuals"), false);
    await toggleLayer(page, "individuals");
    await page.waitForFunction(
      () =>
        document.querySelectorAll("button.plate").length === 12 &&
        document.querySelectorAll("main svg g.wire").length === 18,
    );
    await toggleLayer(page, "individuals");
    await page.reload();
    await waitSaved(page);
    await page.waitForFunction(() => document.querySelectorAll("button.plate").length === 12);
    await assertBothLayersFit("reload-after-toggle");

    // The identity survives an edit to the Example: still the Example's doc id.
    await addClass(page, "Extra");
    await waitForClass(page, "Extra");
    await waitSaved(page);
    await page.reload();
    await waitSaved(page);
    await waitForClass(page, "Extra");
    await page.waitForFunction(() => document.querySelectorAll("button.plate").length === 13);
    assert.equal(await isLayerOn(page, "classes"), true);
    assert.equal(await isLayerOn(page, "individuals"), true);

    // Non-Example documents keep the Classes-only default.
    await chooseMenu(page, "New graph");
    await replaceCandidate(page, "Start a new graph?");
    assert.equal(await isLayerOn(page, "classes"), true);
    assert.equal(await isLayerOn(page, "individuals"), false);
    await welcome(page).waitFor();

    await loadFixture(page, "v5-drinks.json", /Open "Drinks"\?/);
    await waitForClass(page, "Person");
    assert.equal(await isLayerOn(page, "classes"), true);
    assert.equal(await isLayerOn(page, "individuals"), false);
    assert.equal(await page.locator("button.plate").count(), 3);

    // The File-menu Try Example path loads the same both-layers view again.
    await loadSample(page, "Try Example", /Open "Example"\?/);
    await waitForClass(page, "Person");
    await page.waitForFunction(
      () =>
        document.querySelectorAll("button.plate").length === 12 &&
        document.querySelectorAll("main svg g.wire").length === 18,
    );
    assert.equal(await isLayerOn(page, "classes"), true);
    assert.equal(await isLayerOn(page, "individuals"), true);
  });
});

await browser.close();

console.log("\n=== SUMMARY ===");
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`FAILED: ${failure.name}`);
  }
  process.exit(1);
}
console.log("All browser scenarios passed.");
