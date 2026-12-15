// AI-assistance disclaimer: Bulletin-board additions developed with OpenAI Codex assistance.
// AI disclosure: parts of this file (file offer handling) were written with the help of Claude
// (Anthropic). Claude transcripts can be provided if necessary.
import { ITiledMap, ITiledMapObjectLayer } from '@jonbell/tiled-map-type-guard';
import { nanoid } from 'nanoid';
import { BroadcastOperator } from 'socket.io';
import FileStore from '../lib/FileStore';
import InvalidParametersError from '../lib/InvalidParametersError';
import IVideoClient from '../lib/IVideoClient';
import Player from '../lib/Player';
import AgoraVideo from '../lib/AgoraVideo';
import { isViewingArea } from '../TestUtils';
import {
  ChatMessage,
  ConversationArea as ConversationAreaModel,
  CoveyTownSocket,
  CancelFileOfferRequest,
  CreateFileOfferRequest,
  DeleteDropAck,
  DeleteDropRequest,
  DropFileAck,
  DropFileRequest,
  DroppedItem,
  FileOffer,
  FileOfferAck,
  FileID,
  Interactable,
  InteractableCommand,
  InteractableCommandBase,
  PlayerID,
  PickUpFileAck,
  PickUpFileRequest,
  PlayerLocation,
  RespondToFileOfferRequest,
  ServerToClientEvents,
  SharedFile,
  SocketData,
  ViewingArea as ViewingAreaModel,
} from '../types/CoveyTownSocket';
import { logError } from '../Utils';
import BulletinBoardArea from './BulletinBoardArea';
import ConversationArea from './ConversationArea';
import createDropTileValidator from './DropTileValidation';
import FileDropManager from './FileDropManager';
import FileOfferManager from './FileOfferManager';
import GameAreaFactory from './games/GameAreaFactory';
import InteractableArea from './InteractableArea';
import ViewingArea from './ViewingArea';

/** The width and height of one map tile, in pixels (matches the tilemap's tilewidth/tileheight) */
export const TILE_SIZE_PX = 32;

/** The default radius, in tiles, used to decide whether two players are nearby */
export const NEARBY_RADIUS_TILES = 3;

// Written with Claude Code (AI-assisted); transcript available on request
/**
 * How long an uploaded file may go without being offered, dropped or posted before it is deleted.
 * Long enough for a player to upload a file and then fill in a form before using it.
 */
export const UNUSED_UPLOAD_TTL_MS = 5 * 60 * 1000;

// Written with Claude Code (AI-assisted); transcript available on request
/**
 * How long a file is kept after it reaches its recipient: an offer for it was accepted, or its drop
 * was picked up. The recipient downloads it straight away, so this only needs to cover a retry.
 * Without it, shared files would fill the town's storage until the town closes.
 */
export const HANDED_OFF_FILE_TTL_MS = 30 * 60 * 1000;

/**
 * The Town class implements the logic for each town: managing the various events that
 * can occur (e.g. joining a town, moving, leaving a town)
 */
export default class Town {
  get capacity(): number {
    return this._capacity;
  }

  set isPubliclyListed(value: boolean) {
    this._isPubliclyListed = value;
    this._broadcastEmitter.emit('townSettingsUpdated', { isPubliclyListed: value });
  }

  get isPubliclyListed(): boolean {
    return this._isPubliclyListed;
  }

  get townUpdatePassword(): string {
    return this._townUpdatePassword;
  }

  get players(): Player[] {
    return this._players;
  }

  get occupancy(): number {
    return this.players.length;
  }

  get friendlyName(): string {
    return this._friendlyName;
  }

  set friendlyName(value: string) {
    this._friendlyName = value;
    this._broadcastEmitter.emit('townSettingsUpdated', { friendlyName: value });
  }

  get townID(): string {
    return this._townID;
  }

  get interactables(): InteractableArea[] {
    return this._interactables;
  }

  /** The list of players currently in the town * */
  private _players: Player[] = [];

  /** The videoClient that this CoveyTown will use to provision video resources * */
  private _videoClient: IVideoClient = AgoraVideo.getInstance();

