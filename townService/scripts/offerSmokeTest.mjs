// AI disclosure: this file was written with the help of Claude (Anthropic). Claude transcripts can
// be provided if necessary.
/**
 * Live smoke test for file offers: proximity, lifecycle states, and who receives which event.
 * Drives several real socket.io clients against a running town service.
 *
 *   npm run serve                                   # in one terminal
 *   node scripts/offerSmokeTest.mjs             # in another
 *
 * Options:
 *   --url http://localhost:8081   server to test (default: http://localhost:8081)
 *   --with-expiry                 also wait ~61s to check that an offer expires
 *
 * Exits with code 0 if every check passes, 1 otherwise.
 */
import { Console } from 'node:console';
import { io } from 'socket.io-client';

const output = new Console(process.stdout, process.stderr);
const args = process.argv.slice(2);
const urlIndex = args.indexOf('--url');
const serverURL = urlIndex >= 0 ? args[urlIndex + 1] : 'http://localhost:8081';
const withExpiry = args.includes('--with-expiry');

/** How long to wait after an action for events to arrive before asserting on them */
const SETTLE_MS = 300;
const TILE = 32;

let passed = 0;
let failed = 0;

function check(description, condition, detail = '') {
  if (condition) {
    passed += 1;
    output.log(`  ✓ ${description}`);
  } else {
    failed += 1;
    output.log(`  ✗ ${description}${detail ? ` -- ${detail}` : ''}`);
  }
}

const sleep = ms =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });
const settle = () => sleep(SETTLE_MS);

/** A connected player that records every offer event it receives */
class TestPlayer {
  constructor(name, socket, id) {
    this.name = name;
    this.socket = socket;
    this.id = id;
    this.events = [];
    socket.on('fileOfferReceived', offer =>
      this.events.push({ event: 'fileOfferReceived', offer }),
    );
    socket.on('fileOfferUpdated', offer => this.events.push({ event: 'fileOfferUpdated', offer }));
  }

  /** Discards previously received offer events before the next assertion. */
  clearEvents() {
    this.events = [];
  }

  /** Returns the recorded offers for the given socket event. */
  eventsOf(event) {
    return this.events.filter(e => e.event === event).map(e => e.offer);
  }

  /** Sends a movement event to place the test player at the given coordinates. */
  moveTo(x, y) {
    this.socket.emit('playerMovement', { x, y, rotation: 'front', moving: false });
  }

  /** Sends a socket command and waits up to five seconds for the acknowledgement. */
  request(event, payload) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`No ack for ${event}`)), 5000);
      this.socket.emit(event, payload, result => {
        clearTimeout(timer);
        resolve(result);
      });
    });
  }

  /** Offers an HTTPS fixture to exercise the offer lifecycle without an upload. */
  offer(recipient, link = 'https://example.com/notes.pdf') {
    return this.request('createFileOffer', { recipientID: recipient.id, fileName: link, link });
  }

  /** Sends the test player's response to a pending offer. */
  respond(offerID, response) {
    return this.request('respondToFileOffer', { offerID, response });
  }

  /** Asks the server to cancel the test player's outgoing offer. */
  cancel(offerID) {
    return this.request('cancelFileOffer', { offerID });
  }
}

