import { expect, test, type Page } from '@playwright/test';
import { until, watchErrors } from './helpers.ts';
import { answer, closeDevices, copyCode, createLobby, device, pair, pasteCode, press, snapshot, twoDevices } from './nearby.ts';

closeDevices();

test('two devices pair with copied codes, choose their own cats and get ready', async ({ browser }) => {
  const { host, guest, errors } = await twoDevices(browser);
  const requests: string[] = [];
  for (const page of [host, guest]) page.on('request', (r) => requests.push(r.url()));
  await pair(host, guest);

  const s = await snapshot(host);
  expect(s.nearby).toMatchObject({ role: 'host', phase: 'open' });
  expect((await snapshot(guest)).nearby.role).toBe('guest');

  await press(guest, 'Next cat');
  await until(host, (h) => h.nearby.lobby!.theirs!.loadout.cat !== s.nearby.lobby!.theirs!.loadout.cat);
  expect((await snapshot(host)).save.loadouts[0].cat).toBe('taiga');

  await press(host, 'Ready');
  await press(guest, 'Ready');
  for (const page of [host, guest]) await until(page, (p) => p.nearby.lobby!.bothReady);
  // A new Challenge is something both have to agree to again.
  await press(host, /^Leg Day/);
  await until(guest, (g) => g.nearby.lobby!.modifiers.includes('legday') && !g.nearby.lobby!.mine.ready);
  await expect(guest.getByText(/^Leg Day: /)).toBeVisible();
  await expect(guest.getByRole('button', { name: /^Leg Day/ })).toHaveCount(0);
  expect((await snapshot(guest)).save.modifiers).toEqual([]);

  await press(guest, 'Leave');
  await expect(host.getByRole('alert')).toContainText('The other player left');
  await press(host, /^Try again/);
  await until(host, (h) => h.nearby.phase === 'waiting');

  // Nothing but the page's own origin was ever contacted.
  expect(requests.filter((url) => !/^(blob:|data:)|^http:\/\/127\.0\.0\.1:4173\//.test(url))).toEqual([]);
  expect(errors.flat()).toEqual([]);
});

/** Replaces the camera by whatever another page shows as its QR code. */
async function pointCameraAt(page: Page, picture: string): Promise<void> {
  await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [1280, 720];
    const ctx = canvas.getContext('2d')!;
    const draw = () => {
      ctx.fillStyle = '#556';
      ctx.fillRect(0, 0, 1280, 720);
      ctx.save();
      ctx.translate(640, 360);
      ctx.rotate(0.06);
      ctx.drawImage(image, -300, -300, 600, 600);
      ctx.restore();
    };
    draw();
    setInterval(draw, 50);
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(20);
      (window as unknown as { cameras: MediaStream[] }).cameras ??= [];
      (window as unknown as { cameras: MediaStream[] }).cameras.push(stream);
      return stream;
    };
  }, picture);
}
const qrPicture = (page: Page) => page.locator('canvas.qr').evaluate((c: HTMLCanvasElement) => c.toDataURL());
const camerasOff = (page: Page) =>
  page.evaluate(() => (window as unknown as { cameras: MediaStream[] }).cameras.every((s) => s.getTracks().every((t) => t.readyState === 'ended')));

test('two devices pair by scanning each other, and the cameras go off', async ({ browser }) => {
  const { host, guest, errors } = await twoDevices(browser);
  await createLobby(host);
  await pointCameraAt(guest, await qrPicture(host));
  await press(guest, /^Nearby Co-op/);
  await press(guest, /^Join a Lobby/);
  await until(guest, (s) => s.nearby.phase === 'waiting');
  await pointCameraAt(host, await qrPicture(guest));
  await press(host, 'Scan their reply');
  for (const page of [host, guest]) {
    await until(page, (s) => !!s.nearby.lobby?.theirs);
    expect(await camerasOff(page)).toBe(true);
  }
  expect(errors.flat()).toEqual([]);
});

