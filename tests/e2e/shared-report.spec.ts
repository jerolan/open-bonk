import { expect, test, type Page } from '@playwright/test';
import { until } from './helpers.ts';
import { closeDevices, createLobby, pair, startShared, twoDevices } from './nearby.ts';

closeDevices();

const read = async (page: Page) => {
  await page.getByRole('button', { name: 'Frame report' }).click();
  const text = await page.locator('#report pre').innerText();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  return text;
};

test('each device reports its own frames and connection, and nothing that identifies it', async ({ browser }) => {
  const { host, guest, errors } = await twoDevices(browser, './?seed=7&report');
  const invite = await createLobby(host);
  // A pairing that does not work can be reported too.
  expect(await read(host)).toMatch(/Nearby: host, waiting, route unknown, problem none/);
  await host.reload();
  await pair(host, guest);
  await startShared(host, guest);
  for (const page of [host, guest]) await until(page, (s) => s.run!.time > 3 && s.nearby.sent!.samples > 1);
  await host.keyboard.press('Escape');
  for (const page of [host, guest]) await until(page, (s) => s.screen === 'paused');
  const { key } = await guest.evaluate(() => JSON.parse(localStorage.getItem('open-bonk/partner')!) as { key: string });
  for (const [page, role] of [[host, 'host'], [guest, 'guest']] as const) {
    const text = await read(page);
    expect(text).toMatch(new RegExp(`Nearby: ${role}, open, route \\w+ to \\w+, udp, problem none`));
    for (const line of [/Round trip ms: p50 [\d.]+, p95/, /Sent kbit\/s: p50 \d+/, /Received kbit\/s: p50 \d+/, /Updates: \d+ sent, \d+ received/, /\d FPS/]) expect(text).toMatch(line);
    // No addresses, codes or secrets.
    expect(text).not.toMatch(/\b(?!(?:\d+\.0){3}\b)\d{1,3}(\.\d{1,3}){3}\b|\.local|OB2|candidate/);
    for (const secret of [key, invite.split('#c=')[1].slice(0, 24)]) expect(text).not.toContain(secret);
  }
  expect(errors.flat()).toEqual([]);
});
