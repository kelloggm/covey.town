// Written with Claude Code (AI-assisted); transcript available on request
import { createReadStream, promises as fs } from 'fs';
import { Readable } from 'stream';
import yauzl from 'yauzl';

/**
 * The bytes of an uploaded file, wherever they are kept. Uploads are written to a temporary file so
 * that the server never holds a whole file in memory, while tests and older callers can still pass
 * a
 * Buffer. Validation and storage only use these methods, so they work the same way for both.
 */
export default interface FileContents {
  /** The file's size in bytes */
  readonly size: number;

  /**
   * Reads the first bytes of the file, which is all that a file signature check needs
   *
   * @param length How many bytes to read
   * @returns Up to `length` bytes, or fewer if the file is shorter
   */
  readStart(length: number): Promise<Buffer>;

  /** Streams the whole file, a chunk at a time */
  stream(): Readable;

  /**
   * Opens the file as a ZIP archive. Entries are read one at a time (yauzl's `lazyEntries`), so
   * only
   * the archive's directory and the entries that are asked for are ever read.
   *
   * @returns The open archive. The caller must close it.
   * @throws an Error if the file is not a valid ZIP archive
   */
  openZip(): Promise<yauzl.ZipFile>;
}

/** Turns yauzl's callback into a promise, treating a missing archive as an error */
function zipFromCallback(
  open: (callback: (err: Error | null, zip?: yauzl.ZipFile) => void) => void,
): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    open((err, zip) => {
      if (err || !zip) {
        reject(err ?? new Error('Could not open ZIP archive'));
      } else {
        resolve(zip);
      }
    });
  });
}

/**
 * Wraps a file that is already in memory
 *
 * @param buffer The file's contents
 * @returns The contents, read from the buffer
 */
export function bufferContents(buffer: Buffer): FileContents {
  return {
    size: buffer.length,
    readStart: async length => buffer.subarray(0, length),
    stream: () => Readable.from([buffer]),
    openZip: () =>
      zipFromCallback(callback => yauzl.fromBuffer(buffer, { lazyEntries: true }, callback)),
  };
}

/**
 * Wraps a file on disk, such as an upload that multer saved to a temporary file. Nothing is read
 * until a method asks for it.
 *
 * @param filePath Where the file is stored
 * @param size The file's size in bytes
 * @returns The contents, read from the file
 */
export function diskContents(filePath: string, size: number): FileContents {
  return {
    size,
    readStart: async length => {
      const handle = await fs.open(filePath, 'r');
      try {
        const start = Buffer.alloc(Math.min(length, size));
        const { bytesRead } = await handle.read(start, 0, start.length, 0);
        return start.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    },
    stream: () => createReadStream(filePath),
    openZip: () =>
      zipFromCallback(callback => yauzl.open(filePath, { lazyEntries: true }, callback)),
  };
}
