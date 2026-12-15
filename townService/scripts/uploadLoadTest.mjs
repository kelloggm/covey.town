// Written with Claude Code (AI-assisted); transcript available on request
/**
 * Load test for shared files (T28c). Many players upload a file at the same time, then each asks
 * for a download link and downloads the file. Reports how long that took and, given the server's
 * process ID, how much memory the server used.
 *
 *   npm start                                            # in one terminal
 *   node scripts/uploadLoadTest.mjs --clients 25 --pid <town service serverPID>
 *
 * Options:
 *   --url http://localhost:8081   server to test (default: http://localhost:8081)
 *   --clients 25                  players uploading at the same time (default: 25)
 *   --per-town 5                  players per town; towns are limited to 100 MB, so spread
 *                                 large uploads over several towns (default: 5)
 *   --size-mb 10                  size of each upload in MB (default: 10, the upload limit)
 *   --pid 12345                   town service process ID, to sample its memory (optional)
 *   --mixed                      also send movement and board updates in one town
 *   --no-download                 only upload, skip requesting links and downloading
 *
 * Exits with code 0 if every upload and download succeeded, 1 otherwise.
 */
import { Console } from 'node:console';
import { setTimeout as delay } from 'node:timers/promises';
import { execFileSync } from 'child_process';
import { io } from 'socket.io-client';

const output = new Console(process.stdout, process.stderr);
const args = process.argv.slice(2);
function option(name, fallback) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
}
const serverURL = option('url', 'http://localhost:8081');
const CLIENTS = Number(option('clients', 25));
const PER_TOWN = Number(option('per-town', 5));
const SIZE_MB = Number(option('size-mb', 10));
const serverPID = option('pid', undefined);
const DOWNLOAD = !args.includes('--no-download');
const mixed = args.includes('--mixed');

/** A valid PDF as far as the server's checks go: the PDF signature, then padding */
function makePDF(sizeBytes) {
  const file = Buffer.alloc(sizeBytes, 0x20);
  Buffer.from('%PDF-1.7\n').copy(file);
  return file;
}

/** Samples the server's resident memory (RSS) every 100 ms while the test runs */
function startMemorySampler(pid) {
  const samples = [];
  const read = () => {
    try {
      samples.push(Number(execFileSync('ps', ['-o', 'rss=', '-p', pid]).toString().trim()) * 1024);
    } catch {
      // The process may be between samples or gone; skip this one
    }
  };
  read();
  const timer = setInterval(read, 100);
  return {
    stop() {
      clearInterval(timer);
      read();
      return samples;
    },
  };
}

