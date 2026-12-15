// AI-assistance disclaimer: Bulletin-board previews developed with OpenAI Codex assistance.
// AI disclosure: parts of this file (dropped file handling) were written with the help of Claude
// (Anthropic). Claude transcripts can be provided if necessary.
import assert from 'assert';
import Express from 'express';
import * as fs from 'fs/promises';
import multer from 'multer';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import {
  Body,
  Controller,
  Delete,
  Example,
  Get,
  Header,
  Middlewares,
  Patch,
  Path,
  Post,
  Query,
  Request,
  Response,
  Route,
  Tags,
} from 'tsoa';

import { FileDownloadResponse, Town, TownCreateParams, TownCreateResponse } from '../api/Model';
import { diskContents } from '../lib/FileContents';
import FileStore, { FILE_NO_LONGER_AVAILABLE_MESSAGE } from '../lib/FileStore';
import { attachmentDisposition, MAX_FILE_SIZE_BYTES } from '../lib/FileValidation';
import InvalidParametersError from '../lib/InvalidParametersError';
import CoveyTownsStore from '../lib/TownsStore';
import {
  ChatMessage,
  ConversationArea,
  CoveyTownSocket,
  FileID,
  SharedFile,
  TownSettingsUpdate,
  ViewingArea,
} from '../types/CoveyTownSocket';

// Written with Claude Code (AI-assisted); transcript available on request
/** Where uploads are written while they are checked and stored. Each one is deleted afterwards. */
export const UPLOAD_TEMP_DIRECTORY = path.join(os.tmpdir(), 'covey-town-uploads');

// Writes one uploaded file to a temporary file, so a large upload never sits in the server's
// memory, and stops as soon as it goes over the size limit (multer deletes the partial file).
// Browsers send file names as UTF-8, so decode them that way rather than as latin1.
const upload = multer({
  storage: multer.diskStorage({ destination: UPLOAD_TEMP_DIRECTORY }),
  limits: { fileSize: MAX_FILE_SIZE_BYTES, files: 1 },
  defParamCharset: 'utf8',
});

/**
 * This is the town route
 */
@Route('towns')
@Tags('towns')
// TSOA (which we use to generate the REST API from this file) does not support default exports, so the controller can't be a default export.
// eslint-disable-next-line import/prefer-default-export
export class TownsController extends Controller {
  private _townsStore: CoveyTownsStore = CoveyTownsStore.getInstance();

  private _fileStore: FileStore = FileStore.getInstance();

  /**
   * List all towns that are set to be publicly available
   *
   * @returns list of towns
   */
  @Get()
  public async listTowns(): Promise<Town[]> {
    return this._townsStore.getTowns();
  }

  /**
   * Create a new town
   *
   * @param request The public-facing information for the new town
   * @example request {"friendlyName": "My testing town public name", "isPubliclyListed": true}
   * @returns The ID of the newly created town, and a secret password that will be needed to update or delete this town.
   */
  @Example<TownCreateResponse>({ townID: 'stringID', townUpdatePassword: 'secretPassword' })
  @Post()
  public async createTown(@Body() request: TownCreateParams): Promise<TownCreateResponse> {
    const { townID, townUpdatePassword } = await this._townsStore.createTown(
      request.friendlyName,
      request.isPubliclyListed,
      request.mapFile,
    );
    return {
      townID,
      townUpdatePassword,
    };
  }

  /**
   * Updates an existing town's settings by ID
   *
   * @param townID  town to update
   * @param townUpdatePassword  town update password, must match the password returned by createTown
   * @param requestBody The updated settings
   */
  @Patch('{townID}')
  @Response<InvalidParametersError>(400, 'Invalid password or update values specified')
  public async updateTown(
    @Path() townID: string,
    @Header('X-CoveyTown-Password') townUpdatePassword: string,
    @Body() requestBody: TownSettingsUpdate,
  ): Promise<void> {
    const success = this._townsStore.updateTown(
      townID,
      townUpdatePassword,
      requestBody.friendlyName,
      requestBody.isPubliclyListed,
    );
    if (!success) {
      throw new InvalidParametersError('Invalid password or update values specified');
    }
  }

  /**
   * Deletes a town
   * @param townID ID of the town to delete
   * @param townUpdatePassword town update password, must match the password returned by createTown
   */
  @Delete('{townID}')
  @Response<InvalidParametersError>(400, 'Invalid password or update values specified')
  public async deleteTown(
    @Path() townID: string,
    @Header('X-CoveyTown-Password') townUpdatePassword: string,
  ): Promise<void> {
    const success = this._townsStore.deleteTown(townID, townUpdatePassword);
    if (!success) {
      throw new InvalidParametersError('Invalid password or update values specified');
    }
  }

