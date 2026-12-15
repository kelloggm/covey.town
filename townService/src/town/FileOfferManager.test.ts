// AI disclosure: this file was written with the help of Claude (Anthropic). Claude transcripts can
// be provided if necessary.
import { mock } from 'jest-mock-extended';
import Player from '../lib/Player';
import { createPlayerForTesting } from '../TestUtils';
import { FileOffer, TownEmitter } from '../types/CoveyTownSocket';
import FileOfferManager, {
  OFFER_ALREADY_PENDING_MESSAGE,
  OFFER_EXPIRED_MESSAGE,
  OFFER_FILE_NOT_FOUND_MESSAGE,
  OFFER_FILE_NOT_OWNED_MESSAGE,
  OFFER_INVALID_LINK_MESSAGE,
  OFFER_INVALID_FILE_NAME_MESSAGE,
  OFFER_NOT_FOUND_MESSAGE,
  OFFER_INVALID_RESPONSE_MESSAGE,
  OFFER_NOT_PENDING_MESSAGE,
  OFFER_NOT_RECIPIENT_MESSAGE,
  OFFER_NOT_SENDER_MESSAGE,
  OFFER_RECIPIENT_NOT_FOUND_MESSAGE,
  OFFER_RECIPIENT_NOT_NEARBY_MESSAGE,
  OFFER_TO_SELF_MESSAGE,
  OFFER_TTL_MS,
} from './FileOfferManager';

