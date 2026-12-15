// AI-assistance disclaimer: Bulletin-board previews developed with OpenAI Codex assistance.
// Written with Claude Code (AI-assisted); transcript available on request
import { Readable } from 'stream';
import { FileID } from '../types/CoveyTownSocket';
import FileContents from './FileContents';

/** How long a download link works for */
export const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;

/**
 * Where the contents of shared files are kept. Each file belongs to one town, and is identified
 * within that town by its file ID.
 */
export default interface IFileStorage {
  /** Reads bytes after the caller has authorized access, used for inline previews. */
  openFile(townID: string, fileID: FileID): Promise<Readable>;

  /**
   * Stores a file's contents, replacing any file already stored under the same IDs
   *
   * @param townID The town the file was shared in
   * @param fileID The file's ID
   * @param contents The file's contents, which have already been validated. They are streamed
   *        into storage, so a large upload is never held in memory all at once.
   * @param mimeType The file's verified MIME type
   */
  saveFile(townID: string, fileID: FileID, contents: FileContents, mimeType: string): Promise<void>;

  /**
   * Creates a link that downloads a stored file under the given name, and that stops working
   * after DOWNLOAD_URL_TTL_SECONDS. The link may be relative to the town service.
   *
   * @param townID The town the file was shared in
   * @param fileID The file's ID
   * @param fileName The name the downloaded file should have
   * @param mimeType The file's verified MIME type
   */
  getDownloadURL(
    townID: string,
    fileID: FileID,
    fileName: string,
    mimeType: string,
  ): Promise<string>;

  /**
   * Deletes a stored file. Does nothing if there is no such file.
   *
   * @param townID The town the file was shared in
   * @param fileID The file's ID
   */
  deleteFile(townID: string, fileID: FileID): Promise<void>;
}