  private _interactables: InteractableArea[] = [];

  private _isWalkableDropTile?: (location: PlayerLocation) => boolean;

  private readonly _townID: string;

  private _friendlyName: string;

  private readonly _townUpdatePassword: string;

  private _isPubliclyListed: boolean;

  private _capacity: number;

  private _broadcastEmitter: BroadcastOperator<ServerToClientEvents, SocketData>;

  private _connectedSockets: Set<CoveyTownSocket> = new Set();

  private _chatMessages: ChatMessage[] = [];

  /** Each player's own socket, used to send events to a single player rather than the town */
  private _socketsByPlayerID: Map<PlayerID, CoveyTownSocket> = new Map();

  // Written with Claude Code (AI-assisted); transcript available on request
  /** Timers that delete uploaded files nothing has used yet, by file ID */
  private _unusedUploads: Map<FileID, NodeJS.Timeout> = new Map();

  // Written with Claude Code (AI-assisted); transcript available on request
  /** Timers that delete files once they have been handed off to a recipient, by file ID */
  private _handedOffFiles: Map<FileID, NodeJS.Timeout> = new Map();

  private _fileOffers: FileOfferManager = new FileOfferManager({
    getPlayer: id => this._players.find(p => p.id === id),
    areNearby: (a, b) => this.getNearbyPlayers(a).includes(b),
    getFile: fileID => {
      const file = FileStore.getInstance().getFile(this._townID, fileID);
      return file && { ...file, name: file.fileName };
    },
    isFileDropped: fileID => this._fileDrops.isFileDropped(fileID),
    isFilePosted: fileID => this._isFilePosted(fileID),
    onFileUnused: fileID => {
      // A file lying on the ground is still needed, even if the offer for it was declined
      if (!this._fileDrops.isFileDropped(fileID) && !this._isFilePosted(fileID)) {
        FileStore.getInstance().deleteFile(this._townID, fileID).catch(logError);
      }
    },
    notifyPlayer: (playerID, event, offer: FileOffer) =>
      this._socketsByPlayerID.get(playerID)?.emit(event, offer),
  });

  private _fileDrops: FileDropManager = new FileDropManager({
    getFile: fileID => FileStore.getInstance().getFile(this._townID, fileID),
    hasPendingOffer: fileID => this._fileOffers.hasPendingOfferFor(fileID),
    isFilePosted: fileID => this._isFilePosted(fileID),
    validateLocation: location => {
      if (this._isWalkableDropTile && !this._isWalkableDropTile(location)) {
        throw new InvalidParametersError('You can only drop files on walkable tiles');
      }
      if (this._interactables.some(area => area.contains(location))) {
        throw new InvalidParametersError('Move outside the area before dropping a file');
      }
    },
    notifyDropped: drop => this._broadcastEmitter.emit('fileDropped', drop),
    notifyRemoved: removal => this._broadcastEmitter.emit('fileDropRemoved', removal),
  });

  constructor(
    friendlyName: string,
    isPubliclyListed: boolean,
    townID: string,
    broadcastEmitter: BroadcastOperator<ServerToClientEvents, SocketData>,
  ) {
    this._townID = townID;
    this._capacity = 50;
    this._townUpdatePassword = nanoid(24);
    this._isPubliclyListed = isPubliclyListed;
    this._friendlyName = friendlyName;
    this._broadcastEmitter = broadcastEmitter;
  }

