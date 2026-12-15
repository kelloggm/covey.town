// AI-assistance disclaimer: Bulletin-board integration developed with OpenAI Codex assistance.
// AI disclosure: this file was written with the help of Claude (Anthropic). Claude transcripts can
// be provided if necessary.
import { nanoid } from 'nanoid';
import FILE_ATTACHED_TO_BOARD_MESSAGE from './fileSharingMessages';
import InvalidParametersError from '../lib/InvalidParametersError';
import Player from '../lib/Player';
import {
  CreateFileOfferRequest,
  FileID,
  FileOffer,
  FileOfferID,
  PlayerID,
} from '../types/CoveyTownSocket';

export const OFFER_TTL_MS = 60 * 1000;

export const OFFER_RECIPIENT_NOT_FOUND_MESSAGE = 'Recipient is not in this town';
export const OFFER_TO_SELF_MESSAGE = 'Cannot send an offer to yourself';
export const OFFER_RECIPIENT_NOT_NEARBY_MESSAGE = 'Recipient is not nearby';
export const OFFER_INVALID_FILE_NAME_MESSAGE = 'A file name is required';
export const OFFER_FILE_NOT_FOUND_MESSAGE = 'No such file';
export const OFFER_FILE_NOT_OWNED_MESSAGE = 'You can only offer your own files';
export const OFFER_FILE_DROPPED_MESSAGE = 'That file is on the ground, so it cannot be offered';
export const OFFER_INVALID_LINK_MESSAGE = 'Links must start with http:// or https://';
export const OFFER_ALREADY_PENDING_MESSAGE =
  'There is already a pending offer between you and this player';
export const OFFER_INVALID_RESPONSE_MESSAGE = 'Response must be accepted or declined';
export const OFFER_NOT_FOUND_MESSAGE = 'No such offer';
export const OFFER_NOT_PENDING_MESSAGE = 'Offer is no longer pending';
export const OFFER_EXPIRED_MESSAGE = 'Offer has expired';
export const OFFER_NOT_RECIPIENT_MESSAGE = 'Only the recipient can respond to this offer';
export const OFFER_NOT_SENDER_MESSAGE = 'Only the sender can cancel this offer';

/** The FileStore record fields an offer is built from */
export interface OfferableFile {
  /** Player who uploaded the stored file. */
  uploaderID: PlayerID;
  /** Original name used when describing the attachment. */
  name: string;
  /** Media type of the stored attachment. */
  mimeType: string;
  /** Size of the stored attachment in bytes. */
  size: number;
}

/** What the manager needs from the town; keeps it independent of sockets and the Town class */
export interface FileOfferManagerDeps {
  /** Finds a player who is still connected to the town. */
  getPlayer: (id: PlayerID) => Player | undefined;
  /** Checks whether the two players are within offer range. */
  areNearby: (a: Player, b: Player) => boolean;
  /** Looks up a stored file in this town; without it every file ID is treated as unknown */
  getFile?: (fileID: FileID) => OfferableFile | undefined;
  /** True if the file is lying on the ground as a drop, so it cannot also be offered */
  isFileDropped?: (fileID: FileID) => boolean;
  /** True while a bulletin-board post owns the attachment. */
  isFilePosted?: (fileID: FileID) => boolean;
  /** Remove an unaccepted file once no pending or accepted offers still need it. */
  onFileUnused?: (fileID: FileID) => void;
  /** Deliver an event to exactly one player, never broadcast */
  notifyPlayer: (
    playerID: PlayerID,
    event: 'fileOfferReceived' | 'fileOfferUpdated',
    offer: FileOffer,
  ) => void;
}

/**
 * Tracks file offers between two players and enforces their lifecycle:
 *
 *   pending -> accepted | declined   (by the recipient)
 *   pending -> canceled              (by the sender, or when either player leaves the town or
 *                                     moves out of range of the other)
 *   pending -> expired               (after OFFER_TTL_MS)
 *
 * Every state other than pending is final. A new offer is announced to the recipient only; every
 * later status change is sent to both the sender and the recipient (never broadcast to the town).
 */
export default class FileOfferManager {
  private _offers = new Map<FileOfferID, FileOffer>();

  private _timers = new Map<FileOfferID, NodeJS.Timeout>();

  private _deps: FileOfferManagerDeps;

  private _ttlMs: number;

