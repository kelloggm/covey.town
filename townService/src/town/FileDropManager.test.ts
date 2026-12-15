// AI disclosure: this file was written with the help of Claude (Anthropic). Claude transcripts can
// be provided if necessary.
import { mock } from 'jest-mock-extended';
import Player from '../lib/Player';
import { SharedFile, TownEmitter } from '../types/CoveyTownSocket';
import FileDropManager, {
  DROP_FILE_ALREADY_DROPPED_MESSAGE,
  DROP_FILE_IN_OFFER_MESSAGE,
  DROP_FILE_NOT_FOUND_MESSAGE,
  DROP_FILE_NOT_OWNED_MESSAGE,
  DROP_LIMIT_MESSAGE,
  DROP_NOT_FOUND_MESSAGE,
  DROP_TOO_FAR_MESSAGE,
  DROP_TOWN_LIMIT_MESSAGE,
  MAX_DROPS_PER_PLAYER,
  MAX_DROPS_PER_TOWN,
  PICKUP_RADIUS_PX,
} from './FileDropManager';

describe('FileDropManager', () => {
  let owner: Player;
  let other: Player;
  let files: Record<string, SharedFile>;
  let pendingOffer: boolean;
  let notifyDropped: jest.Mock;
  let notifyRemoved: jest.Mock;
  let manager: FileDropManager;

  const makeFile = (id: string, uploaderID: string): SharedFile => ({
    id,
    fileName: `${id}.pdf`,
    mimeType: 'application/pdf',
    size: 10,
    uploaderID,
    createdAt: 0,
  });

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['performance'] });
    owner = new Player('owner', mock<TownEmitter>());
    other = new Player('other', mock<TownEmitter>());
    owner.location = { x: 100, y: 200, rotation: 'front', moving: false };
    other.location = { x: 100, y: 200, rotation: 'front', moving: false };
    files = {
      f1: makeFile('f1', owner.id),
      f2: makeFile('f2', owner.id),
      f3: makeFile('f3', owner.id),
      f4: makeFile('f4', owner.id),
      g1: makeFile('g1', other.id),
    };
    pendingOffer = false;
    notifyDropped = jest.fn();
    notifyRemoved = jest.fn();
    manager = new FileDropManager({
      getFile: id => files[id],
      hasPendingOffer: () => pendingOffer,
      notifyDropped,
      notifyRemoved,
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  describe('dropLink', () => {
    it('places a normalized link and lets only one in-range player collect it', () => {
      const drop = manager.dropLink(owner, ' https://example.com ', ' Resources ');
      expect(drop).toMatchObject({ link: 'https://example.com/', label: 'Resources' });
      expect(notifyDropped).toHaveBeenCalledWith(drop);
      expect(manager.pickUp(owner, drop.id)).toEqual({ drop });
      expect(() => manager.pickUp(owner, drop.id)).toThrow(DROP_NOT_FOUND_MESSAGE);
    });

    it('rejects unsupported schemes and counts links toward the file drop limit', () => {
      expect(() => manager.dropLink(owner, 'file:///tmp/test')).toThrow('HTTP');
      manager.dropFile(owner, 'f1');
      manager.dropLink(owner, 'https://example.com');
      manager.dropLink(owner, 'https://example.org');
      expect(() => manager.dropLink(owner, 'https://example.net')).toThrow(DROP_LIMIT_MESSAGE);
    });
  });

  describe('deleteDrop', () => {
    it('only lets the owner remove a drop and prevents a subsequent pickup', () => {
      const drop = manager.dropFile(owner, 'f1');
      expect(() => manager.deleteDrop(other, drop.id)).toThrow('only delete your own drops');
      expect(manager.getDrops()).toEqual([drop]);
      expect(manager.deleteDrop(owner, drop.id)).toEqual(drop);
      expect(notifyRemoved).toHaveBeenCalledTimes(1);
      expect(notifyRemoved).toHaveBeenCalledWith({ dropID: drop.id, reason: 'deleted' });
      expect(() => manager.pickUp(owner, drop.id)).toThrow(DROP_NOT_FOUND_MESSAGE);
    });

    it('rejects deletion after a successful pickup', () => {
      const drop = manager.dropFile(owner, 'f1');
      manager.pickUp(owner, drop.id);
      expect(() => manager.deleteDrop(owner, drop.id)).toThrow(DROP_NOT_FOUND_MESSAGE);
      expect(notifyRemoved).toHaveBeenCalledTimes(1);
    });
  });

  describe('dropFile', () => {
    it('puts the file at the owner location and tells the town', () => {
      const drop = manager.dropFile(owner, 'f1');
      expect(drop).toMatchObject({
        fileID: 'f1',
        fileName: 'f1.pdf',
        ownerID: owner.id,
        ownerName: 'owner',
        x: 100,
        y: 200,
      });
      expect(notifyDropped).toHaveBeenCalledWith(drop);
      expect(manager.getDrops()).toEqual([drop]);
      expect(manager.isFileDropped('f1')).toBe(true);
    });
    it('trims a custom label and preserves the original file name', () => {
      expect(manager.dropFile(owner, 'f1', '  Read me  ')).toMatchObject({
        label: 'Read me',
        fileName: 'f1.pdf',
      });
      expect(() => manager.dropFile(owner, 'f2', 'a'.repeat(41))).toThrow('single-line label');
      expect(manager.getDrops()).toHaveLength(1);
    });

    it('rejects unknown files, other players files and non-string IDs', () => {
      expect(() => manager.dropFile(owner, 'nope')).toThrow(DROP_FILE_NOT_FOUND_MESSAGE);
      expect(() => manager.dropFile(owner, undefined as unknown as string)).toThrow(
        DROP_FILE_NOT_FOUND_MESSAGE,
      );
      expect(() => manager.dropFile(owner, 'g1')).toThrow(DROP_FILE_NOT_OWNED_MESSAGE);
      expect(notifyDropped).not.toHaveBeenCalled();
    });
    it('allows three drops per player at a time', () => {
      expect(MAX_DROPS_PER_PLAYER).toBe(3);
      manager.dropFile(owner, 'f1');
      manager.dropFile(owner, 'f2');
      manager.dropFile(owner, 'f3');
      expect(() => manager.dropFile(owner, 'f4')).toThrow(DROP_LIMIT_MESSAGE);
      manager.dropFile(other, 'g1');
    });
    it('allows a new drop after one was picked up', () => {
      const first = manager.dropFile(owner, 'f1');
      manager.dropFile(owner, 'f2');
      manager.dropFile(owner, 'f3');
      manager.pickUp(owner, first.id);
      manager.dropFile(owner, 'f4');
      expect(manager.getDrops()).toHaveLength(3);
    });
    it('rejects a file that is already on the ground', () => {
      manager.dropFile(owner, 'f1');
      expect(() => manager.dropFile(owner, 'f1')).toThrow(DROP_FILE_ALREADY_DROPPED_MESSAGE);
      // Another player cannot drop it either, because it is not theirs
      expect(() => manager.dropFile(other, 'f1')).toThrow(DROP_FILE_NOT_OWNED_MESSAGE);
    });
    it('rejects a file that is part of a pending offer', () => {
      pendingOffer = true;
      expect(() => manager.dropFile(owner, 'f1')).toThrow(DROP_FILE_IN_OFFER_MESSAGE);
    });
    it('limits the number of drops in a town to 50', () => {
      expect(MAX_DROPS_PER_TOWN).toBe(50);
      for (let i = 0; i < MAX_DROPS_PER_TOWN; i += 1) {
        const p = new Player(`p${i}`, mock<TownEmitter>());
        files[`x${i}`] = makeFile(`x${i}`, p.id);
        manager.dropFile(p, `x${i}`);
      }
      expect(() => manager.dropFile(owner, 'f1')).toThrow(DROP_TOWN_LIMIT_MESSAGE);
    });
  });

  describe('pickUp', () => {
    it('lets another nearby player take the file, which leaves the ground', () => {
      const drop = manager.dropFile(owner, 'f1');
      const result = manager.pickUp(other, drop.id);
      expect(result.drop).toEqual(drop);
      expect(result.file).toEqual(files.f1);
      expect(manager.getDrops()).toEqual([]);
      expect(manager.hasPickedUp(other.id, 'f1')).toBe(true);
      expect(manager.hasPickedUp(owner.id, 'f1')).toBe(false);
      expect(notifyRemoved).toHaveBeenCalledWith({
        dropID: drop.id,
        reason: 'picked_up',
        pickedUpByID: other.id,
        pickedUpByName: 'other',
      });
    });
    it('lets the owner pick their own file back up', () => {
      const drop = manager.dropFile(owner, 'f1');
      expect(manager.pickUp(owner, drop.id).file).toEqual(files.f1);
      expect(manager.getDrops()).toEqual([]);
    });
    it('only works within the pickup radius of one tile, inclusive', () => {
      expect(PICKUP_RADIUS_PX).toBe(32);
      const drop = manager.dropFile(owner, 'f1');
      other.location.x = 100 + PICKUP_RADIUS_PX + 1;
      expect(() => manager.pickUp(other, drop.id)).toThrow(DROP_TOO_FAR_MESSAGE);
      expect(() => manager.pickUp(owner, drop.id)).not.toThrow();
      const second = manager.dropFile(other, 'g1');
      owner.location = { ...owner.location, x: second.x + PICKUP_RADIUS_PX, y: second.y };
      expect(() => manager.pickUp(owner, second.id)).not.toThrow();
    });
    it('applies the proximity check to the owner too', () => {
      const drop = manager.dropFile(owner, 'f1');
      owner.location.y = 200 + PICKUP_RADIUS_PX + 5;
      expect(() => manager.pickUp(owner, drop.id)).toThrow(DROP_TOO_FAR_MESSAGE);
      expect(manager.getDrops()).toHaveLength(1);
    });
    it('rejects unknown drops and drops that were already picked up', () => {
      const drop = manager.dropFile(owner, 'f1');
      manager.pickUp(other, drop.id);
      expect(() => manager.pickUp(owner, drop.id)).toThrow(DROP_NOT_FOUND_MESSAGE);
      expect(() => manager.pickUp(owner, 'nope')).toThrow(DROP_NOT_FOUND_MESSAGE);
    });
    it('removes the drop if the stored file has disappeared', () => {
      const drop = manager.dropFile(owner, 'f1');
      delete files.f1;
      expect(() => manager.pickUp(other, drop.id)).toThrow(DROP_NOT_FOUND_MESSAGE);
      expect(manager.getDrops()).toEqual([]);
      expect(notifyRemoved).toHaveBeenCalledWith({ dropID: drop.id, reason: 'unavailable' });
    });
  });

  describe('no time limit', () => {
    it('keeps a drop on the ground until someone picks it up', () => {
      const drop = manager.dropFile(owner, 'f1');
      jest.advanceTimersByTime(24 * 60 * 60 * 1000);
      expect(manager.getDrops()).toEqual([drop]);
      expect(notifyRemoved).not.toHaveBeenCalled();
      expect(() => manager.pickUp(other, drop.id)).not.toThrow();
    });
  });
});