  /**
   * Adds a player to this Covey Town, provisioning the necessary credentials for the
   * player, and returning them
   *
   * @param newPlayer The new player to add to the town
   */
  async addPlayer(userName: string, socket: CoveyTownSocket): Promise<Player> {
    const newPlayer = new Player(userName, socket.to(this._townID));
    this._players.push(newPlayer);

    this._connectedSockets.add(socket);
    this._socketsByPlayerID.set(newPlayer.id, socket);

    // Create a video token for this user to join this town
    newPlayer.videoToken = await this._videoClient.getTokenForTown(this._townID, newPlayer.id);

    // Notify other players that this player has joined
    this._broadcastEmitter.emit('playerJoined', newPlayer.toPlayerModel());

    // Register an event listener for the client socket: if the client disconnects,
    // clean up our listener adapter, and then let the CoveyTownController know that the
    // player's session is disconnected
    socket.on('disconnect', () => {
      this._removePlayer(newPlayer);
      this._connectedSockets.delete(socket);
    });

    // Set up a listener to forward all chat messages to all clients in the town
    socket.on('chatMessage', (message: ChatMessage) => {
      this._broadcastEmitter.emit('chatMessage', message);
      this._chatMessages.push(message);
      if (this._chatMessages.length > 200) {
        this._chatMessages.shift();
      }
    });

    // Register an event listener for the client socket: if the client updates their
    // location, inform the CoveyTownController
    socket.on('playerMovement', (movementData: PlayerLocation) => {
      try {
        this._updatePlayerLocation(newPlayer, movementData);
      } catch (err) {
        logError(err);
      }
    });

    // File offers: each handler replies to the requesting client only, via its ack. Offer events
    // for the other party go through the file offer manager, which targets the recipient alone.
    const handleOffer = (ack: (result: FileOfferAck) => void, action: () => FileOffer) => {
      if (typeof ack !== 'function') {
        // Without an ack there is no one to reply to; ignore rather than crash the server
        return;
      }
      try {
        ack({ isOK: true, offer: action() });
      } catch (err) {
        if (err instanceof InvalidParametersError) {
          ack({ isOK: false, error: err.message });
        } else {
          logError(err);
          ack({ isOK: false, error: 'Unknown error' });
        }
      }
    };
    socket.on('createFileOffer', (request: CreateFileOfferRequest, ack) =>
      handleOffer(ack, () => {
        const offer = this._fileOffers.createOffer(
          newPlayer,
          request.recipientID,
          request.fileName,
          {
            fileID: request.fileID,
            mimeType: request.mimeType,
            size: request.size,
            link: request.link,
          },
        );
        // Written with Claude Code (AI-assisted); transcript available on request
        // The offer now deletes the file if it is declined, expires or is canceled
        if (offer.fileID) {
          this.claimUpload(offer.fileID);
        }
        return offer;
      }),
    );
    socket.on('respondToFileOffer', (request: RespondToFileOfferRequest, ack) =>
      handleOffer(ack, () => {
        const offer = this._fileOffers.respondToOffer(newPlayer, request.offerID, request.response);
        // Written with Claude Code (AI-assisted); transcript available on request
        if (offer.status === 'accepted' && offer.fileID) {
          this._expireHandedOffFile(offer.fileID);
        }
        return offer;
      }),
    );
    socket.on('cancelFileOffer', (request: CancelFileOfferRequest, ack) =>
      handleOffer(ack, () => this._fileOffers.cancelOffer(newPlayer, request.offerID)),
    );

    // Dropped files: like offers, each handler replies to the requesting client via its ack. The
    // rest of the town learns about drops and pick-ups from the manager's broadcasts.
    const handleDrop = <T extends { isOK: boolean }>(
      ack: (result: T | { isOK: false; error: string }) => void,
      action: () => T,
    ) => {
      if (typeof ack !== 'function') {
        return;
      }
      try {
        ack(action());
      } catch (err) {
        if (err instanceof InvalidParametersError) {
          ack({ isOK: false, error: err.message });
        } else {
          logError(err);
          ack({ isOK: false, error: 'Unknown error' });
        }
      }
    };
    socket.on('dropFile', (request: DropFileRequest, ack: (result: DropFileAck) => void) =>
      handleDrop(ack, () => {
        if (request && 'link' in request) {
          const drop = this._fileDrops.dropLink(newPlayer, request.link, request.label);
          return { isOK: true as const, drop };
        }
        const drop = this._fileDrops.dropFile(newPlayer, request?.fileID, request?.label);
        // Written with Claude Code (AI-assisted); transcript available on request
        // A file on the ground, or in the hands of whoever picks it up, is in use
        this.claimUpload(drop.fileID);
        return { isOK: true as const, drop };
      }),
    );
    socket.on('deleteDrop', (request: DeleteDropRequest, ack: (result: DeleteDropAck) => void) =>
      handleDrop(ack, () => {
        const drop = this._fileDrops.deleteDrop(newPlayer, request?.dropID);
        // Existing recipients may still need the file if its uploader dropped it again.
        if ('fileID' in drop) this._expireHandedOffFile(drop.fileID);
        return { isOK: true as const };
      }),
    );
    socket.on('pickUpFile', (request: PickUpFileRequest, ack: (result: PickUpFileAck) => void) =>
      handleDrop(ack, () => {
        const pickedUp = this._fileDrops.pickUp(newPlayer, request?.dropID);
        // Written with Claude Code (AI-assisted); transcript available on request
        if (pickedUp.file) this._expireHandedOffFile(pickedUp.file.id);
        return { isOK: true as const, ...pickedUp };
      }),
    );

    // Set up a listener to process updates to interactables.
    // Currently only knows how to process updates for ViewingArea's, and
    // ignores any other updates for any other kind of interactable.
    // For ViewingArea's: dispatches an updateModel call to the viewingArea that
    // corresponds to the interactable being updated. Does not throw an error if
    // the specified viewing area does not exist.
    socket.on('interactableUpdate', (update: Interactable) => {
      if (isViewingArea(update)) {
        newPlayer.townEmitter.emit('interactableUpdate', update);
        const viewingArea = this._interactables.find(
          eachInteractable => eachInteractable.id === update.id,
        );
        if (viewingArea) {
          (viewingArea as ViewingArea).updateModel(update);
        }
      }
    });

    // Set up a listener to process commands to interactables.
    // Dispatches commands to the appropriate interactable and sends the response back to the client
    socket.on('interactableCommand', (command: InteractableCommand & InteractableCommandBase) => {
      const interactable = this._interactables.find(
        eachInteractable => eachInteractable.id === command.interactableID,
      );
      if (interactable) {
        try {
          const payload = interactable.handleCommand(command, newPlayer);
          socket.emit('commandResponse', {
            commandID: command.commandID,
            interactableID: command.interactableID,
            isOK: true,
            payload,
          });
        } catch (err) {
          if (err instanceof InvalidParametersError) {
            socket.emit('commandResponse', {
              commandID: command.commandID,
              interactableID: command.interactableID,
              isOK: false,
              error: err.message,
            });
          } else {
            logError(err);
            socket.emit('commandResponse', {
              commandID: command.commandID,
              interactableID: command.interactableID,
              isOK: false,
              error: 'Unknown error',
            });
          }
        }
      } else {
        socket.emit('commandResponse', {
          commandID: command.commandID,
          interactableID: command.interactableID,
          isOK: false,
          error: `No such interactable ${command.interactableID}`,
        });
      }
    });
    return newPlayer;
  }