  constructor(deps: FileOfferManagerDeps, ttlMs = OFFER_TTL_MS) {
    this._deps = deps;
    this._ttlMs = ttlMs;
  }

  /** Returns a copy of the offer, or undefined if there is none with this ID */
  public getOffer(offerID: FileOfferID): FileOffer | undefined {
    const offer = this._offers.get(offerID);
    return offer && { ...offer };
  }

  /** True if a pending offer still needs this file */
  public hasPendingOfferFor(fileID: FileID): boolean {
    return [...this._offers.values()].some(
      offer => offer.fileID === fileID && offer.status === 'pending',
    );
  }

  /** Only the intended recipient of an accepted offer may download its file. */
  public hasAcceptedFile(fileID: FileID, recipientID: PlayerID, uploaderID: PlayerID): boolean {
    return [...this._offers.values()].some(
      offer =>
        offer.fileID === fileID &&
        offer.recipientID === recipientID &&
        offer.senderID === uploaderID &&
        offer.status === 'accepted',
    );
  }

  /**
   * Creates a pending offer and notifies the recipient.
   * @throws InvalidParametersError if the recipient is missing, is the sender, is not nearby, if
   * the
   * file name is blank, the file is unknown or not the sender's, the link is not http(s), or if
   * there is already a pending offer between the two players in either
   * direction
   */
  public createOffer(
    sender: Player,
    recipientID: PlayerID,
    fileName: string,
    details: Pick<CreateFileOfferRequest, 'fileID' | 'mimeType' | 'size' | 'link'> = {},
  ): FileOffer {
    const recipient = this._deps.getPlayer(recipientID);
    if (!recipient) {
      throw new InvalidParametersError(OFFER_RECIPIENT_NOT_FOUND_MESSAGE);
    }
    if (recipient.id === sender.id) {
      throw new InvalidParametersError(OFFER_TO_SELF_MESSAGE);
    }
    const { fileID, link } = details;
    let { mimeType, size } = details;
    let name = fileName;
    if (fileID !== undefined) {
      // The store is the source of truth for the file's name, type and size, not the client
      const file = typeof fileID === 'string' ? this._deps.getFile?.(fileID) : undefined;
      if (!file) {
        throw new InvalidParametersError(OFFER_FILE_NOT_FOUND_MESSAGE);
      }
      if (file.uploaderID !== sender.id) {
        throw new InvalidParametersError(OFFER_FILE_NOT_OWNED_MESSAGE);
      }
      if (this._deps.isFileDropped?.(fileID)) {
        throw new InvalidParametersError(OFFER_FILE_DROPPED_MESSAGE);
      }
      if (this._deps.isFilePosted?.(fileID)) {
        throw new InvalidParametersError(FILE_ATTACHED_TO_BOARD_MESSAGE);
      }
      name = file.name;
      mimeType = file.mimeType;
      size = file.size;
    }
    if (typeof name !== 'string' || name.trim().length === 0) {
      throw new InvalidParametersError(OFFER_INVALID_FILE_NAME_MESSAGE);
    }
    if (link !== undefined && (typeof link !== 'string' || !/^https?:\/\//i.test(link.trim()))) {
      throw new InvalidParametersError(OFFER_INVALID_LINK_MESSAGE);
    }
    if (!this._deps.areNearby(sender, recipient)) {
      throw new InvalidParametersError(OFFER_RECIPIENT_NOT_NEARBY_MESSAGE);
    }
    const duplicate = [...this._offers.values()].some(
      o =>
        o.status === 'pending' &&
        ((o.senderID === sender.id && o.recipientID === recipient.id) ||
          (o.senderID === recipient.id && o.recipientID === sender.id)),
    );
    if (duplicate) {
      throw new InvalidParametersError(OFFER_ALREADY_PENDING_MESSAGE);
    }

    const createdAt = Date.now();
    const offer: FileOffer = {
      id: nanoid(),
      senderID: sender.id,
      recipientID: recipient.id,
      fileName: name.trim(),
      ...(fileID !== undefined && { fileID }),
      ...(typeof mimeType === 'string' && { mimeType }),
      ...(typeof size === 'number' && Number.isFinite(size) && size >= 0 && { size }),
      ...(link !== undefined && { link: link.trim() }),
      status: 'pending',
      createdAt,
      expiresAt: createdAt + this._ttlMs,
    };
    this._offers.set(offer.id, offer);
    const timer = setTimeout(() => this._finish(offer.id, 'expired'), this._ttlMs);
    timer.unref();
    this._timers.set(offer.id, timer);

    this._deps.notifyPlayer(recipient.id, 'fileOfferReceived', { ...offer });
    return { ...offer };
  }

  /**
   * Lets the recipient accept or decline a pending offer. Both players are notified.
   * @throws InvalidParametersError if the offer is unknown, not pending, expired, or the
   * responder is not its recipient
   */
  public respondToOffer(
    responder: Player,
    offerID: FileOfferID,
    response: 'accepted' | 'declined',
  ): FileOffer {
    const offer = this._requirePendingOffer(offerID);
    if (offer.recipientID !== responder.id) {
      throw new InvalidParametersError(OFFER_NOT_RECIPIENT_MESSAGE);
    }
    if (response !== 'accepted' && response !== 'declined') {
      throw new InvalidParametersError(OFFER_INVALID_RESPONSE_MESSAGE);
    }
    return this._finish(offerID, response);
  }

  /**
   * Lets the sender withdraw a pending offer. Both players are notified.
   * @throws InvalidParametersError if the offer is unknown, not pending, expired, or the
   * canceller is not its sender
   */
  public cancelOffer(canceller: Player, offerID: FileOfferID): FileOffer {
    const offer = this._requirePendingOffer(offerID);
    if (offer.senderID !== canceller.id) {
      throw new InvalidParametersError(OFFER_NOT_SENDER_MESSAGE);
    }
    return this._finish(offerID, 'canceled');
  }

  /**
   * Cancels every pending offer involving a player who has left the town. The other party is
   * notified; the player who left is not.
   */
  public cancelOffersFor(playerID: PlayerID): void {
    this._offers.forEach(offer => {
      if (
        offer.status === 'pending' &&
        (offer.senderID === playerID || offer.recipientID === playerID)
      ) {
        this._finish(offer.id, 'canceled', playerID);
      }
    });
  }

  /**
   * Cancels the pending offers involving a player who just moved, if the other party is no longer
   * nearby. Both players are notified. Call this after the player's location has been updated.
   */
  public cancelOffersOutOfRange(movedPlayerID: PlayerID): void {
    this._offers.forEach(offer => {
      if (
        offer.status !== 'pending' ||
        (offer.senderID !== movedPlayerID && offer.recipientID !== movedPlayerID)
      ) {
        return;
      }
      const sender = this._deps.getPlayer(offer.senderID);
      const recipient = this._deps.getPlayer(offer.recipientID);
      if (sender && recipient && !this._deps.areNearby(sender, recipient)) {
        this._finish(offer.id, 'canceled');
      }
    });
  }

  private _requirePendingOffer(offerID: FileOfferID): FileOffer {
    const offer = this._offers.get(offerID);
    if (!offer) {
      throw new InvalidParametersError(OFFER_NOT_FOUND_MESSAGE);
    }
    if (offer.status === 'pending' && Date.now() >= offer.expiresAt) {
      // The timer may not have fired yet; never act on a stale offer
      this._finish(offerID, 'expired');
      throw new InvalidParametersError(OFFER_EXPIRED_MESSAGE);
    }
    if (offer.status !== 'pending') {
      throw new InvalidParametersError(OFFER_NOT_PENDING_MESSAGE);
    }
    return offer;
  }

  /** Moves a pending offer to a final state and tells both players, except `skipPlayerID` */
  private _finish(
    offerID: FileOfferID,
    status: FileOffer['status'],
    skipPlayerID?: PlayerID,
  ): FileOffer {
    const offer = this._offers.get(offerID) as FileOffer;
    if (offer.status !== 'pending') {
      return { ...offer };
    }
    clearTimeout(this._timers.get(offerID));
    this._timers.delete(offerID);
    offer.status = status;
    if (
      offer.fileID &&
      ['declined', 'expired', 'canceled'].includes(status) &&
      ![...this._offers.values()].some(
        other =>
          other.fileID === offer.fileID &&
          (other.status === 'pending' || other.status === 'accepted'),
      )
    ) {
      this._deps.onFileUnused?.(offer.fileID);
    }
    [offer.senderID, offer.recipientID]
      .filter(id => id !== skipPlayerID)
      .forEach(id => this._deps.notifyPlayer(id, 'fileOfferUpdated', { ...offer }));
    return { ...offer };
  }
}