  /**
   * Creates a conversation area in a given town
   * @param townID ID of the town in which to create the new conversation area
   * @param sessionToken session token of the player making the request, must match the session token returned when the player joined the town
   * @param requestBody The new conversation area to create
   */
  @Post('{townID}/conversationArea')
  @Response<InvalidParametersError>(400, 'Invalid values specified')
  public async createConversationArea(
    @Path() townID: string,
    @Header('X-Session-Token') sessionToken: string,
    @Body() requestBody: Omit<ConversationArea, 'type'>,
  ): Promise<void> {
    const town = this._townsStore.getTownByID(townID);
    if (!town?.getPlayerBySessionToken(sessionToken)) {
      throw new InvalidParametersError('Invalid values specified');
    }
    const success = town.addConversationArea({ ...requestBody, type: 'ConversationArea' });
    if (!success) {
      throw new InvalidParametersError('Invalid values specified');
    }
  }

  /**
   * Creates a viewing area in a given town
   *
   * @param townID ID of the town in which to create the new viewing area
   * @param sessionToken session token of the player making the request, must
   *        match the session token returned when the player joined the town
   * @param requestBody The new viewing area to create
   *
   * @throws InvalidParametersError if the session token is not valid, or if the
   *          viewing area could not be created
   */
  @Post('{townID}/viewingArea')
  @Response<InvalidParametersError>(400, 'Invalid values specified')
  public async createViewingArea(
    @Path() townID: string,
    @Header('X-Session-Token') sessionToken: string,
    @Body() requestBody: Omit<ViewingArea, 'type'>,
  ): Promise<void> {
    const town = this._townsStore.getTownByID(townID);
    if (!town) {
      throw new InvalidParametersError('Invalid values specified');
    }
    if (!town?.getPlayerBySessionToken(sessionToken)) {
      throw new InvalidParametersError('Invalid values specified');
    }
    const success = town.addViewingArea({ ...requestBody, type: 'ViewingArea' });
    if (!success) {
      throw new InvalidParametersError('Invalid values specified');
    }
  }

  /**
   * Retrieves up to the first 200 chat messages for a given town, optionally filtered by interactableID
   * @param townID town to retrieve messages for
   * @param sessionToken a valid session token for a player in the town
   * @param interactableID optional interactableID to filter messages by
   * @returns list of chat messages
   */
  @Get('{townID}/chatMessages')
  @Response<InvalidParametersError>(400, 'Invalid values specified')
  public async getChatMessages(
    @Path() townID: string,
    @Header('X-Session-Token') sessionToken: string,
    @Query() interactableID?: string,
  ): Promise<ChatMessage[]> {
    const town = this._townsStore.getTownByID(townID);
    if (!town) {
      throw new InvalidParametersError('Invalid values specified');
    }
    const player = town.getPlayerBySessionToken(sessionToken);
    if (!player) {
      throw new InvalidParametersError('Invalid values specified');
    }
    const messages = town.getChatMessages(interactableID);
    return messages;
  }

  // Written with Claude Code (AI-assisted); transcript available on request
  /**
   * Uploads a file to share in a given town. The file is sent as multipart/form-data, in a field
   * named "file".
   *
   * @param townID ID of the town in which to share the file
   * @param sessionToken session token of the player uploading the file, must match the session
   *        token returned when the player joined the town
   * @param request the HTTP request, which carries the uploaded file
   * @returns the uploaded file, including the ID needed to download it
   *
   * @throws InvalidParametersError if the session token is not valid, if no file was sent, or if
   *         the file is empty, too large, not an allowed type, or does not match its type
   */
  @Post('{townID}/files')
  @Middlewares(upload.single('file'))
  @Response<InvalidParametersError>(400, 'Invalid values specified')
  public async uploadFile(
    @Path() townID: string,
    @Header('X-Session-Token') sessionToken: string,
    @Request() request: Express.Request,
  ): Promise<SharedFile> {
    // Written with Claude Code (AI-assisted); transcript available on request
    // multer has already written the upload to a temporary file by now, so delete it however this
    // request ends: stored, rejected, or refused before it was checked
    try {
      const town = this._townsStore.getTownByID(townID);
      if (!town) {
        throw new InvalidParametersError('Invalid values specified');
      }
      const player = town.getPlayerBySessionToken(sessionToken);
      if (!player) {
        throw new InvalidParametersError('Invalid values specified');
      }
      if (!request.file) {
        throw new InvalidParametersError('A file is required');
      }
      const file = await this._fileStore.saveFile(
        townID,
        player.id,
        request.file.originalname,
        request.file.mimetype,
        diskContents(request.file.path, request.file.size),
      );
      // Deleted later unless an offer, drop or post uses it
      town.trackUpload(file.id);
      return file;
    } finally {
      if (request.file) {
        await fs.rm(request.file.path, { force: true });
      }
    }
  }