  /**
   * Destroys all data related to a player in this town.
   *
   * @param session PlayerSession to destroy
   */
  private _removePlayer(player: Player): void {
    if (player.location.interactableID) {
      this._removePlayerFromInteractable(player);
    }
    this._fileOffers.cancelOffersFor(player.id);
    this._socketsByPlayerID.delete(player.id);
    this._players = this._players.filter(p => p.id !== player.id);
    this._broadcastEmitter.emit('playerDisconnect', player.toPlayerModel());
  }

  /**
   * Updates the location of a player within the town
   *
   * If the player has changed conversation areas, this method also updates the
   * corresponding ConversationArea objects tracked by the town controller, and dispatches
   * any onConversationUpdated events as appropriate
   *
   * @param player Player to update location for
   * @param location New location for this player
   */
  private _updatePlayerLocation(player: Player, location: PlayerLocation): void {
    const prevInteractable = this._interactables.find(
      conv => conv.id === player.location.interactableID,
    );

    if (!prevInteractable?.contains(location)) {
      if (prevInteractable) {
        // Remove from old area
        prevInteractable.remove(player);
      }
      const newInteractable = this._interactables.find(
        eachArea => eachArea.isActive && eachArea.contains(location),
      );
      if (newInteractable) {
        newInteractable.add(player);
      }
      location.interactableID = newInteractable?.id;
    } else {
      location.interactableID = prevInteractable.id;
    }

    player.location = location;
    this._fileOffers.cancelOffersOutOfRange(player.id);

    this._broadcastEmitter.emit('playerMoved', player.toPlayerModel());
  }

