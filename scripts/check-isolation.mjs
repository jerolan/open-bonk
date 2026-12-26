import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Proves on the built files that the public game carries nothing of the Debug Lab, and that
 * the lab can reach neither the save of a player nor another device. Run after both builds.
 */
const read = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => ({ path: join(f.parentPath, f.name), text: readFileSync(join(f.parentPath, f.name), 'utf8') }));

const problems = [];
const find = (files, mark) => files.filter((f) => f.text.includes(mark) || f.path.includes(mark)).map((f) => f.path);
const game = read('dist');
const lab = read('dist-lab');

// Each mark must be in the lab, or its absence from the game would prove nothing.
for (const mark of ['Debug Lab', 'openBonkLab', 'data-field', 'Unknown parameter', 'Boss arrival']) {
  if (!find(lab, mark).length) problems.push(`"${mark}" is not in dist-lab, so it no longer marks the lab.`);
  for (const path of find(game, mark)) problems.push(`${path} contains "${mark}" from the Debug Lab.`);
}
// And these must be in the game, for the same reason.
for (const mark of ['localStorage', 'RTCPeerConnection']) {
  if (!find(game, mark).length) problems.push(`"${mark}" is not in dist, so it no longer marks saves or co-op.`);
}
for (const mark of ['localStorage', 'sessionStorage', 'indexedDB', 'RTCPeerConnection', 'WebSocket', 'BroadcastChannel', 'sendBeacon']) {
  for (const path of find(lab, mark)) problems.push(`${path} contains "${mark}".`);
}
for (const { path, text } of read('src')) {
  if (/from\s+['"][^'"]*\/lab\//.test(text)) problems.push(`${path} imports from lab/.`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Isolated: ${game.length} files in dist, ${lab.length} in dist-lab.`);
