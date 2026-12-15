// AI-assistance disclaimer: Bulletin-board integration developed with OpenAI Codex assistance.
// AI disclosure: this file was written with the help of Claude (Anthropic). Claude transcripts can
// be provided if necessary.
import { nanoid } from 'nanoid';
import FILE_ATTACHED_TO_BOARD_MESSAGE from './fileSharingMessages';
import InvalidParametersError from '../lib/InvalidParametersError';
import Player from '../lib/Player';
import {
  DropLocation,
  DroppedFile,
  DroppedItem,
  DroppedLink,
  DroppedFileID,
  FileDropRemoval,
  FileID,
  PlayerID,
  PlayerLocation,
  SharedFile,
} from '../types/CoveyTownSocket';

/** How many files one player may have on the ground at once */
export const MAX_DROPS_PER_PLAYER = 3;
/** How many files may lie on the ground in one town, so the map cannot be flooded */
export const MAX_DROPS_PER_TOWN = 50;
/** Maximum distance in tiles for collecting a drop. */
export const PICKUP_RADIUS_TILES = 1;
/** Matches the width and height of one map tile, in pixels */
const TILE_SIZE_PX = 32;
export const PICKUP_RADIUS_PX = PICKUP_RADIUS_TILES * TILE_SIZE_PX;

export const DROP_FILE_NOT_FOUND_MESSAGE = 'No such file';
export const DROP_FILE_NOT_OWNED_MESSAGE = 'You can only drop your own files';
export const DROP_FILE_ALREADY_DROPPED_MESSAGE = 'That file is already on the ground';
export const DROP_FILE_IN_OFFER_MESSAGE = 'That file is part of a pending offer';
export const DROP_LIMIT_MESSAGE = `You can have at most ${MAX_DROPS_PER_PLAYER} active drops.`;
export const DROP_TOWN_LIMIT_MESSAGE = 'There are too many files on the ground in this town';
export const DROP_NOT_FOUND_MESSAGE = 'That file is no longer on the ground';
export const DROP_TOO_FAR_MESSAGE = 'You are too far away to pick that up';

/** What the manager needs from the town; keeps it independent of sockets and the Town class */
export interface FileDropManagerDeps {
  /** Looks up a stored file in this town */
  getFile: (fileID: FileID) => SharedFile | undefined;
  /** True if a pending offer still needs the file, so it cannot also be dropped */
  hasPendingOffer: (fileID: FileID) => boolean;
  /** True while a bulletin-board post owns the attachment. */
  isFilePosted?: (fileID: FileID) => boolean;
  /** Validates the drop location against the town map and throws if blocked. */
  validateLocation?: (location: PlayerLocation) => void;
  /** Tell the whole town that a file was dropped */
  notifyDropped: (drop: DroppedItem) => void;
  /** Tell the whole town that a file left the ground */
  notifyRemoved: (removal: FileDropRemoval) => void;
}

/**
 * Tracks the files lying on the ground in one town:
 *
 *   drop     -> the file appears at the owner's location and the town is told
 *   pick up  -> any player within PICKUP_RADIUS_PX (the owner included) may take it; it moves to
 *               that player's file storage and leaves the ground
 *
 * A drop has no time limit: it stays on the ground until someone picks it up or the town closes,
 * even if its owner leaves. Stored files left behind are cleaned up when the town closes, and by
 * the storage bucket's own expiry rule.
 *
 * Each player may have MAX_DROPS_PER_PLAYER files on the ground, and the town at most
 * MAX_DROPS_PER_TOWN. The manager also remembers which players picked up which file, because that
 * is what lets them download it later.
 */
export default class FileDropManager {
  private _drops = new Map<DroppedFileID, DroppedItem>();

  /** The files each player has picked up, by player ID */
  private _pickedUp = new Map<PlayerID, Set<FileID>>();

  private _deps: FileDropManagerDeps;

  constructor(deps: FileDropManagerDeps) {
    this._deps = deps;
  }

  /** Copies of every file on the ground, oldest first */
  public getDrops(): DroppedItem[] {
    return [...this._drops.values()].map(drop => ({ ...drop }));
  }

  /** True if the file is on the ground right now */
  public isFileDropped(fileID: FileID): boolean {
    return [...this._drops.values()].some(drop => 'fileID' in drop && drop.fileID === fileID);
  }

  /** True if the player picked this file up, which lets them download it */
  public hasPickedUp(playerID: PlayerID, fileID: FileID): boolean {
    return this._pickedUp.get(playerID)?.has(fileID) ?? false;
  }

  /**
   * Puts one of the player's stored files on the ground where they are standing, and tells the
   * town.
   * @throws InvalidParametersError if the file is unknown, not the player's, already on the ground
   * or part of a pending offer, if a drop limit has been reached, or if the location is blocked
   */
  public dropFile(owner: Player, fileID: FileID, label?: string): DroppedFile {
    const file = typeof fileID === 'string' ? this._deps.getFile(fileID) : undefined;
    if (!file) {
      throw new InvalidParametersError(DROP_FILE_NOT_FOUND_MESSAGE);
    }
    if (file.uploaderID !== owner.id) {
      throw new InvalidParametersError(DROP_FILE_NOT_OWNED_MESSAGE);
    }
    if (this._deps.isFilePosted?.(fileID)) {
      throw new InvalidParametersError(FILE_ATTACHED_TO_BOARD_MESSAGE);
    }
    if (this.isFileDropped(fileID)) {
      throw new InvalidParametersError(DROP_FILE_ALREADY_DROPPED_MESSAGE);
    }
    if (this._deps.hasPendingOffer(fileID)) {
      throw new InvalidParametersError(DROP_FILE_IN_OFFER_MESSAGE);
    }
    return this._placeDrop({
      ...this._dropLocation(owner, label),
      fileID,
      fileName: file.fileName,
      mimeType: file.mimeType,
      size: file.size,
    });
  }