  /**
   * Finds the other players in this town who are within a given number of tiles of a player.
   * Distance is the straight-line distance between the players' center points, so a player
   * exactly `radiusInTiles` tiles away is included.
   *
   * @param player The player to search around. This player is never included in the result.
   * @param radiusInTiles The search radius in tiles (defaults to NEARBY_RADIUS_TILES)
   * @returns The nearby players, nearest first
   */
  public getNearbyPlayers(player: Player, radiusInTiles = NEARBY_RADIUS_TILES): Player[] {
    const radiusPx = radiusInTiles * TILE_SIZE_PX;
    const distanceTo = (other: Player) =>
      Math.hypot(other.location.x - player.location.x, other.location.y - player.location.y);
    return this._players
      .filter(other => other.id !== player.id && distanceTo(other) <= radiusPx)
      .sort((a, b) => distanceTo(a) - distanceTo(b));
  }

  // Written with Claude Code (AI-assisted); transcript available on request
  /**
   * Starts the countdown after which an uploaded file is deleted, unless an offer, drop or post
   * claims it first (@see claimUpload). Without this, a file whose offer is refused, or whose
   * uploader closes the tab, would stay stored until the town closes.
   *
   * @param fileID The file that was just uploaded to this town
   */
  public trackUpload(fileID: FileID): void {
    const timer = setTimeout(() => {
      this._unusedUploads.delete(fileID);
      // The file may already be gone, for example if the town's files were deleted
      if (FileStore.getInstance().getFile(this._townID, fileID)) {
        FileStore.getInstance().deleteFile(this._townID, fileID).catch(logError);
      }
    }, UNUSED_UPLOAD_TTL_MS);
    // Like the offer timers, this must not keep the server process running
    timer.unref();
    this._unusedUploads.set(fileID, timer);
  }

  /**
   * Marks an uploaded file as used, so it is no longer deleted as unused. From then on, whatever
   * uses it (an offer, drop or post) is responsible for deleting it when it is removed.
   *
   * @param fileID The file being used
   */
  public claimUpload(fileID: FileID): void {
    clearTimeout(this._unusedUploads.get(fileID));
    this._unusedUploads.delete(fileID);
  }

  // Written with Claude Code (AI-assisted); transcript available on request
  /**
   * Deletes a file HANDED_OFF_FILE_TTL_MS after it reaches a recipient, so files that have already
   * been shared don't keep using the town's storage. Handing the same file off again restarts the
   * countdown. A file that another offer is still waiting on, or that is on the ground or on a
   * board, is kept.
   *
   * @param fileID The file that was just accepted or picked up
   */
  private _expireHandedOffFile(fileID: FileID): void {
    clearTimeout(this._handedOffFiles.get(fileID));
    const timer = setTimeout(() => {
      this._handedOffFiles.delete(fileID);
      if (this._fileOffers.hasPendingOfferFor(fileID)) {
        // Someone else may still accept it, so give them the full time too
        this._expireHandedOffFile(fileID);
        return;
      }
      const files = FileStore.getInstance();
      if (
        files.getFile(this._townID, fileID) &&
        !this._fileDrops.isFileDropped(fileID) &&
        !this._isFilePosted(fileID)
      ) {
        files.deleteFile(this._townID, fileID).catch(logError);
      }
    }, HANDED_OFF_FILE_TTL_MS);
    // Like the upload timers, this must not keep the server process running
    timer.unref();
    this._handedOffFiles.set(fileID, timer);
  }

