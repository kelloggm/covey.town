// AI-assistance disclaimer: Bulletin-board previews developed with OpenAI Codex assistance.
// Written with Claude Code (AI-assisted); transcript available on request
import { nanoid } from 'nanoid';
import { Readable } from 'stream';
import { FileID, PlayerID, SharedFile } from '../types/CoveyTownSocket';
import FileContents, { bufferContents } from './FileContents';
import { validateFile } from './FileValidation';
import IFileStorage from './IFileStorage';
import InvalidParametersError from './InvalidParametersError';
import LocalFileStorage, { INVALID_DOWNLOAD_LINK_MESSAGE } from './LocalFileStorage';

export const FILE_NOT_FOUND_MESSAGE = 'No such file';
// Written with Claude Code (AI-assisted); transcript available on request
/** Shown when a player asks for a file that was shared but has since been deleted */
export const FILE_NO_LONGER_AVAILABLE_MESSAGE = 'This file is no longer available';
export const NOT_STORED_LOCALLY_MESSAGE = 'Files are not stored on this server';

// Written with Claude Code (AI-assisted); transcript available on request
/** How much file storage one town may use at once, so one busy town can't fill the bucket */
export const MAX_TOWN_STORAGE_BYTES = 100 * 1024 * 1024;
export const TOWN_STORAGE_FULL_MESSAGE =
  'This town is out of space for shared files (100 MB). Delete an old post or drop first.';

/**
 * Keeps track of the files shared in each town, and stores their contents in an IFileStorage.
 * Like towns themselves, the list of files is kept only in memory.
 */
export default class FileStore {
  private static _instance: FileStore;

  private _storage: IFileStorage;

  /** The files shared in each town, by town ID and then by file ID */
  private _files = new Map<string, Map<FileID, SharedFile>>();

  /** Space held for uploads that are still being checked and stored, by town ID */
  private _reservedBytes = new Map<string, number>();

  private _maxTownStorageBytes: number;

  /**
   * Creates the singleton FileStore
   *
   * @param storage Where file contents are kept
   * @param maxTownStorageBytes How much storage each town may use (tests pass a smaller limit)
   */
  static initializeFileStore(storage: IFileStorage, maxTownStorageBytes = MAX_TOWN_STORAGE_BYTES) {
    FileStore._instance = new FileStore(storage, maxTownStorageBytes);
  }

  /**
   * Retrieve the singleton FileStore.
   *
   * There is only a single instance of the FileStore - it follows the singleton pattern
   */
  static getInstance(): FileStore {
    if (FileStore._instance === undefined) {
      throw new Error('FileStore must be initialized before getInstance is called');
    }
    return FileStore._instance;
  }

  private constructor(storage: IFileStorage, maxTownStorageBytes: number) {
    this._storage = storage;
    this._maxTownStorageBytes = maxTownStorageBytes;
  }

  /**
   * How much storage a town's files use, counting uploads that are still being stored
   *
   * @param townID The town to measure
   * @returns The total size in bytes
   */
  getTownStorageUsed(townID: string): number {
    let total = this._reservedBytes.get(townID) ?? 0;
    this._files.get(townID)?.forEach(file => {
      total += file.size;
    });
    return total;
  }

  /**
   * Validates an uploaded file and stores it to be shared in a town
   *
   * @param townID The town the file is shared in
   * @param uploaderID The player who uploaded the file
   * @param fileName The file name as reported by the browser
   * @param reportedMimeType The MIME type as reported by the browser
   * @param contents The file's contents, in memory or in a file on disk (such as an upload that
   *        multer saved to a temporary file)
   * @returns The stored file
   * @throws InvalidParametersError if the file is not allowed to be shared, or if storing it would
   *         take the town over its storage limit
   */
  async saveFile(
    townID: string,
    uploaderID: PlayerID,
    fileName: string,
    reportedMimeType: string,
    contents: Buffer | FileContents,
  ): Promise<SharedFile> {
    const upload = Buffer.isBuffer(contents) ? bufferContents(contents) : contents;
    // Hold the space before the slow part (checking and storing), so uploads that finish at the
    // same time can't go over the limit together
    if (this.getTownStorageUsed(townID) + upload.size > this._maxTownStorageBytes) {
      throw new InvalidParametersError(TOWN_STORAGE_FULL_MESSAGE);
    }
    this._reserve(townID, upload.size);
    try {
      const validated = await validateFile(fileName, reportedMimeType, upload);
      const file: SharedFile = {
        id: nanoid(),
        fileName: validated.fileName,
        mimeType: validated.mimeType,
        size: upload.size,
        uploaderID,
        createdAt: Date.now(),
      };
      await this._storage.saveFile(townID, file.id, upload, file.mimeType);
      let townFiles = this._files.get(townID);
      if (!townFiles) {
        townFiles = new Map();
        this._files.set(townID, townFiles);
      }
      townFiles.set(file.id, file);
      return { ...file };
    } finally {
      this._reserve(townID, -upload.size);
    }
  }