async function createTown() {
  const response = await fetch(`${serverURL}/towns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ friendlyName: 'offer-smoke-test', isPubliclyListed: false }),
  });
  if (!response.ok) {
    throw new Error(`Could not create a town: ${response.status} ${await response.text()}`);
  }
  return (await response.json()).townID;
}

function join(townID, name) {
  return new Promise((resolve, reject) => {
    const socket = io(serverURL, { auth: { userName: name, townID }, forceNew: true });
    const timer = setTimeout(() => reject(new Error(`${name} never received 'initialize'`)), 8000);
    socket.on('initialize', init => {
      clearTimeout(timer);
      resolve(new TestPlayer(name, socket, init.userID));
    });
    socket.on('connect_error', err => {
      clearTimeout(timer);
      reject(new Error(`${name} could not connect: ${err.message}`));
    });
  });
}

/** Asserts how many events of one type each player received, and optionally their status */
function expectEvents(description, event, perPlayer) {
  perPlayer.forEach(({ player, count, status }) => {
    const offers = player.eventsOf(event);
    const statusOK = status === undefined || offers.every(o => o.status === status);
    check(
      `${description}: ${player.name} gets ${count} ${event}${status ? ` (${status})` : ''}`,
      offers.length === count && statusOK,
      `got ${JSON.stringify(offers.map(o => o.status))}`,
    );
  });
}

async function main() {
  output.log(`Testing ${serverURL}${withExpiry ? ' (including expiry)' : ''}\n`);
  const townID = await createTown();
  const alice = await join(townID, 'alice');
  const bob = await join(townID, 'bob');
  const carol = await join(townID, 'carol');
  const players = [alice, bob, carol];
  const resetEvents = () => players.forEach(p => p.clearEvents());

  // Alice and Bob are 1 tile apart; Carol is 2 tiles from Alice -- all in range of each other.
  alice.moveTo(500, 500);
  bob.moveTo(500 + TILE, 500);
  carol.moveTo(500 + 2 * TILE, 500);
  await settle();

  output.log('1. Creating an offer reaches only the recipient');
  let ack = await alice.offer(bob);
  await settle();
  check('sender gets an OK ack with a pending offer', ack.isOK && ack.offer.status === 'pending');
  const firstOfferID = ack.offer?.id;
  expectEvents('new offer', 'fileOfferReceived', [
    { player: bob, count: 1, status: 'pending' },
    { player: alice, count: 0 },
    { player: carol, count: 0 },
  ]);
  expectEvents('new offer', 'fileOfferUpdated', [
    { player: alice, count: 0 },
    { player: bob, count: 0 },
    { player: carol, count: 0 },
  ]);

  output.log('\n2. Only one pending offer per pair, in either direction');
  resetEvents();
  ack = await alice.offer(bob, 'https://example.com/again.pdf');
  check('same direction is rejected', !ack.isOK, JSON.stringify(ack));
  ack = await bob.offer(alice, 'https://example.com/reverse.pdf');
  check('reverse direction is rejected', !ack.isOK, JSON.stringify(ack));
  await settle();
  expectEvents('rejected offers', 'fileOfferReceived', [
    { player: alice, count: 0 },
    { player: bob, count: 0 },
  ]);

  output.log('\n3. Only the right player can act on the offer');
  ack = await carol.respond(firstOfferID, 'accepted');
  check('a bystander cannot accept', !ack.isOK, JSON.stringify(ack));
  ack = await alice.respond(firstOfferID, 'accepted');
  check('the sender cannot accept their own offer', !ack.isOK, JSON.stringify(ack));
  ack = await bob.cancel(firstOfferID);
  check('the recipient cannot cancel', !ack.isOK, JSON.stringify(ack));
  ack = await carol.cancel(firstOfferID);
  check('a bystander cannot cancel', !ack.isOK, JSON.stringify(ack));
  await settle();
  expectEvents('rejected actions', 'fileOfferUpdated', [
    { player: alice, count: 0 },
    { player: bob, count: 0 },
    { player: carol, count: 0 },
  ]);

  output.log('\n4. Accept notifies both players, not the bystander');
  ack = await bob.respond(firstOfferID, 'accepted');
  await settle();
  check('recipient ack shows accepted', ack.isOK && ack.offer.status === 'accepted');
  expectEvents('accept', 'fileOfferUpdated', [
    { player: alice, count: 1, status: 'accepted' },
    { player: bob, count: 1, status: 'accepted' },
    { player: carol, count: 0 },
  ]);
  ack = await bob.respond(firstOfferID, 'declined');
  check('a finished offer cannot be changed again', !ack.isOK, JSON.stringify(ack));
  ack = await alice.cancel(firstOfferID);
  check('an accepted offer cannot be canceled', !ack.isOK, JSON.stringify(ack));

  output.log('\n5. Decline notifies both players');
  resetEvents();
  ack = await alice.offer(bob, 'https://example.com/second.pdf');
  check('a new offer is allowed once the last one finished', ack.isOK);
  await settle();
  ack = await bob.respond(ack.offer?.id, 'declined');
  await settle();
  check('recipient ack shows declined', ack.isOK && ack.offer.status === 'declined');
  expectEvents('decline', 'fileOfferUpdated', [
    { player: alice, count: 1, status: 'declined' },
    { player: bob, count: 1, status: 'declined' },
    { player: carol, count: 0 },
  ]);

  output.log('\n6. Cancel by the sender notifies both players');
  resetEvents();
  ack = await alice.offer(bob, 'https://example.com/third.pdf');
  await settle();
  const cancelID = ack.offer?.id;
  ack = await alice.cancel(cancelID);
  await settle();
  check('sender ack shows canceled', ack.isOK && ack.offer.status === 'canceled');
  expectEvents('cancel', 'fileOfferUpdated', [
    { player: alice, count: 1, status: 'canceled' },
    { player: bob, count: 1, status: 'canceled' },
    { player: carol, count: 0 },
  ]);
  ack = await bob.respond(cancelID, 'accepted');
  check('a canceled offer cannot be accepted', !ack.isOK, JSON.stringify(ack));

  output.log('\n7. Offers need the recipient to be within 3 tiles');
  resetEvents();
  carol.moveTo(500 + 3 * TILE, 500);
  await settle();
  ack = await alice.offer(carol);
  check('exactly 3 tiles away is allowed', ack.isOK, JSON.stringify(ack));
  await settle();
  await alice.cancel(ack.offer?.id);
  await settle();
  resetEvents();
  carol.moveTo(500 + 3 * TILE + 1, 500);
  await settle();
  ack = await alice.offer(carol);
  check('just past 3 tiles is rejected', !ack.isOK, JSON.stringify(ack));
  await settle();
  expectEvents('out of range offer', 'fileOfferReceived', [{ player: carol, count: 0 }]);
  ack = await alice.offer({ id: 'not-a-player' });
  check('an unknown recipient is rejected', !ack.isOK, JSON.stringify(ack));
  ack = await alice.offer(alice);
  check('offering to yourself is rejected', !ack.isOK, JSON.stringify(ack));
  ack = await alice.offer(bob, '   ');
  check('a blank file name is rejected', !ack.isOK, JSON.stringify(ack));

  output.log('\n8. Walking out of range cancels a pending offer for both players');
  resetEvents();
  ack = await alice.offer(bob, 'https://example.com/range.pdf');
  await settle();
  const rangeID = ack.offer?.id;
  bob.moveTo(500 + 10 * TILE, 500);
  await settle();
  expectEvents('range cancel', 'fileOfferUpdated', [
    { player: alice, count: 1, status: 'canceled' },
    { player: bob, count: 1, status: 'canceled' },
    { player: carol, count: 0 },
  ]);
  ack = await bob.respond(rangeID, 'accepted');
  check('the out-of-range offer can no longer be accepted', !ack.isOK, JSON.stringify(ack));
  bob.moveTo(500 + TILE, 500);
  await settle();
  resetEvents();
  ack = await alice.offer(bob, 'https://example.com/after-range.pdf');
  check('a new offer works once they are back in range', ack.isOK, JSON.stringify(ack));
  await settle();
  await alice.cancel(ack.offer?.id);
  await settle();

  output.log('\n9. Staying in range keeps the offer pending');
  resetEvents();
  ack = await alice.offer(bob, 'https://example.com/stay.pdf');
  await settle();
  bob.moveTo(500 + TILE + 20, 500 + 20);
  alice.moveTo(500 + 10, 500);
  await settle();
  expectEvents('small moves', 'fileOfferUpdated', [
    { player: alice, count: 0 },
    { player: bob, count: 0 },
  ]);
  await alice.cancel(ack.offer?.id);
  await settle();

  output.log('\n10. A player disconnecting cancels their offers and tells the other player');
  resetEvents();
  ack = await bob.offer(alice, 'https://example.com/bye.pdf');
  await settle();
  bob.socket.disconnect();
  await settle();
  expectEvents('recipient-side disconnect', 'fileOfferUpdated', [
    { player: alice, count: 1, status: 'canceled' },
    { player: carol, count: 0 },
  ]);

  if (withExpiry) {
    output.log('\n11. An unanswered offer expires after ~60s and both players are told');
    const dave = await join(townID, 'dave');
    players.push(dave);
    dave.moveTo(500 + TILE, 500);
    await settle();
    resetEvents();
    ack = await alice.offer(dave, 'https://example.com/slow.pdf');
    check('offer created', ack.isOK);
    output.log('  ... waiting 61 seconds');
    await sleep(61 * 1000);
    expectEvents('expiry', 'fileOfferUpdated', [
      { player: alice, count: 1, status: 'expired' },
      { player: dave, count: 1, status: 'expired' },
      { player: carol, count: 0 },
    ]);
    ack = await dave.respond(ack.offer?.id, 'accepted');
    check('an expired offer cannot be accepted', !ack.isOK, JSON.stringify(ack));
  } else {
    output.log('\n11. Expiry skipped (run with --with-expiry to wait ~61s and check it)');
  }

  players.forEach(p => p.socket.disconnect());
  output.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(err => {
  output.error(`\nScript error: ${err.message}`);
  process.exit(1);
});
