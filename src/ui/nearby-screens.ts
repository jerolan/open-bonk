import type { SaveData } from '../save.ts';
import { CHARACTERS, MODIFIERS } from '../sim/content.ts';
import type { Run } from '../sim/run.ts';
import type { ModifierId } from '../sim/types.ts';
import type { LinkEnd } from '../nearby/link.ts';
import type { Lobby, Seat } from '../nearby/lobby.ts';
import type { PairingProblem } from '../nearby/pairing.ts';
import type { CameraProblem } from '../nearby/qr.ts';
import type { SharedRun } from '../nearby/shared-run.ts';
import { activeChallenges } from './home-screens.ts';
import { loadoutRows, lootList, ROW_NAMES, rowText, startingItem } from './screens.ts';

export type NearbyProblem = PairingProblem | CameraProblem | 'no_clipboard' | 'other_guest';

export const PROBLEMS: Record<NearbyProblem, string> = {
  not_a_code: 'That is not an Open Bonk code.',
  damaged: 'That code is incomplete. Scan or copy it again.',
  other_build: 'The other device runs a different version of the game. Reload the page on both and start again.',
  no_address: 'This browser offers no local address. Is the Wi-Fi on?',
  need_invite: 'That is a reply. To join, you need the Host\'s invite.',
  need_reply: 'That is an invite. You need the reply from the other device.',
  stale_reply: 'That reply answers another invite. The Guest has to scan the invite this Lobby shows now.',
  rejected: 'This browser cannot use that code.',
  insecure: 'This page cannot use the camera. Paste the code instead.',
  refused: 'The camera is not allowed here. Allow it in the browser, or paste the code instead.',
  missing: 'No camera is available. Paste the code instead.',
  other_guest: 'That was not the Guest of this Run. Only the same device can come back to it.',
  no_clipboard: 'The browser does not share the clipboard. Paste into the field instead.',
};

const ENDINGS: Record<LinkEnd, string> = {
  unsupported: 'This browser cannot connect directly to another one. A current Safari, Chrome, Edge or Firefox can.',
  no_address: PROBLEMS.no_address,
  setup_failed: 'This browser could not prepare the connection.',
  no_route: 'The codes were fine, but the devices cannot reach each other. Put both on the same Wi-Fi, not a guest network, or join one phone\'s hotspot.',
  expired: 'Nobody scanned the reply.',
  left: 'You left the Lobby.',
  peer_left: 'The other player left.',
  lost: 'The connection was lost.',
  refused: 'That Run waits for the Guest it began with, so nobody else can join it.',
};

const notice = (problem: NearbyProblem | null) =>
  `<p class="notice problem" role="alert" ${problem ? '' : 'hidden'}>${problem ? PROBLEMS[problem] : ''}</p>`;

/** While a Run waits for its Guest, leaving means giving it up. */
const leave = (mending: boolean, otherwise = 'Cancel') => `<button class="btn" data-action="back">${mending ? 'End Run' : otherwise}</button>`;

const page = (label: string, body: string) => `<div class="center panel nearby" role="dialog" aria-label="${label}">${body}</div>`;

export const nearbyScreen = () =>
  page(
    'Nearby Co-op',
    `<h1>Nearby Co-op</h1>
  <p>Two players, two devices, one Run. Both open this game on the same Wi-Fi or hotspot. One creates a Lobby, the other joins it, and each scans the other's code once.</p>
  <div class="stack">
    <button class="btn primary" data-action="create">Create a Lobby<small>You are the Host.</small></button>
    <button class="btn" data-action="join">Join a Lobby<small>You scan the Host's invite.</small></button>
    <button class="btn" data-action="back">Back</button>
  </div>`,
  );

const pasteRow = `<div class="paste"><input type="text" aria-label="Code from the other device" placeholder="Or paste the code here" autocomplete="off" autocapitalize="off" spellcheck="false" /><button class="btn" data-action="paste">Paste</button></div>`;

const picture = (scanning: boolean, label: string) =>
  scanning ? '<video playsinline muted aria-label="Camera"></video>' : `<canvas class="qr" role="img" aria-label="${label}"></canvas>`;

