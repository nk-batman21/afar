import assert from "node:assert/strict";
import { devices } from "playwright";
import { encode } from "uqr";
import { createTicket, exportPublicKey, generateKeyPair, ticketToUrl } from "../../../packages/protocol/dist/index.js";

const DESK = "https://desk.tailnet.example";

/** Another computer's pairing link, as its QR carries it. */
async function deskLink() {
  const machine = await generateKeyPair();
  const mk = await exportPublicKey(machine.publicKey);
  const ticket = await createTicket({ relay: DESK, room: "a".repeat(32), machinePublicKey: mk });
  return { ticket, href: `${ticketToUrl(DESK, ticket)}&${new URLSearchParams({ mk, cn: "DESK" })}` };
}

/** A camera pointed at a dark screen whose QR fills `share` of the scanner's frame, a little out of focus. */
function installCamera({ size, data, share }) {
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1920;
    const context = canvas.getContext("2d");
    const seen = Math.min(innerWidth * 0.68, 280) / Math.max(innerWidth / canvas.width, innerHeight / canvas.height);
    const side = seen * share;
    const step = side / (size + 8);
    // The scene is drawn once; each frame only shows it again, so a machine without a GPU keeps up.
    const scene = document.createElement("canvas");
    scene.width = canvas.width;
    scene.height = canvas.height;
    {
      const context = scene.getContext("2d");
      context.fillStyle = "#1e1e22";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.save();
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate(0.04);
      context.fillStyle = "#d8d8d8";
      context.fillRect(-side / 2, -side / 2, side, side);
      context.fillStyle = "#1a1a1a";
      data.forEach((row, y) => row.forEach((isDark, x) => {
        if (isDark) context.fillRect(-side / 2 + (x + 4) * step, -side / 2 + (y + 4) * step, step + 0.3, step + 0.3);
      }));
      context.restore();
    }
    const draw = () => {
      // Softened by a half-pixel shift, as a lens a little out of focus.
      context.globalAlpha = 1;
      context.drawImage(scene, 0, 0);
      context.globalAlpha = 0.5;
      context.drawImage(scene, 1.5, 1);
    };
    draw();
    setInterval(draw, 200);
    return canvas.captureStream(10);
  } } });
}

async function scan(browser, origin, { letsIn, share, colorScheme = "light" }, check) {
  const context = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined, locale: "en-US", colorScheme });
  try {
    const { ticket, href } = await deskLink();
    const hellos = [];
    await context.route(`${DESK}/**`, async route => {
      const request = route.request();
      // A relay from before 0.1.1 answers an app at another address with no CORS header: to the page, a failed request.
      if (!letsIn) return route.abort();
      const headers = { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (request.url().endsWith("/hello")) hellos.push(request.url());
      return route.fulfill({ status: 200, headers, json: { sealed: null } });
    });
    const { size, data } = encode(href, { ecc: "L", border: 0 });
    const page = await context.newPage();
    // WebKit's own reader is absent and Chromium's differs by system: the app's reader is what is under test.
    await page.addInitScript(() => { delete globalThis.BarcodeDetector; });
    await page.addInitScript(installCamera, { size, data, share });
    await page.goto(origin);
    await page.getByRole("button", { name: "Scan code" }).click();
    await check(page, { ticket, href, hellos });
  } finally {
    await context.close();
  }
}

/** The code screen shows on this app, at its own address, for a computer whose QR opens another. */
async function pairsHere(page, origin, { ticket, hellos }) {
  await page.locator(".pair-code[role=img]").waitFor({ timeout: 20_000 });
  assert.match(await page.locator(".pair-code[role=img]").getAttribute("aria-label"), /^\d( \d){5}$/);
  assert.equal(await page.locator(".pair-computer").innerText(), "DESK");
  assert.equal(new URL(page.url()).origin, origin, "Pairing stays in the app that scanned");
  assert.ok(!page.url().includes("secret"), "The ticket leaves the address");
  assert.deepEqual(hellos, [`${DESK}/v1/tickets/${ticket.ticketId}/hello`]);
}

/** A page whose pair screen cannot load at first loads again and still shows the code. */
async function survivesReload(browser, origin) {
  const context = await browser.newContext({ locale: "en-US" });
  try {
    const { ticket, href } = await deskLink();
    await context.route(`${DESK}/**`, route => route.fulfill({
      status: route.request().method() === "OPTIONS" ? 204 : 200, json: { sealed: null },
      headers: { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type" },
    }));
    let isLost = true;
    await context.route("**/assets/Pair-*.js", route => {
      if (!isLost) return route.continue();
      isLost = false;
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(origin + "/" + new URL(href).hash);
    await page.locator(".pair-code[role=img]").waitFor({ timeout: 20_000 });
    assert.equal(isLost, false, `The pair screen for ${ticket.ticketId} was lost once`);
  } finally {
    await context.close();
  }
}

export async function run({ browser, origin }) {
  for (const share of [0.55, 0.95]) {
    await scan(browser, origin, { letsIn: true, share }, (page, seen) => pairsHere(page, origin, seen));
  }
  for (const colorScheme of ["light", "dark"]) {
    await scan(browser, origin, { letsIn: false, share: 0.8, colorScheme }, async (page, { href, hellos }) => {
      const open = page.getByRole("link", { name: "Pair at its own address" });
      await open.waitFor({ timeout: 20_000 });
      assert.equal(await open.getAttribute("href"), href);
      if (process.env.AFAR_E2E_SHOTS) await page.screenshot({ path: `${process.env.AFAR_E2E_SHOTS}/elsewhere-${colorScheme}.png` });
      assert.deepEqual(hellos, []);
      await page.getByRole("button", { name: "Back" }).click();
      await page.getByRole("dialog").waitFor({ state: "detached" });
    });
  }
  await survivesReload(browser, origin);
}
