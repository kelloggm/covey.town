// AI-assistance disclaimer: Bulletin-board previews developed with OpenAI Codex assistance.
// Written with Claude Code (AI-assisted); transcript available on request
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { createReadStream, createWriteStream, ReadStream } from 'fs';
import * as fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { pipeline } from 'stream/promises';
import { FileID } from '../types/CoveyTownSocket';
import FileContents from './FileContents';
import IFileStorage, { DOWNLOAD_URL_TTL_SECONDS } from './IFileStorage';
import InvalidParametersError from './InvalidParametersError';

export const INVALID_DOWNLOAD_LINK_MESSAGE = 'Download link is invalid or has expired';
export const INVALID_FILE_PATH_MESSAGE = 'Invalid file location';

/**
 * Stores shared files in a folder on this server, so that development and tests do not need an
 * AWS account. Download links point back at the town service, and are signed so that, like S3
 * presigned links, they cannot be guessed or altered and stop working after
 * DOWNLOAD_URL_TTL_SECONDS.
 */
export default class LocalFileStorage implements IFileStorage {
  private _directory: string;

  private _secret: Buffer;

  /**
   * @param directory The folder to store files in; it is created if it does not exist
   * @param secret The key used to sign download links. By default a new random key is made, so
   *        links stop working when the server restarts
   */
  constructor(directory = path.join(os.tmpdir(), 'covey-town-files'), secret = randomBytes(32)) {
    this._directory = path.resolve(directory);
    this._secret = secret;
  }

  /**
   * Writes a file to `<directory>/<townID>/<fileID>`, creating the town's folder if needed. The
   * contents are streamed into the file a chunk at a time.
   *
   * @param townID The town the file was shared in
   * @param fileID The file's ID
   * @param contents The file's contents, which have already been validated
   */
  async saveFile(townID: string, fileID: FileID, contents: FileContents) {
    const filePath = this._filePath(townID, fileID);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await pipeline(contents.stream(), createWriteStream(filePath));
  }

  /**
   * Opens a readable stream for a file on the local filesystem.
   * @param townID The town that owns the file.
   * @param fileID The stored file to open.
   */
  async openFile(townID: string, fileID: FileID): Promise<ReadStream> {
    const filePath = this._filePath(townID, fileID);
    await fs.access(filePath);
    return createReadStream(filePath);
  }

  /**
   * Creates a signed link to this town service's download endpoint. The link is relative because
   * this class does not know the address the frontend uses to reach the town service; the
   * controller makes it absolute. The file name and type are not part of the link, since the
   * download endpoint reads them from the FileStore instead.
   *
   * @param townID The town the file was shared in
   * @param fileID The file's ID
   * @returns A relative link that stops working after DOWNLOAD_URL_TTL_SECONDS
   */
  async getDownloadURL(townID: string, fileID: FileID) {
    const expires = Math.floor(Date.now() / 1000) + DOWNLOAD_URL_TTL_SECONDS;
    const signature = this._sign(townID, fileID, expires);
    return `/towns/${encodeURIComponent(townID)}/files/${encodeURIComponent(
      fileID,
    )}/content?expires=${expires}&signature=${signature}`;
  }

  /**
   * Deletes a stored file. Does nothing if there is no such file, so a file can safely be deleted
   * twice (for example by its offer and again when the town closes).
   *
   * @param townID The town the file was shared in
   * @param fileID The file's ID
   */
  async deleteFile(townID: string, fileID: FileID) {
    await fs.rm(this._filePath(townID, fileID), { force: true });
  }

  /**
   * Opens a stored file for a download link made by getDownloadURL
   *
   * @param townID The town ID from the link
   * @param fileID The file ID from the link
   * @param expires The expiry time from the link, in epoch seconds
   * @param signature The signature from the link
   * @returns A stream of the file's contents
   * @throws InvalidParametersError if the link was not made by this storage, was altered, or
   *         has expired
   */
  openDownload(townID: string, fileID: FileID, expires: number, signature: string): ReadStream {
    const expected = Buffer.from(this._sign(townID, fileID, expires));
    const provided = Buffer.from(signature);
    if (
      expires * 1000 < Date.now() ||
      provided.length !== expected.length ||
      !timingSafeEqual(provided, expected)
    ) {
      throw new InvalidParametersError(INVALID_DOWNLOAD_LINK_MESSAGE);
    }
    return createReadStream(this._filePath(townID, fileID));
  }

  private _sign(townID: string, fileID: FileID, expires: number): string {
    return createHmac('sha256', this._secret)
      .update(`${townID}/${fileID}:${expires}`)
      .digest('base64url');
  }

  /** Where a file is stored. Refuses IDs that would point outside the storage folder. */
  private _filePath(townID: string, fileID: FileID): string {
    const filePath = path.resolve(this._directory, townID, fileID);
    if (!filePath.startsWith(this._directory + path.sep)) {
      throw new InvalidParametersError(INVALID_FILE_PATH_MESSAGE);
    }
    return filePath;
  }
}