export const inviteScreen = (scanning: boolean, problem: NearbyProblem | null, mending: boolean) =>
  page(
    'Your Lobby',
    `<div class="pair">${picture(scanning, 'Invite QR')}<div>
    <h1>${scanning ? 'Scan their reply' : mending ? 'Connection lost' : 'Your Lobby'}</h1>
    <p role="status">${scanning ? 'Point the camera at the code on the other device.' : `${mending ? 'Your Run waits for your partner.' : 'Waiting for a Guest.'} <b>1.</b> They scan this invite. <b>2.</b> Their screen shows a reply. <b>3.</b> You scan that reply.`}</p>
    ${notice(problem)}
    <div class="stack">
      <button class="btn primary" data-action="scan">${scanning ? 'Show my invite' : 'Scan their reply'}</button>
      ${pasteRow}
      <div class="trio"><button class="btn" data-action="copy">Copy invite</button><button class="btn" data-action="retry">New invite</button>${leave(mending)}</div>
    </div></div></div>`,
  );

export const joinScreen = (scanning: boolean, problem: NearbyProblem | null, mending: boolean) =>
  page(
    'Join a Lobby',
    `<div class="pair">${scanning ? picture(true, '') : '<div class="qr blank">No camera picture</div>'}<div>
    <h1>${mending ? 'Connection lost' : 'Scan the invite'}</h1>
    <p role="status">${mending ? 'Your Run waits while the Host keeps the game open: scan or paste their new invite. If they closed or reloaded it, the Run is over, and what you earned is yours.' : "Point the camera at the code on the Host's screen, or paste the invite they sent you."}</p>
    ${notice(problem)}
    <div class="stack">
      ${pasteRow}
      <div class="trio"><button class="btn" data-action="scan">${scanning ? 'Stop camera' : 'Use the camera'}</button>${leave(mending)}</div>
    </div></div></div>`,
  );

export const replyScreen = (mending: boolean) =>
  page(
    'Your reply',
    `<div class="pair">${picture(false, 'Reply QR')}<div>
    <h1>Show this to the Host</h1>
    <p role="status">Waiting for the Host to scan your reply. Keep this screen on.</p>
    <div class="stack">
      <button class="btn" data-action="copy">Copy reply<small>If their camera does not work.</small></button>
      <button class="btn" data-action="retry">Scan another invite</button>
      ${leave(mending)}
    </div></div></div>`,
  );

export const busyScreen = (title: string, text: string, mending: boolean) =>
  page(title, `<h1>${title}</h1><p role="status">${text}</p><div class="stack">${leave(mending)}</div>`);

export const endedScreen = (end: LinkEnd, mending: boolean) =>
  page(
    'Not connected',
    `<h1>Not connected</h1><p role="alert">${ENDINGS[end]}${mending ? ' Your Run still waits.' : ''}</p>
  <div class="stack"><button class="btn primary" data-action="retry">Try again<small>With new codes.</small></button>${leave(mending, 'Back to title')}</div>`,
  );