async function createTown(index) {
  const response = await fetch(`${serverURL}/towns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ friendlyName: `Load test ${index}`, isPubliclyListed: false }),
  });
  if (!response.ok) {
    throw new Error(`Could not create a town: ${response.status} ${await response.text()}`);
  }
  return response.json();
}

async function deleteTown(town) {
  await fetch(`${serverURL}/towns/${town.townID}`, {
    method: 'DELETE',
    headers: { 'X-CoveyTown-Password': town.townUpdatePassword },
  });
}

/** Joins a town over socket.io and resolves with the socket and its session token */
function joinTown(townID, userName) {
  return new Promise((resolve, reject) => {
    const socket = io(serverURL, { auth: { userName, townID }, transports: ['websocket'] });
    const timer = setTimeout(() => reject(new Error(`${userName} could not join`)), 10000);
    socket.once('initialize', data => {
      clearTimeout(timer);
      resolve({ socket, userID: data.userID, sessionToken: data.sessionToken });
    });
    socket.once('connect_error', err => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

/** Uploads one file, then optionally gets a download link and downloads it, timing each part */
async function runClient(townID, sessionToken, file, index) {
  const result = { index, ok: false };
  try {
    const form = new FormData();
    form.append('file', new Blob([file], { type: 'application/pdf' }), `load-test-${index}.pdf`);
    let start = performance.now();
    const uploadResponse = await fetch(`${serverURL}/towns/${townID}/files`, {
      method: 'POST',
      headers: { 'X-Session-Token': sessionToken },
      body: form,
    });
    result.uploadMs = performance.now() - start;
    if (!uploadResponse.ok) {
      throw new Error(`upload ${uploadResponse.status}: ${await uploadResponse.text()}`);
    }
    const shared = await uploadResponse.json();

    if (DOWNLOAD) {
      start = performance.now();
      const linkResponse = await fetch(`${serverURL}/towns/${townID}/files/${shared.id}`, {
        headers: { 'X-Session-Token': sessionToken },
      });
      if (!linkResponse.ok) {
        throw new Error(`link ${linkResponse.status}: ${await linkResponse.text()}`);
      }
      const { url } = await linkResponse.json();
      const downloadResponse = await fetch(url);
      const downloaded = Buffer.from(await downloadResponse.arrayBuffer());
      result.downloadMs = performance.now() - start;
      if (!downloadResponse.ok || downloaded.length !== file.length) {
        throw new Error(`download ${downloadResponse.status}, ${downloaded.length} bytes`);
      }
    }
    result.ok = true;
  } catch (err) {
    result.error = err.message;
  }
  return result;
}

function percentile(values, p) {
  if (values.length === 0) {
    return NaN;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

function describeTimes(label, values) {
  const ms = value => `${Math.round(value)} ms`;
  output.log(
    `  ${label}: p50 ${ms(percentile(values, 50))}, p95 ${ms(percentile(values, 95))}, ` +
      `max ${ms(Math.max(...values))}`,
  );
}

/**
 * Measures movement and board delivery to a second socket while transfers run in the same town.
 * All timestamps use the same local clock, and the observer tracks only the samples it expects.
 */
async function measureTownUpdates(players) {
  const [author, observer] = players;
  const pendingMoves = new Map();
  const pendingPosts = new Map();
  const movementLatency = [];
  const boardLatency = [];
  let disconnects = 0;
  const onDisconnect = () => {
    disconnects += 1;
  };
  const onMove = ({ id, location }) => {
    const key = `${id}:${location.x}`;
    const started = pendingMoves.get(key);
    if (started !== undefined) {
      movementLatency.push(performance.now() - started);
      pendingMoves.delete(key);
    }
  };
  const onBoard = board => {
    if (board.id !== 'Community Board' || !board.posts) return;
    board.posts.forEach(post => {
      const started = pendingPosts.get(post.title);
      if (started !== undefined) {
        boardLatency.push(performance.now() - started);
        pendingPosts.delete(post.title);
      }
    });
  };

  players.forEach(({ socket }) => socket.on('disconnect', onDisconnect));
  observer.socket.on('playerMoved', onMove);
  observer.socket.on('interactableUpdate', onBoard);
  try {
    const bursts = Array.from({ length: 10 }, async (_, index) => {
      await delay(index * 100);
      const x = 3160 + index;
      players.forEach(({ socket, userID }) => {
        if (socket !== observer.socket) pendingMoves.set(`${userID}:${x}`, performance.now());
        socket.emit('playerMovement', { x, y: 824, rotation: 'right', moving: true });
      });
      if (index < 5) {
        const title = `Load test post ${index}`;
        pendingPosts.set(title, performance.now());
        author.socket.emit('interactableCommand', {
          type: 'CreateBulletinPost',
          commandID: `load-post-${index}`,
          interactableID: 'Community Board',
          title,
          content: { type: 'link', url: 'https://example.com/' },
        });
      }
    });
    await Promise.all(bursts);
    await delay(500);
  } finally {
    players.forEach(({ socket }) => socket.off('disconnect', onDisconnect));
    observer.socket.off('playerMoved', onMove);
    observer.socket.off('interactableUpdate', onBoard);
  }
  if (movementLatency.length) describeTimes('movement delivery', movementLatency);
  if (boardLatency.length) describeTimes('board delivery', boardLatency);
  output.log(
    `  missing movement updates: ${pendingMoves.size}, missing board updates: ${pendingPosts.size}`,
  );
  output.log(`  disconnects during the probe: ${disconnects}`);
  return pendingMoves.size === 0 && pendingPosts.size === 0 && disconnects === 0;
}

async function main() {
  if (mixed && (CLIENTS < 2 || CLIENTS > PER_TOWN)) {
    throw new Error('--mixed needs at least two clients and enough room for them in one town');
  }
  const towns = await Promise.all(
    Array.from({ length: Math.ceil(CLIENTS / PER_TOWN) }, (_, index) => createTown(index)),
  );
  const players = await Promise.all(
    Array.from({ length: CLIENTS }, (_, index) =>
      joinTown(towns[Math.floor(index / PER_TOWN)].townID, `loadtest${index}`).then(player => ({
        ...player,
        townID: towns[Math.floor(index / PER_TOWN)].townID,
      })),
    ),
  );
  const file = makePDF(Math.round(SIZE_MB * 1024 * 1024));
  output.log(
    `${CLIENTS} players in ${towns.length} towns, each uploading ${SIZE_MB} MB at the same time` +
      `${DOWNLOAD ? ', then downloading it' : ''}`,
  );

  const sampler = serverPID ? startMemorySampler(serverPID) : undefined;
  const started = performance.now();
  const transfers = Promise.all(
    players.map((player, index) => runClient(player.townID, player.sessionToken, file, index)),
  );
  const updates = mixed ? measureTownUpdates(players) : Promise.resolve(true);
  const results = await transfers;
  const totalMs = performance.now() - started;
  const samples = sampler?.stop();

  const succeeded = results.filter(result => result.ok);
  const failed = results.filter(result => !result.ok);
  output.log(`\nFinished in ${(totalMs / 1000).toFixed(1)} s`);
  output.log(`  succeeded: ${succeeded.length}/${results.length}`);
  if (succeeded.length > 0) {
    describeTimes(
      'upload',
      succeeded.map(result => result.uploadMs),
    );
    if (DOWNLOAD) {
      describeTimes(
        'link + download',
        succeeded.map(result => result.downloadMs),
      );
    }
  }
  if (samples && samples.length > 0) {
    const mb = bytes => `${(bytes / 1024 / 1024).toFixed(0)} MB`;
    output.log(
      `  server memory (RSS): before ${mb(samples[0])}, peak ${mb(Math.max(...samples))}, ` +
        `after ${mb(samples[samples.length - 1])}`,
    );
  }
  failed.forEach(result => output.log(`  ✗ player ${result.index}: ${result.error}`));

  const updatesOK = await updates;
  players.forEach(player => player.socket.disconnect());
  await Promise.all(towns.map(deleteTown));
  process.exit(failed.length === 0 && updatesOK ? 0 : 1);
}

main().catch(err => {
  output.error(err);
  process.exit(1);
});