  /** Places a validated HTTP(S) link using the same location and count limits as files. */
  public dropLink(owner: Player, link: string, label?: string): DroppedLink {
    let url: URL;
    try {
      url = new URL(link.trim());
    } catch {
      throw new InvalidParametersError('Enter a complete http:// or https:// link');
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.href.length > 2048) {
      throw new InvalidParametersError('Use an HTTP or HTTPS link of up to 2048 characters');
    }
    return this._placeDrop({ ...this._dropLocation(owner, label), link: url.href });
  }

  private _dropLocation(owner: Player, label?: string): DropLocation {
    if (
      label !== undefined &&
      (typeof label !== 'string' || /[\r\n]/.test(label) || label.trim().length > 40)
    ) {
      throw new InvalidParametersError('Use a single-line label of up to 40 characters');
    }
    const displayLabel = label?.trim();
    const ownedDrops = [...this._drops.values()].filter(drop => drop.ownerID === owner.id);
    if (ownedDrops.length >= MAX_DROPS_PER_PLAYER) {
      throw new InvalidParametersError(DROP_LIMIT_MESSAGE);
    }
    if (this._drops.size >= MAX_DROPS_PER_TOWN) {
      throw new InvalidParametersError(DROP_TOWN_LIMIT_MESSAGE);
    }
    this._deps.validateLocation?.(owner.location);

    return {
      id: nanoid(),
      ...(displayLabel ? { label: displayLabel } : {}),
      ownerID: owner.id,
      ownerName: owner.userName,
      x: owner.location.x,
      y: owner.location.y,
      droppedAt: Date.now(),
    };
  }

  private _placeDrop<Item extends DroppedItem>(drop: Item): Item {
    this._drops.set(drop.id, drop);
    this._deps.notifyDropped({ ...drop });
    return { ...drop };
  }

  /**
   * Lets a player take a file off the ground. The owner may pick their own file back up. Either way
   * the player must be standing within PICKUP_RADIUS_PX of it. The town is told it is gone.
   * @returns the drop, and the stored file that is now in the player's file storage
   * @throws InvalidParametersError if the file is no longer on the ground, or the player is too far
   */
  public pickUp(
    player: Player,
    dropID: DroppedFileID,
  ): { drop: DroppedFile; file: SharedFile } | { drop: DroppedLink; file?: never } {
    const drop = this._drops.get(dropID);
    if (!drop) {
      throw new InvalidParametersError(DROP_NOT_FOUND_MESSAGE);
    }
    if (!this.isWithinPickupRange(player, drop)) {
      throw new InvalidParametersError(DROP_TOO_FAR_MESSAGE);
    }
    if ('link' in drop) {
      this._removePickedUpDrop(player, dropID);
      return { drop: { ...drop } };
    }
    const file = this._deps.getFile(drop.fileID);
    if (!file) {
      // The stored file vanished (for example the town's files were cleared)
      this._drops.delete(dropID);
      this._deps.notifyRemoved({ dropID, reason: 'unavailable' });
      throw new InvalidParametersError(DROP_NOT_FOUND_MESSAGE);
    }

    let files = this._pickedUp.get(player.id);
    if (!files) {
      files = new Set();
      this._pickedUp.set(player.id, files);
    }
    files.add(drop.fileID);
    this._removePickedUpDrop(player, dropID);
    return { drop: { ...drop }, file };
  }

  private _removePickedUpDrop(player: Player, dropID: DroppedFileID): void {
    this._drops.delete(dropID);
    this._deps.notifyRemoved({
      dropID,
      reason: 'picked_up',
      pickedUpByID: player.id,
      pickedUpByName: player.userName,
    });
  }

  /**
   * Removes a drop owned by the requester and tells the town that it is gone.
   * @returns The removed drop.
   */
  public deleteDrop(owner: Player, dropID: DroppedFileID): DroppedItem {
    const drop = this._drops.get(dropID);
    if (!drop) {
      throw new InvalidParametersError(DROP_NOT_FOUND_MESSAGE);
    }
    if (drop.ownerID !== owner.id) {
      throw new InvalidParametersError('You can only delete your own drops');
    }
    this._drops.delete(dropID);
    this._deps.notifyRemoved({ dropID, reason: 'deleted' });
    return drop;
  }

  /** Whether a player is close enough to a dropped file to pick it up */
  public isWithinPickupRange(player: Player, drop: Pick<DroppedFile, 'x' | 'y'>): boolean {
    return Math.hypot(player.location.x - drop.x, player.location.y - drop.y) <= PICKUP_RADIUS_PX;
  }
}