export function nearbyLobbyScreen(lobby: Lobby, { unlocks }: SaveData, quiet: boolean): string {
  const { mine, theirs, isHost, modifiers } = lobby;
  const rows = loadoutRows(unlocks)
    .map(
      (row) =>
        `<div class="picker ${row}"><button class="btn" data-action="previous:${row}" aria-label="Previous ${ROW_NAMES[row]}">◂</button><strong>${rowText(row, mine.loadout)}</strong><button class="btn" data-action="next:${row}" aria-label="Next ${ROW_NAMES[row]}">▸</button></div>`,
    )
    .join('');
  const state = (seat: Seat) => `<em class="${seat.ready ? 'yes' : ''}">${seat.ready ? 'Ready' : 'Not ready'}</em>`;
  const own = `<b>You ${state(mine)}</b>${rows}${startingItem(mine.loadout)}`;
  const other = theirs
    ? `<b>${isHost ? 'Guest' : 'Host'} ${state(theirs)}</b><strong>${CHARACTERS[theirs.loadout.cat].name}</strong><small>${CHARACTERS[theirs.loadout.cat].tagline}</small>${startingItem(theirs.loadout)}`
    : '<span>Saying hello…</span>';
  const seat = (player: number, isMine: boolean) => `<section class="seat p${player}" aria-label="${isMine ? 'You' : 'Partner'}">${isMine ? own : other}</section>`;
  const challenges = isHost
    ? `<div class="trio" role="group" aria-label="Challenges">${(Object.keys(MODIFIERS) as ModifierId[])
        .map((id) => `<button class="btn toggle" data-action="challenge:${id}" aria-pressed="${modifiers.includes(id)}">${MODIFIERS[id].name}<small>${modifiers.includes(id) ? 'On' : 'Off'}</small></button>`)
        .join('')}</div>`
    : activeChallenges(modifiers);
  const both = lobby.bothReady;
  const start = !both
    ? 'Start needs both players ready.'
    : isHost
      ? 'Both ready!'
      : 'Both ready! The Host starts the Run.';
  return `<div class="center panel wide low nearby" role="dialog" aria-label="Lobby">
  <h1>${isHost ? 'Your Lobby' : 'The Host\'s Lobby'}</h1>
  <p class="link ${quiet ? 'quiet' : ''}" role="status">${quiet ? 'Nothing heard from the other device. Waiting for it.' : `Connected. ${start}`}</p>
  <div class="seats">${seat(1, isHost)}${seat(2, !isHost)}</div>
  ${challenges}
  <div class="stack">
    <button class="btn ${mine.ready ? '' : 'primary'}" data-action="ready" aria-pressed="${mine.ready}">${mine.ready ? 'Not ready after all' : 'Ready'}</button>
    ${isHost ? `<button class="btn primary" data-action="start" ${both && !quiet ? '' : 'disabled'}>Start Run</button>` : ''}
    <button class="btn" data-action="back">Leave</button>
  </div>
</div>`;
}

/** The Run waits until both players say they are ready to go on. */
export function sharedPauseScreen({ run, ready, seat }: SharedRun, quiet: boolean, lostDevice: boolean): string {
  const [mine, theirs] = [ready[seat], ready[1 - seat]];
  const status = quiet ? 'Nothing heard from the other device. Waiting for it.' : mine ? 'Waiting for your partner.' : theirs ? 'Your partner is ready.' : 'The Run goes on when you are both ready.';
  const loot = lootList(run);
  return `<div class="scrim"></div><div class="center panel paused" role="dialog" aria-label="Paused"><h1>Paused</h1>
    <p class="link ${quiet ? 'quiet' : ''}" role="status">${status}</p>
    ${lostDevice ? '<p class="notice" role="alert"><b>You lost your controller.</b> Reconnect it, or go on with what you have at hand.</p>' : ''}${activeChallenges(run.modifiers)}
    <div class="stack">
      <button class="btn ${mine ? '' : 'primary'}" data-action="ready" aria-pressed="${mine}">${mine ? 'Not ready after all' : 'Ready'}</button>
      ${quiet ? '<button class="btn" data-action="repair">Connect again<small>With new codes. The Run waits.</small></button>' : ''}
      <button class="btn" data-action="settings">Settings</button>
      <button class="btn" data-action="quit">End Run<small>For both, back to the Lobby.</small></button>
    </div>${loot ? `<div class="loot-list" tabindex="0" role="region" aria-label="Loot Items">${loot}</div>` : ''}</div>`;
}

/** What a finished shared Run offers. Only the Host can take it on into Endless Mode. */
export function sharedChoices(run: Run, isHost: boolean, over: boolean): string {
  const goesOn = run.canContinue && !over;
  return `${goesOn && !isHost ? '<p>The Host can take you both on into Endless Mode.</p>' : ''}<div class="stack">
    ${goesOn && isHost ? '<button class="btn primary" data-action="endless">Endless Mode<small>Keep your Builds. The forest only gets angrier.</small></button>' : ''}
    <button class="btn ${goesOn && isHost ? '' : 'primary'}" data-action="lobby">Back to the Lobby</button>
  </div>`;
}