describe('FileOfferManager', () => {
  let sender: Player;
  let recipient: Player;
  let bystander: Player;
  let players: Player[];
  let nearby: boolean;
  let notify: jest.Mock;
  let files: Record<string, { uploaderID: string; name: string; mimeType: string; size: number }>;
  let manager: FileOfferManager;

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['performance'] });
    sender = new Player('sender', mock<TownEmitter>());
    recipient = new Player('recipient', mock<TownEmitter>());
    bystander = createPlayerForTesting();
    players = [sender, recipient, bystander];
    nearby = true;
    notify = jest.fn();
    files = {
      f1: { uploaderID: sender.id, name: 'real.pdf', mimeType: 'application/pdf', size: 42 },
      f2: { uploaderID: recipient.id, name: 'theirs.txt', mimeType: 'text/plain', size: 1 },
    };
    manager = new FileOfferManager({
      getPlayer: id => players.find(p => p.id === id),
      areNearby: () => nearby,
      getFile: fileID => files[fileID],
      notifyPlayer: notify,
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  describe('createOffer', () => {
    it('creates a pending offer that expires after the TTL', () => {
      const offer = manager.createOffer(sender, recipient.id, '  notes.pdf ');
      expect(offer).toMatchObject({
        senderID: sender.id,
        recipientID: recipient.id,
        fileName: 'notes.pdf',
        status: 'pending',
      });
      expect(offer.expiresAt - offer.createdAt).toBe(OFFER_TTL_MS);
      expect(manager.getOffer(offer.id)).toEqual(offer);
    });
    it('notifies only the recipient, with fileOfferReceived', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify).toHaveBeenCalledWith(recipient.id, 'fileOfferReceived', offer);
    });
    it.each([
      ['an unknown recipient', () => 'nobody', OFFER_RECIPIENT_NOT_FOUND_MESSAGE],
      ['the sender as recipient', () => sender.id, OFFER_TO_SELF_MESSAGE],
    ])('rejects %s', (_label, getID, message) => {
      expect(() => manager.createOffer(sender, getID(), 'a.txt')).toThrow(message);
    });
    it('rejects a blank file name', () => {
      expect(() => manager.createOffer(sender, recipient.id, '   ')).toThrow(
        OFFER_INVALID_FILE_NAME_MESSAGE,
      );
    });
    it('fills name, type and size from the file store instead of the client', () => {
      const offer = manager.createOffer(sender, recipient.id, 'fake.exe', {
        fileID: 'f1',
        mimeType: 'text/evil',
        size: 1,
      });
      expect(offer).toMatchObject({
        fileID: 'f1',
        fileName: 'real.pdf',
        mimeType: 'application/pdf',
        size: 42,
      });
    });
    it('rejects an unknown file', () => {
      expect(() => manager.createOffer(sender, recipient.id, 'a', { fileID: 'nope' })).toThrow(
        OFFER_FILE_NOT_FOUND_MESSAGE,
      );
    });
    it('rejects a file owned by another player', () => {
      expect(() => manager.createOffer(sender, recipient.id, 'a', { fileID: 'f2' })).toThrow(
        OFFER_FILE_NOT_OWNED_MESSAGE,
      );
      expect(notify).not.toHaveBeenCalled();
    });
    it('accepts http and https links and trims them', () => {
      expect(
        manager.createOffer(sender, recipient.id, 'site', { link: ' https://example.com/a ' }).link,
      ).toBe('https://example.com/a');
      const other = manager.createOffer(sender, bystander.id, 'site', { link: 'http://x.org' });
      expect(other.link).toBe('http://x.org');
    });
    it.each(['ftp://example.com', 'file:///etc/passwd', 'example.com', ''])(
      'rejects the link %p',
      link => {
        expect(() => manager.createOffer(sender, recipient.id, 'site', { link })).toThrow(
          OFFER_INVALID_LINK_MESSAGE,
        );
      },
    );
    it('rejects a recipient who is not nearby', () => {
      nearby = false;
      expect(() => manager.createOffer(sender, recipient.id, 'a.txt')).toThrow(
        OFFER_RECIPIENT_NOT_NEARBY_MESSAGE,
      );
      expect(notify).not.toHaveBeenCalled();
    });
    it('Rejects a second pending offer and allows one after it resolves', () => {
      const first = manager.createOffer(sender, recipient.id, 'a.txt');
      expect(() => manager.createOffer(sender, recipient.id, 'b.txt')).toThrow(
        OFFER_ALREADY_PENDING_MESSAGE,
      );
      expect(() => manager.createOffer(recipient, sender.id, 'c.txt')).toThrow(
        OFFER_ALREADY_PENDING_MESSAGE,
      );
      manager.cancelOffer(sender, first.id);
      expect(manager.createOffer(sender, recipient.id, 'b.txt').status).toBe('pending');
    });
  });

  describe('status change notifications', () => {
    const notifiedIDs = () => notify.mock.calls.map(c => c[0]);

    it.each([
      ['accepted', (o: FileOffer) => manager.respondToOffer(recipient, o.id, 'accepted')],
      ['declined', (o: FileOffer) => manager.respondToOffer(recipient, o.id, 'declined')],
      ['canceled', (o: FileOffer) => manager.cancelOffer(sender, o.id)],
      ['expired', () => jest.advanceTimersByTime(OFFER_TTL_MS)],
    ])('tells both the sender and the recipient when an offer is %s', (status, act) => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      notify.mockClear();
      act(offer);
      expect(notify).toHaveBeenCalledTimes(2);
      expect(notifiedIDs()).toEqual(expect.arrayContaining([sender.id, recipient.id]));
      notify.mock.calls.forEach(call => {
        expect(call[1]).toBe('fileOfferUpdated');
        expect(call[2]).toMatchObject({ id: offer.id, status });
      });
    });
    it('never notifies a third player', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      manager.cancelOffer(sender, offer.id);
      expect(notifiedIDs()).not.toContain(bystander.id);
    });
    it('does not notify again for an offer that is already final', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      manager.respondToOffer(recipient, offer.id, 'declined');
      notify.mockClear();
      expect(() => manager.cancelOffer(sender, offer.id)).toThrow();
      jest.advanceTimersByTime(OFFER_TTL_MS * 2);
      expect(notify).not.toHaveBeenCalled();
    });
    it('sends no update when a request is rejected', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      notify.mockClear();
      expect(() => manager.respondToOffer(sender, offer.id, 'accepted')).toThrow();
      expect(() => manager.cancelOffer(recipient, offer.id)).toThrow();
      expect(notify).not.toHaveBeenCalled();
    });
  });

  describe('respondToOffer', () => {
    let offer: FileOffer;
    beforeEach(() => {
      offer = manager.createOffer(sender, recipient.id, 'a.txt');
      notify.mockClear();
    });
    it.each(['accepted', 'declined'] as const)('lets the recipient set the offer to %s', status => {
      expect(manager.respondToOffer(recipient, offer.id, status).status).toBe(status);
      expect(manager.getOffer(offer.id)?.status).toBe(status);
    });
    it('rejects anyone other than the recipient', () => {
      expect(() => manager.respondToOffer(sender, offer.id, 'accepted')).toThrow(
        OFFER_NOT_RECIPIENT_MESSAGE,
      );
      expect(() => manager.respondToOffer(bystander, offer.id, 'accepted')).toThrow(
        OFFER_NOT_RECIPIENT_MESSAGE,
      );
      expect(manager.getOffer(offer.id)?.status).toBe('pending');
    });
    it('rejects an unknown offer', () => {
      expect(() => manager.respondToOffer(recipient, 'nope', 'accepted')).toThrow(
        OFFER_NOT_FOUND_MESSAGE,
      );
    });
    it('rejects a response that is neither accepted nor declined', () => {
      expect(() =>
        manager.respondToOffer(recipient, offer.id, 'maybe' as unknown as 'accepted'),
      ).toThrow(OFFER_INVALID_RESPONSE_MESSAGE);
      expect(manager.getOffer(offer.id)?.status).toBe('pending');
    });
    it('rejects a second response, leaving the first result in place', () => {
      manager.respondToOffer(recipient, offer.id, 'declined');
      expect(() => manager.respondToOffer(recipient, offer.id, 'accepted')).toThrow(
        OFFER_NOT_PENDING_MESSAGE,
      );
      expect(manager.getOffer(offer.id)?.status).toBe('declined');
    });
    it('stops the expiry timer once resolved', () => {
      manager.respondToOffer(recipient, offer.id, 'accepted');
      jest.advanceTimersByTime(OFFER_TTL_MS * 2);
      expect(manager.getOffer(offer.id)?.status).toBe('accepted');
      expect(notify).toHaveBeenCalledTimes(2); // only the accept notifications, no expiry
    });
  });

  describe('cancelOffer', () => {
    let offer: FileOffer;
    beforeEach(() => {
      offer = manager.createOffer(sender, recipient.id, 'a.txt');
      notify.mockClear();
    });
    it('lets the sender cancel', () => {
      expect(manager.cancelOffer(sender, offer.id).status).toBe('canceled');
      expect(manager.getOffer(offer.id)?.status).toBe('canceled');
    });
    it('rejects anyone other than the sender', () => {
      expect(() => manager.cancelOffer(recipient, offer.id)).toThrow(OFFER_NOT_SENDER_MESSAGE);
      expect(manager.getOffer(offer.id)?.status).toBe('pending');
    });
    it('cannot cancel an offer that was already accepted', () => {
      manager.respondToOffer(recipient, offer.id, 'accepted');
      expect(() => manager.cancelOffer(sender, offer.id)).toThrow(OFFER_NOT_PENDING_MESSAGE);
    });
  });

  describe('expiry', () => {
    it('expires a pending offer after the TTL', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      jest.advanceTimersByTime(OFFER_TTL_MS - 1);
      expect(manager.getOffer(offer.id)?.status).toBe('pending');
      jest.advanceTimersByTime(1);
      expect(manager.getOffer(offer.id)?.status).toBe('expired');
    });
    it('refuses to accept an offer past its expiry even if the timer has not fired', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      jest.setSystemTime(Date.now() + OFFER_TTL_MS + 1);
      expect(() => manager.respondToOffer(recipient, offer.id, 'accepted')).toThrow(
        OFFER_EXPIRED_MESSAGE,
      );
      expect(manager.getOffer(offer.id)?.status).toBe('expired');
    });
    it('does not expire a canceled offer or notify twice', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      manager.cancelOffer(sender, offer.id);
      notify.mockClear();
      jest.advanceTimersByTime(OFFER_TTL_MS * 2);
      expect(manager.getOffer(offer.id)?.status).toBe('canceled');
      expect(notify).not.toHaveBeenCalled();
    });
  });

  describe('one pending offer per pair', () => {
    it('blocks the reverse direction while an offer is pending', () => {
      manager.createOffer(sender, recipient.id, 'a.txt');
      expect(() => manager.createOffer(recipient, sender.id, 'b.txt')).toThrow(
        OFFER_ALREADY_PENDING_MESSAGE,
      );
    });
    it('allows the reverse direction once the first offer is resolved', () => {
      const first = manager.createOffer(sender, recipient.id, 'a.txt');
      manager.respondToOffer(recipient, first.id, 'declined');
      expect(manager.createOffer(recipient, sender.id, 'b.txt').status).toBe('pending');
    });
    it('allows offers to different players at the same time', () => {
      manager.createOffer(sender, recipient.id, 'a.txt');
      expect(manager.createOffer(sender, bystander.id, 'b.txt').status).toBe('pending');
    });
  });

  describe('cancelOffersOutOfRange', () => {
    it('cancels a pending offer and notifies both players when they are no longer nearby', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      notify.mockClear();
      nearby = false;
      manager.cancelOffersOutOfRange(recipient.id);
      expect(manager.getOffer(offer.id)?.status).toBe('canceled');
      expect(notify).toHaveBeenCalledTimes(2);
      expect(notify.mock.calls.map(c => c[0])).toEqual(
        expect.arrayContaining([sender.id, recipient.id]),
      );
    });
    it('works whether the sender or the recipient moved', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      nearby = false;
      manager.cancelOffersOutOfRange(sender.id);
      expect(manager.getOffer(offer.id)?.status).toBe('canceled');
    });
    it('leaves the offer pending while the players are still in range', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      notify.mockClear();
      manager.cancelOffersOutOfRange(sender.id);
      expect(manager.getOffer(offer.id)?.status).toBe('pending');
      expect(notify).not.toHaveBeenCalled();
    });
    it('ignores offers that do not involve the moved player', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      nearby = false;
      manager.cancelOffersOutOfRange(bystander.id);
      expect(manager.getOffer(offer.id)?.status).toBe('pending');
    });
    it('ignores offers that are already final, and stops the expiry timer', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      manager.respondToOffer(recipient, offer.id, 'accepted');
      notify.mockClear();
      nearby = false;
      manager.cancelOffersOutOfRange(sender.id);
      expect(manager.getOffer(offer.id)?.status).toBe('accepted');
      expect(notify).not.toHaveBeenCalled();
    });
    it('does not expire an offer that was canceled for range', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      nearby = false;
      manager.cancelOffersOutOfRange(sender.id);
      notify.mockClear();
      jest.advanceTimersByTime(OFFER_TTL_MS * 2);
      expect(manager.getOffer(offer.id)?.status).toBe('canceled');
      expect(notify).not.toHaveBeenCalled();
    });
  });

  describe('cancelOffersFor', () => {
    it('cancels and notifies only the recipient when the sender leaves', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      notify.mockClear();
      manager.cancelOffersFor(sender.id);
      expect(manager.getOffer(offer.id)?.status).toBe('canceled');
      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify).toHaveBeenCalledWith(
        recipient.id,
        'fileOfferUpdated',
        expect.objectContaining({ status: 'canceled' }),
      );
    });
    it('cancels and notifies only the sender when the recipient leaves', () => {
      const offer = manager.createOffer(sender, recipient.id, 'a.txt');
      notify.mockClear();
      manager.cancelOffersFor(recipient.id);
      expect(manager.getOffer(offer.id)?.status).toBe('canceled');
      expect(notify).toHaveBeenCalledTimes(1);
      expect(notify).toHaveBeenCalledWith(
        sender.id,
        'fileOfferUpdated',
        expect.objectContaining({ status: 'canceled' }),
      );
    });
    it('leaves resolved and unrelated offers alone', () => {
      const accepted = manager.createOffer(sender, recipient.id, 'a.txt');
      manager.respondToOffer(recipient, accepted.id, 'accepted');
      const unrelated = manager.createOffer(recipient, bystander.id, 'b.txt');
      manager.cancelOffersFor(sender.id);
      expect(manager.getOffer(accepted.id)?.status).toBe('accepted');
      expect(manager.getOffer(unrelated.id)?.status).toBe('pending');
    });
  });
});
