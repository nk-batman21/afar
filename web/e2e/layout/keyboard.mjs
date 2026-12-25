import assert from "node:assert/strict";

const PAGE = 844;
const KEYBOARD = 336;

/** iOS lays its keyboard over the page and shrinks the visual viewport alone, which no engine here does by itself. */
const overlaid = ({ page, keyboard }) => {
  const view = new EventTarget();
  Object.assign(view, { height: page, offsetTop: 0, scale: 1 });
  Object.defineProperty(window, "visualViewport", { value: view });
  window.__keyboard = isUp => {
    view.height = isUp ? page - keyboard : page;
    view.dispatchEvent(new Event("resize"));
  };
};

const rect = locator => locator.evaluate(el => {
  const { top, bottom, height } = el.getBoundingClientRect();
  return { top, bottom, height };
});

export async function run({ browser, origin }) {
  const context = await browser.newContext({ viewport: { width: 390, height: PAGE }, hasTouch: true, colorScheme: "dark", locale: "en-US", serviceWorkers: "block" });
  try {
    await context.addInitScript(overlaid, { page: PAGE, keyboard: KEYBOARD });
    const page = await context.newPage();
    await page.goto(origin + "/?demo");
    await page.locator(".hfilter-chip").tap();
    const sheet = page.locator(".sheet");
    const search = sheet.getByRole("searchbox");
    await search.waitFor();
    await sheet.evaluate(el => Promise.all(el.getAnimations().map(running => running.finished)));
    await search.tap();
    await page.evaluate(() => window.__keyboard(true));
    const line = PAGE - KEYBOARD;
    const typed = await rect(sheet);
    assert.ok(Math.abs(typed.bottom - line) < 1, `the sheet stands on the keyboard: ${JSON.stringify(typed)}`);

    // One match, then none: the sheet and its field stay where they are, the row and the words in sight.
    const field = await rect(search);
    await search.fill("tools");
    const row = await rect(sheet.locator(".pf-row").first());
    assert.ok(row.bottom < line, JSON.stringify(row));
    assert.deepEqual([await rect(sheet), await rect(search)], [typed, field]);
    await search.fill("no such project");
    const empty = await rect(sheet.locator(".slash-empty"));
    assert.ok(empty.bottom < line, JSON.stringify(empty));
    assert.deepEqual([await rect(sheet), await rect(search)], [typed, field]);

    // The keyboard gone, the sheet is back at the screen's foot.
    await page.evaluate(() => window.__keyboard(false));
    assert.ok(Math.abs((await rect(sheet)).bottom - PAGE) < 1);
  } finally {
    await context.close();
  }
}
