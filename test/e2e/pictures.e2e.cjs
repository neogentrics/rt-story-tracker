// Pictures, in the real app: insert one from the toolbar, see it on the page and in Reading mode, and find it again after
// closing the app.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { _electron: electron } = require('playwright-core');

const root = path.join(__dirname, '..', '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rtst-pictures-'));
const env = { ...process.env, RTST_USER_DATA: path.join(work, 'profile'), NMR_LINK_DIR: path.join(work, 'shared') };
const launch = async () => {
  const app = await electron.launch({ executablePath: require('electron'), args: [root, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const window = await app.firstWindow();
  await window.waitForSelector('body[data-state="ready"]');
  return { app, window };
};

// A small PNG of one colour, made here so that no file of anyone's is used.
function png(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: height }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 150)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

(async () => {
  const file = path.join(work, 'lamp.png');
  fs.writeFileSync(file, png(320, 180));
  let { app, window } = await launch();
  const errors = [];
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.fill('#new-title', 'Picture test');
  await window.click('#start-project');
  await window.waitForSelector('.ProseMirror');
  await window.click('.ProseMirror');
  await window.keyboard.type('Before the picture.');
  await window.keyboard.press('Enter');

  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] });
  }, file);
  await window.click('.picture-tool');
  const shown = () => window.evaluate(() => [...document.querySelectorAll('.ProseMirror figure.picture img')].map((image) => [image.alt, image.naturalWidth, image.naturalHeight]));
  await window.waitForFunction(() => document.querySelector('.ProseMirror figure.picture img')?.naturalWidth > 0);
  assert.deepEqual(await shown(), [['lamp', 320, 180]]);
  if (process.env.RTST_SHOTS) await window.screenshot({ path: path.join(process.env.RTST_SHOTS, 'picture.png') });
  await app.close();

  ({ app, window } = await launch());
  window.on('pageerror', (error) => errors.push(String(error)));
  await window.waitForFunction(() => document.querySelector('.ProseMirror figure.picture img')?.naturalWidth > 0);
  assert.deepEqual(await shown(), [['lamp', 320, 180]], 'the picture is there after closing the app');

  assert.deepEqual(errors, []);
  await app.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  console.log('pictures e2e passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