  // Written with Claude Code (AI-assisted); transcript available on request
  /**
   * Creates a link that downloads a file shared in a given town. The link stops working after a
   * few minutes, so clients should request a new one for each download.
   *
   * @param townID ID of the town in which the file was shared
   * @param fileID ID of the file to download
   * @param sessionToken session token of the player downloading the file, must match the session
   *        token returned when the player joined the town
   * @param request the HTTP request, used to turn a link to this server into a full URL
   * @returns the download link
   *
   * @throws InvalidParametersError if the session token is not valid, if there is no such file in
   *         the town, or if the player is not allowed to download it
   */
  @Get('{townID}/files/{fileID}')
  @Response<InvalidParametersError>(400, 'Invalid values specified')
  public async getFileDownloadURL(
    @Path() townID: string,
    @Path() fileID: FileID,
    @Header('X-Session-Token') sessionToken: string,
    @Request() request: Express.Request,
  ): Promise<FileDownloadResponse> {
    this._authorizeFile(townID, fileID, sessionToken);
    const url = await this._fileStore.getDownloadURL(townID, fileID);
    return { url: new URL(url, `${request.protocol}://${request.get('host')}`).toString() };
  }

  /** An authenticated byte stream allows inline previews with local or S3 storage. */
  @Get('{townID}/files/{fileID}/preview')
  @Response<InvalidParametersError>(400, 'Invalid values specified')
  public async previewFile(
    @Path() townID: string,
    @Path() fileID: FileID,
    @Header('X-Session-Token') sessionToken: string,
  ): Promise<Readable> {
    this._authorizeFile(townID, fileID, sessionToken);
    const { file, contents } = await this._fileStore.openPreview(townID, fileID);
    this.setHeader('Content-Type', file.mimeType);
    this.setHeader('Content-Length', String(file.size));
    this.setHeader(
      'Content-Disposition',
      attachmentDisposition(file.fileName).replace(/^attachment/, 'inline'),
    );
    this.setHeader('Cache-Control', 'private, no-store');
    this.setHeader('X-Content-Type-Options', 'nosniff');
    return contents;
  }

  private _authorizeFile(townID: string, fileID: FileID, sessionToken: string): void {
    const town = this._townsStore.getTownByID(townID);
    if (!town) {
      throw new InvalidParametersError('Invalid values specified');
    }
    const player = town.getPlayerBySessionToken(sessionToken);
    if (!player) {
      throw new InvalidParametersError('Invalid values specified');
    }
    const file = this._fileStore.getFile(townID, fileID);
    // Written with Claude Code (AI-assisted); transcript available on request
    // Shared files are deleted after a while, so say so instead of a generic error. File IDs are
    // random, so this doesn't help anyone guess at files they can't see.
    if (!file) {
      throw new InvalidParametersError(FILE_NO_LONGER_AVAILABLE_MESSAGE);
    }
    if (!town.canPlayerDownloadFile(player, file)) {
      throw new InvalidParametersError('Invalid values specified');
    }
  }

  // Written with Claude Code (AI-assisted); transcript available on request
  /**
   * Sends the contents of a shared file, for a download link created by getFileDownloadURL. Only
   * used when files are stored on this server instead of in S3. No session token is needed,
   * because the link's signature shows that the player was allowed to download the file.
   *
   * @param townID ID of the town in which the file was shared
   * @param fileID ID of the file to download
   * @param expires when the link stops working, in epoch seconds
   * @param signature the link's signature
   * @returns the file's contents, sent as an attachment so the browser saves rather than opens it
   *
   * @throws InvalidParametersError if files are not stored on this server, or if the link is not
   *         valid, has expired, or is for a file that has been deleted
   */
  @Get('{townID}/files/{fileID}/content')
  @Response<InvalidParametersError>(400, 'Invalid values specified')
  public async downloadFileContent(
    @Path() townID: string,
    @Path() fileID: FileID,
    @Query() expires: number,
    @Query() signature: string,
  ): Promise<Readable> {
    const { file, contents } = this._fileStore.openLocalDownload(
      townID,
      fileID,
      expires,
      signature,
    );
    this.setHeader('Content-Type', file.mimeType);
    this.setHeader('Content-Length', String(file.size));
    this.setHeader('Content-Disposition', attachmentDisposition(file.fileName));
    this.setHeader('X-Content-Type-Options', 'nosniff');
    return contents;
  }

  /**
   * Connects a client's socket to the requested town, or disconnects the socket if no such town exists
   *
   * @param socket A new socket connection, with the userName and townID parameters of the socket's
   * auth object configured with the desired townID to join and username to use
   *
   */
  public async joinTown(socket: CoveyTownSocket) {
    // Parse the client's requested username from the connection
    const { userName, townID } = socket.handshake.auth as { userName: string; townID: string };

    const town = this._townsStore.getTownByID(townID);
    if (!town) {
      socket.disconnect(true);
      return;
    }

    // Connect the client to the socket.io broadcast room for this town
    socket.join(town.townID);

    const newPlayer = await town.addPlayer(userName, socket);
    assert(newPlayer.videoToken);
    socket.emit('initialize', {
      userID: newPlayer.id,
      sessionToken: newPlayer.sessionToken,
      providerVideoToken: newPlayer.videoToken,
      currentPlayers: town.players.map(eachPlayer => eachPlayer.toPlayerModel()),
      friendlyName: town.friendlyName,
      isPubliclyListed: town.isPubliclyListed,
      interactables: town.interactables.map(eachInteractable => eachInteractable.toModel()),
      droppedFiles: town.droppedFiles,
    });
  }
}