  /** Adds to (or, with a negative size, gives back) the space held for a town's uploads */
  private _reserve(townID: string, bytes: number): void {
    const reserved = (this._reservedBytes.get(townID) ?? 0) + bytes;
    if (reserved > 0) {
      this._reservedBytes.set(townID, reserved);
    } else {
      this._reservedBytes.delete(townID);
    }
  }

  /**
   * Finds a file shared in a town
   *
   * @param townID The town the file was shared in
   * @param fileID The file's ID
   * @returns A copy of the file, or undefined if there is no such file in this town
   */
  getFile(townID: string, fileID: FileID): SharedFile | undefined {
    const file = this._files.get(townID)?.get(fileID);
    return file && { ...file };
  }

  /**
   * Creates a link that downloads a file and stops working after a few minutes. Callers must check
   * that the player is allowed to download the file first.
   *
   * @param townID The town the file was shared in
   * @param fileID The file's ID
   * @returns The link, which may be relative to the town service
   * @throws InvalidParametersError if there is no such file in this town
   */
  async getDownloadURL(townID: string, fileID: FileID): Promise<string> {
    const file = this.getFile(townID, fileID);
    if (!file) {
      throw new InvalidParametersError(FILE_NOT_FOUND_MESSAGE);
    }
    return this._storage.getDownloadURL(townID, fileID, file.fileName, file.mimeType);
  }

  /** Streams verified preview formats. Callers must authorize the player's session first. */
  async openPreview(
    townID: string,
    fileID: FileID,
  ): Promise<{ file: SharedFile; contents: Readable }> {
    const file = this.getFile(townID, fileID);
    if (!file) throw new InvalidParametersError(FILE_NOT_FOUND_MESSAGE);
    if (!['image/png', 'image/jpeg', 'image/gif', 'application/pdf'].includes(file.mimeType)) {
      throw new InvalidParametersError('Previews are available for images and PDFs');
    }
    const contents = await this._storage.openFile(townID, fileID);
    return { file, contents };
  }

  /**
   * Opens a file for a download link made by getDownloadURL, when files are stored on this server
   * (with S3, the link goes straight to S3 instead)
   *
   * @param townID The town ID from the link
   * @param fileID The file ID from the link
   * @param expires The expiry time from the link, in epoch seconds
   * @param signature The signature from the link
   * @returns The file, and a stream of its contents
   * @throws InvalidParametersError if files are not stored on this server, or if the link is
   *         invalid, has expired, or is for a file that has been deleted
   */
  openLocalDownload(
    townID: string,
    fileID: FileID,
    expires: number,
    signature: string,
  ): { file: SharedFile; contents: Readable } {
    if (!(this._storage instanceof LocalFileStorage)) {
      throw new InvalidParametersError(NOT_STORED_LOCALLY_MESSAGE);
    }
    const file = this.getFile(townID, fileID);
    if (!file) {
      throw new InvalidParametersError(INVALID_DOWNLOAD_LINK_MESSAGE);
    }
    return { file, contents: this._storage.openDownload(townID, fileID, expires, signature) };
  }

  /**
   * Deletes a file shared in a town. Does nothing if there is no such file.
   *
   * @param townID The town the file was shared in
   * @param fileID The file's ID
   */
  async deleteFile(townID: string, fileID: FileID): Promise<void> {
    this._files.get(townID)?.delete(fileID);
    await this._storage.deleteFile(townID, fileID);
  }

  /**
   * Deletes every file shared in a town, for when the town closes
   *
   * @param townID The town that is closing
   */
  async deleteTownFiles(townID: string): Promise<void> {
    const townFiles = this._files.get(townID);
    this._files.delete(townID);
    if (townFiles) {
      await Promise.all(
        [...townFiles.keys()].map(fileID => this._storage.deleteFile(townID, fileID)),
      );
    }
  }
}