test('wrong codes are explained and leave the Lobby usable', async ({ browser }) => {
  const { host, guest } = await twoDevices(browser);
  const invite = await createLobby(host);
  const oldReply = await answer(guest, invite);
  await press(host, 'New invite');
  await until(host, (s) => s.nearby.phase === 'waiting');
  const fresh = await copyCode(host);
  const alert = host.getByRole('alert');
  for (const [text, words] of [
    ['hello', 'not an Open Bonk code'],
    [oldReply, 'answers another invite'],
    [fresh, 'That is an invite'],
    [oldReply.slice(0, -6), 'incomplete'],
  ]) {
    await pasteCode(host, text);
    await expect(alert).toContainText(words);
  }
  await press(guest, 'Scan another invite');
  await pasteCode(guest, oldReply);
  await expect(guest.getByRole('alert')).toContainText('That is a reply');
  await pasteCode(guest, fresh);
  await until(guest, (s) => s.nearby.phase === 'waiting');
  const reply = await copyCode(guest);

  // Somebody else answers the same invite, but the Host lets in only one.
  const third = await device(browser);
  await answer(third, fresh);
  await pasteCode(host, reply);
  for (const page of [host, guest]) await until(page, (s) => !!s.nearby.lobby?.theirs);
  expect((await snapshot(third)).nearby.phase).toBe('waiting');
  await expect(host.getByRole('textbox')).toHaveCount(0);

  // What can be exported holds neither codes nor addresses.
  const exported = JSON.stringify(await snapshot(host));
  expect(exported).not.toMatch(/OB2|\.local|candidate|\d+\.\d+\.\d+\.\d+/);
});

test('an invite opened as a link goes straight to the reply and out of the address bar', async ({ browser }) => {
  const host = await device(browser);
  const guest = await device(browser, await createLobby(host));
  await until(guest, (s) => s.nearby.phase === 'waiting');
  expect(guest.url()).not.toContain('#');
  await pasteCode(host, await copyCode(guest));
  await until(guest, (s) => !!s.nearby.lobby?.theirs);
});

test('two versions of the game do not pair, and say why', async ({ browser }) => {
  const { host, guest } = await twoDevices(browser);
  // The Guest's page is the same one with another commit in it.
  await guest.route('**/assets/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const [, commit] = /Open Bonk \$\{[`"']([^`"']+)[`"']\}|Open Bonk ([^`"',]+),/.exec(body)?.filter(Boolean) ?? [];
    expect(commit).toBeTruthy();
    await route.fulfill({ response, body: body.replaceAll(commit, 'another') });
  });
  await guest.reload();
  const invite = await createLobby(host);
  await press(guest, /^Nearby Co-op/);
  await press(guest, /^Join a Lobby/);
  await pasteCode(guest, invite);
  await expect(guest.getByRole('alert')).toContainText('different version');
  expect((await snapshot(guest)).nearby.phase).toBeNull();
});

test('a camera that is allowed too late does not bring the screen back', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => {
    const w = window as unknown as { allow(): void; cameras: MediaStream[] };
    navigator.mediaDevices.getUserMedia = () =>
      new Promise((resolve) => {
        w.allow = () => {
          w.cameras = [document.createElement('canvas').captureStream()];
          resolve(w.cameras[0]);
        };
      });
  });
  await press(page, /^Nearby Co-op/);
  await press(page, /^Join a Lobby/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Solo Run' })).toBeVisible();
  await page.evaluate(() => (window as unknown as { allow(): void }).allow());
  await page.waitForTimeout(300);
  await expect(page.getByRole('button', { name: 'Solo Run' })).toBeVisible();
  expect(await camerasOff(page)).toBe(true);
});

test('without a camera or a connection there is always a way back', async ({ page }) => {
  await page.goto('./');
  const errors = watchErrors(page);
  await page.evaluate(() => (navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', 'NotAllowedError'))));
  await press(page, /^Nearby Co-op/);
  await press(page, /^Join a Lobby/);
  await expect(page.getByRole('alert')).toContainText('camera is not allowed');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Solo Run' })).toBeVisible();

  await page.evaluate(() => Reflect.deleteProperty(window, 'RTCPeerConnection'));
  await press(page, /^Nearby Co-op/);
  await press(page, /^Create a Lobby/);
  await expect(page.getByRole('alert')).toContainText('cannot connect directly');
  await press(page, 'Back to title');
  await press(page, 'Solo Run');
  expect(errors).toEqual([]);
});