  /**
   * Removes a player from a conversation area, updating the conversation area's occupants list,
   * and emitting the appropriate message (area updated or area destroyed)
   *
   * @param player Player to remove from their current conversation area
   */
  private _removePlayerFromInteractable(player: Player): void {
    const area = this._interactables.find(
      eachArea => eachArea.id === player.location.interactableID,
    );
    if (area) {
      area.remove(player);
    }
  }

  /**
   * Creates a new conversation area in this town if there is not currently an active
   * conversation with the same ID. The conversation area ID must match the name of a
   * conversation area that exists in this town's map, and the conversation area must not
   * already have a topic set.
   *
   * If successful creating the conversation area, this method:
   *  Adds any players who are in the region defined by the conversation area to it.
   *  Notifies all players in the town that the conversation area has been updated
   *
   * @param conversationArea Information describing the conversation area to create. Ignores any
   *  occupantsById that are set on the conversation area that is passed to this method.
   *
   * @returns true if the conversation is successfully created, or false if there is no known
   * conversation area with the specified ID or if there is already an active conversation area
   * with the specified ID
   */
  public addConversationArea(conversationArea: ConversationAreaModel): boolean {
    const area = this._interactables.find(
      eachArea => eachArea.id === conversationArea.id,
    ) as ConversationArea;
    if (!area || !conversationArea.topic || area.topic) {
      return false;
    }
    area.topic = conversationArea.topic;
    area.addPlayersWithinBounds(this._players);
    this._broadcastEmitter.emit('interactableUpdate', area.toModel());
    return true;
  }

  /**
   * Creates a new viewing area in this town if there is not currently an active
   * viewing area with the same ID. The viewing area ID must match the name of a
   * viewing area that exists in this town's map, and the viewing area must not
   * already have a video set.
   *
   * If successful creating the viewing area, this method:
   *    Adds any players who are in the region defined by the viewing area to it
   *    Notifies all players in the town that the viewing area has been updated by
   *      emitting an interactableUpdate event
   *
   * @param viewingArea Information describing the viewing area to create.
   *
   * @returns True if the viewing area was created or false if there is no known
   * viewing area with the specified ID or if there is already an active viewing area
   * with the specified ID or if there is no video URL specified
   */
  public addViewingArea(viewingArea: ViewingAreaModel): boolean {
    const area = this._interactables.find(
      eachArea => eachArea.id === viewingArea.id,
    ) as ViewingArea;
    if (!area || !viewingArea.video || area.video) {
      return false;
    }
    area.updateModel(viewingArea);
    area.addPlayersWithinBounds(this._players);
    this._broadcastEmitter.emit('interactableUpdate', area.toModel());
    return true;
  }

  /**
   * Fetch a player's session based on the provided session token. Returns undefined if the
   * session token is not valid.
   *
   * @param token
   */
  public getPlayerBySessionToken(token: string): Player | undefined {
    return this.players.find(eachPlayer => eachPlayer.sessionToken === token);
  }

  private _isFilePosted(fileID: FileID): boolean {
    return this._interactables.some(
      area => area instanceof BulletinBoardArea && area.hasFile(fileID),
    );
  }

  // Written with Claude Code (AI-assisted); transcript available on request
  /**
   * Checks access to board attachments, the player's own uploads, and files received through
   * sharing.
   * @param player The authenticated town member requesting the file
   * @param file The stored file whose download access is being checked
   * @returns Whether the player is allowed to download the file
   */
  public canPlayerDownloadFile(player: Player, file: SharedFile): boolean {
    return (
      this._isFilePosted(file.id) ||
      file.uploaderID === player.id ||
      this._fileDrops.hasPickedUp(player.id, file.id) ||
      this._fileOffers.hasAcceptedFile(file.id, player.id, file.uploaderID)
    );
  }

  /** The files lying on the ground in this town right now */
  public get droppedFiles(): DroppedItem[] {
    return this._fileDrops.getDrops();
  }

  /**
   * Find an interactable by its ID
   *
   * @param id
   * @returns the interactable
   * @throws Error if no such interactable exists
   */
  public getInteractable(id: string): InteractableArea {
    const ret = this._interactables.find(eachInteractable => eachInteractable.id === id);
    if (!ret) {
      throw new Error(`No such interactable ${id}`);
    }
    return ret;
  }

