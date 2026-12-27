// Picture books in the real app, with made-up words and a picture drawn here: pages, layouts, the printed page numbers, saving,
// and the print PDF. A short book has no chapter list to fill.
"use strict";
const { _electron: electron } = require("playwright-core");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const until = require("./until.cjs");

const root = path.join(__dirname, "..", "..");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "rtst-pb-"));
const home = path.join(work, "home");
fs.mkdirSync(home, { recursive: true });
const art = path.join(work, "kite.png");
const out = path.join(work, "kite.pdf");

const chunk = (type, data) => {
  const sized = Buffer.alloc(4);
  sized.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(zlib.crc32 ? zlib.crc32(body) >>> 0 : crc(body));
  return Buffer.concat([sized, body, sum]);
};
function crc(data) {
  let c = 0xffffffff;
  for (const byte of data) {
    c ^= byte;
    for (let i = 0; i < 8; i += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
const header = Buffer.from([0, 0, 2, 88, 0, 0, 2, 88, 8, 2, 0, 0, 0]);
const rows = Buffer.alloc(600 * (1 + 600 * 3), 90);
for (let y = 0; y < 600; y += 1) rows[y * 1801] = 0;
fs.writeFileSync(art, Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", zlib.deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]));

let doing = "starting";
setTimeout(() => {
  console.error(`Picture books: no end after five minutes, while ${doing}`);
  process.exit(1);
}, 300000).unref();

async function close(app) {
  const stuck = setTimeout(() => app.process().kill("SIGKILL"), 20000);
  await app.close().catch(() => {});
  clearTimeout(stuck);
}

(async () => {
  const env = {
    ...process.env,
    ...(process.platform === "linux" ? { HOME: home } : {}),
    RTST_USER_DATA: path.join(work, "profile"),
    NMR_LINK_DIR: path.join(work, "shared"),
  };
  const app = await electron.launch({ executablePath: require("electron"), args: [root, ...(process.platform === "linux" ? ["--no-sandbox"] : [])], env });
  try {
    const window = await app.firstWindow();
    const errors = [];
    window.on("pageerror", (error) => errors.push(error.message));
    await window.waitForSelector("body[data-state=\"ready\"]");
    await window.setViewportSize({ width: 1300, height: 850 });
    await app.evaluate(({ dialog }, files) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [files.art] });
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: files.out });
    }, { art, out });
    const text = ".pb-frame .ProseMirror";
    const rowsNow = () => window.locator("#chapter-list .row-page").allTextContents();
    const saved = () => until(window, () => document.querySelector(".save-state").dataset.state === "saved");

    doing = "starting a picture book";
    await window.fill("#new-title", "The Red Kite");
    await window.selectOption("#new-kind", "picture");
    await window.click("#start-project");
    await window.waitForSelector(text);
    await window.focus(text);
    await window.keyboard.type("A red kite went up.");
    await saved();
    assert.deepEqual(await rowsNow(), ["p. 3"]);
    assert.equal((await window.textContent("#add-chapter")).trim(), "Page");

    doing = "adding the picture and choosing layouts";
    await window.click("#page-picture");
    await window.waitForSelector(".pb-art img[src]");
    for (const layout of ["words-below", "words-above", "words-around", "words-on-picture", "words-only", "picture-only"]) {
      await window.selectOption("#page-layout", layout);
      assert.equal(await window.getAttribute(".pb-frame", "data-layout"), layout);
      assert.equal(await window.locator(text).count(), 1, `${layout}: the words are still on the page`);
    }
    assert.match(await window.textContent(".pb-warning"), /prints no words/);
    await window.selectOption("#page-layout", "words-on-picture");
    await window.selectOption("#page-panel", "dark");
    await window.fill("#page-note", "A windy day.");

    doing = "a picture across two pages";
    await window.click("#add-chapter");
    await until(window, () => document.querySelectorAll("#chapter-list .row").length === 2);
    await window.waitForSelector(text);
    await window.selectOption("#page-layout", "spread");
    await until(window, () => [...document.querySelectorAll(".row-page")].map((one) => one.textContent).join() === "p. 3,p. 4–5");

    doing = "going back to the first page";
    await window.locator("#chapter-list .row-main").first().click();
    await until(window, () => document.querySelector("#page-layout")?.value === "words-on-picture");
    assert.equal(await window.inputValue("#page-note"), "A windy day.");
    assert.equal(await window.inputValue("#page-panel"), "dark");
    assert.match(await window.textContent(text), /red kite/);

    doing = "printing";
    const id = await window.evaluate(async () => (await window.storyTracker.outline()).children[0].id);
    const checks = await window.evaluate((book) => window.storyTracker.checkExport({ scope: "book", id: book, format: "pdf" }), id);
    assert.ok(checks.some((line) => /dots to the inch/.test(line)), checks.join(" | "));
    await window.evaluate((book) => window.storyTracker.runExport({ scope: "book", id: book, format: "pdf", layout: {} }), id);
    const pdf = fs.readFileSync(out);
    const { PDFDocument } = require("pdf-lib");
    const document = await PDFDocument.load(pdf);
    assert.equal(document.getPageCount(), 6, "title, copyright, one page, a picture across two, and one to make it even");
    assert.deepEqual([document.getPage(0).getWidth(), document.getPage(0).getHeight()].map(Math.round), [621, 630]);
    await assert.rejects(window.evaluate((book) => window.storyTracker.runExport({ scope: "book", id: book, format: "epub", layout: {} }), id), /only|PDF/);

    doing = "asking to send it to RT Press";
    await window.locator("#chapter-list .row-main").nth(1).click();
    await until(window, () => document.querySelector("#page-layout")?.value === "spread");
    await window.click("#page-picture");
    await window.waitForSelector(".pb-art img[src]");
    await saved();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send("menu:command", "send-to-press"));
    await window.waitForSelector("#send-press[open] #send-press-yes");
    assert.match(await window.textContent("#send-press-summary"), /The Red Kite.+2 pages/);
    assert.match(await window.textContent("#send-press-needs"), /2\.20\.0/);
    assert.equal(await window.locator("#send-press-choose-first").count(), 0, "a picture book is asked no questions about chapters");
    await window.click("#send-press-no");
    assert.deepEqual(errors, []);
    console.log("Picture books: all passed");
  } finally {
    await close(app);
  }
})().catch((error) => {
  console.error(`Picture books failed while ${doing}:`, error);
  process.exit(1);
});