  /**
   * Retrieves all chat messages, optionally filtered by interactableID
   * @param interactableID optional interactableID to filter by
   */
  public getChatMessages(interactableID: string | undefined) {
    return this._chatMessages.filter(eachMessage => eachMessage.interactableID === interactableID);
  }

  /**
   * Informs all players' clients that they are about to be disconnected, and then
   * disconnects all players.
   */
  public disconnectAllPlayers(): void {
    this._broadcastEmitter.emit('townClosing');
    this._connectedSockets.forEach(eachSocket => eachSocket.disconnect(true));
  }

  /**
   * Initializes the town's state from a JSON map, setting the "interactables" property of this town
   * to instances of InteractableArea that match each interactable in the map.
   *
   * Each tilemap may contain "objects", and those objects may have properties. Towns
   * support two kinds of interactable objects: "ViewingArea" and "ConversationArea."
   * Initializing the town state from the map, then, means instantiating the corresponding objects.
   *
   * This method will throw an Error if the objects are not valid:
   * In the map file, each object is identified with a name. Names must be unique. Each object also has
   * some kind of geometry that establishes where the object is on the map. Objects must not overlap.
   *
   * @param mapFile the map file to read in, defaults to the "indoors" map in the frontend
   * @throws Error if there is no layer named "Objects" in the map, if the objects overlap or if object
   *  names are not unique
   */
  public initializeFromMap(map: ITiledMap) {
    const objectLayer = map.layers.find(
      eachLayer => eachLayer.name === 'Objects',
    ) as ITiledMapObjectLayer;
    if (!objectLayer) {
      throw new Error(`Unable to find objects layer in map`);
    }
    const viewingAreas = objectLayer.objects
      .filter(eachObject => eachObject.type === 'ViewingArea')
      .map(eachViewingAreaObject =>
        ViewingArea.fromMapObject(eachViewingAreaObject, this._broadcastEmitter),
      );

    const conversationAreas = objectLayer.objects
      .filter(eachObject => eachObject.type === 'ConversationArea')
      .map(eachConvAreaObj =>
        ConversationArea.fromMapObject(eachConvAreaObj, this._broadcastEmitter),
      );

    const gameAreas = objectLayer.objects
      .filter(eachObject => eachObject.type === 'GameArea')
      .map(eachGameAreaObj => GameAreaFactory(eachGameAreaObj, this._broadcastEmitter));

    const bulletinBoards = objectLayer.objects
      .filter(object => object.type === 'BulletinBoardArea')
      .map(object =>
        BulletinBoardArea.fromMapObject(object, this._broadcastEmitter, {
          getFile: fileID => FileStore.getInstance().getFile(this._townID, fileID),
          isAvailable: fileID => this._unusedUploads.has(fileID),
          claim: fileID => this.claimUpload(fileID),
          remove: fileID => {
            FileStore.getInstance().deleteFile(this._townID, fileID).catch(logError);
          },
        }),
      );

    this._interactables = this._interactables
      .concat(bulletinBoards)
      .concat(viewingAreas)
      .concat(conversationAreas)
      .concat(gameAreas);
    this._validateInteractables();
    this._isWalkableDropTile = createDropTileValidator(map);
  }

  private _validateInteractables() {
    // Make sure that the IDs are unique
    const interactableIDs = this._interactables.map(eachInteractable => eachInteractable.id);
    if (
      interactableIDs.some(
        item => interactableIDs.indexOf(item) !== interactableIDs.lastIndexOf(item),
      )
    ) {
      throw new Error(
        `Expected all interactable IDs to be unique, but found duplicate interactable ID in ${interactableIDs}`,
      );
    }
    // Make sure that there are no overlapping objects
    for (const interactable of this._interactables) {
      for (const otherInteractable of this._interactables) {
        if (interactable !== otherInteractable && interactable.overlaps(otherInteractable)) {
          throw new Error(
            `Expected interactables not to overlap, but found overlap between ${interactable.id} and ${otherInteractable.id}`,
          );
        }
      }
    }
  }
}
