// Written with Claude Code (AI-assisted); transcript available on request
import path from 'path';
import { TextDecoder } from 'util';
import yauzl from 'yauzl';
import FileContents, { bufferContents } from './FileContents';
import InvalidParametersError from './InvalidParametersError';

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

export const MAX_FILE_NAME_LENGTH = 255;

export const FILE_EMPTY_MESSAGE = 'File is empty';
export const FILE_TOO_LARGE_MESSAGE = 'File is larger than 10 MB';
export const FILE_TYPE_NOT_ALLOWED_MESSAGE =
  'File type is not allowed. Allowed types are PNG, JPEG, GIF, PDF, TXT, DOCX, and XLSX';
export const FILE_TYPE_MISMATCH_MESSAGE = "File type does not match the file's extension";
export const FILE_CONTENTS_MISMATCH_MESSAGE = "File contents do not match the file's type";

/** Largest [Content_Types].xml we will decompress, so a crafted archive cannot exhaust memory */
const MAX_CONTENT_TYPES_BYTES = 64 * 1024;

type ContentCheck = (contents: FileContents) => Promise<boolean>;

interface AllowedFileType {
  /** Expected media type for this supported file format. */
  mimeType: string;
  /** Checks the file contents against this format. */
  hasExpectedContents: ContentCheck;
}

const zipSignature = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

function startsWithAny(...signatures: Buffer[]): ContentCheck {
  // Only the first few bytes are read, however large the file is
  const longest = Math.max(...signatures.map(signature => signature.length));
  return async contents => {
    const start = await contents.readStart(longest);
    return signatures.some(signature => start.subarray(0, signature.length).equals(signature));
  };
}

/**
 * Plain text has no magic number, so check that it really is text: valid UTF-8 with no NUL bytes.
 * A NUL byte is legal UTF-8 but never appears in a real text file, while it appears in almost
 * every binary format, so it catches a renamed binary file that happens to decode as UTF-8.
 * The file is checked a chunk at a time, and the decoder carries a character split across two
 * chunks over to the next one.
 */
async function isPlainText(contents: FileContents): Promise<boolean> {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  try {
    for await (const chunk of contents.stream()) {
      const bytes = chunk as Buffer;
      if (bytes.includes(0)) {
        return false;
      }
      decoder.decode(bytes, { stream: true });
    }
    // Throws if the file ends partway through a character
    decoder.decode();
    return true;
  } catch {
    return false;
  }
}

/** What an Office package's directory says, read without decompressing its parts */
interface OfficePackage {
  /** The name of every entry in the archive */
  entryNames: Set<string>;
  /** [Content_Types].xml, or undefined if it is missing or larger than MAX_CONTENT_TYPES_BYTES */
  contentTypesXML?: string;
}

/**
 * Decompresses an archive entry as text, giving up (and resolving to undefined) once it grows
 * past maxBytes
 */
function readEntryUpTo(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  maxBytes: number,
): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    // The directory says how big the entry is, so skip one that is obviously too large
    if (entry.uncompressedSize > maxBytes) {
      resolve(undefined);
      return;
    }
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) {
        reject(err ?? new Error('Could not read archive entry'));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      stream
        .on('data', (chunk: Buffer) => {
          // Count what is actually decompressed too, in case the directory lied about the size
          size += chunk.length;
          if (size > maxBytes) {
            stream.destroy();
            resolve(undefined);
            return;
          }
          chunks.push(chunk);
        })
        .on('error', reject)
        .on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    });
  });
}

/**
 * Walks an archive's directory one entry at a time, noting every entry's name and decompressing
 * only [Content_Types].xml. With a file on disk, nothing else in the archive is read.
 */
function readOfficePackage(zip: yauzl.ZipFile): Promise<OfficePackage> {
  return new Promise((resolve, reject) => {
    const entryNames = new Set<string>();
    let contentTypesXML: string | undefined;
    zip.on('entry', (entry: yauzl.Entry) => {
      entryNames.add(entry.fileName);
      if (entry.fileName === '[Content_Types].xml') {
        readEntryUpTo(zip, entry, MAX_CONTENT_TYPES_BYTES).then(xml => {
          contentTypesXML = xml;
          zip.readEntry();
        }, reject);
      } else {
        zip.readEntry();
      }
    });
    zip.on('end', () => resolve({ entryNames, contentTypesXML }));
    zip.on('error', reject);
    zip.readEntry();
  });
}

/**
 * DOCX and XLSX files are ZIP archives, so the ZIP signature alone proves nothing. Instead, check
 * for the parts every Office Open XML package has, and that the package declares the expected
 * main document type. Macro-enabled files (.docm, .xlsm) declare a different type, so they fail.
 */
function isOfficeDocument(mainPartName: string, mainContentType: string): ContentCheck {
  return async contents => {
    if (!(await contents.readStart(zipSignature.length)).equals(zipSignature)) {
      return false;
    }
    let zip: yauzl.ZipFile | undefined;
    try {
      zip = await contents.openZip();
      const { entryNames, contentTypesXML } = await readOfficePackage(zip);
      if (
        !entryNames.has('[Content_Types].xml') ||
        !entryNames.has('_rels/.rels') ||
        !entryNames.has(mainPartName)
      ) {
        return false;
      }
      return contentTypesXML?.includes(`ContentType="${mainContentType}"`) ?? false;
    } catch {
      return false;
    } finally {
      zip?.close();
    }
  };
}

const jpeg: AllowedFileType = {
  mimeType: 'image/jpeg',
  hasExpectedContents: startsWithAny(Buffer.from([0xff, 0xd8, 0xff])),
};

/** Every file type that can be shared, keyed by lowercase file extension */
const allowedFileTypes = new Map<string, AllowedFileType>([
  [
    'png',
    {
      mimeType: 'image/png',
      hasExpectedContents: startsWithAny(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ),
    },
  ],
  ['jpg', jpeg],
  ['jpeg', jpeg],
  [
    'gif',
    {
      mimeType: 'image/gif',
      hasExpectedContents: startsWithAny(Buffer.from('GIF87a'), Buffer.from('GIF89a')),
    },
  ],
  [
    'pdf',
    { mimeType: 'application/pdf', hasExpectedContents: startsWithAny(Buffer.from('%PDF-')) },
  ],
  ['txt', { mimeType: 'text/plain', hasExpectedContents: isPlainText }],
  [
    'docx',
    {
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      hasExpectedContents: isOfficeDocument(
        'word/document.xml',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
      ),
    },
  ],
  [
    'xlsx',
    {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      hasExpectedContents: isOfficeDocument(
        'xl/workbook.xml',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
      ),
    },
  ],
]);

/**
 * Makes an uploaded file's name safe to store and to send back in a download header: drops any
 * directory part and control characters, and shortens it to MAX_FILE_NAME_LENGTH while keeping
 * the extension.
 *
 * @param fileName The file name as reported by the browser
 * @returns The cleaned file name, which may be empty if nothing usable was left
 */
export function sanitizeFileName(fileName: string): string {
  const baseName = path.posix.basename(fileName.replace(/\\/g, '/'));
  const cleaned = [...baseName]
    .filter(character => character >= ' ' && character !== '\u007f')
    .join('')
    .trim();
  if (cleaned.length <= MAX_FILE_NAME_LENGTH) {
    return cleaned;
  }
  const extension = path.extname(cleaned);
  return cleaned.slice(0, MAX_FILE_NAME_LENGTH - extension.length) + extension;
}

/**
 * Builds a Content-Disposition header value that makes the browser download a file (rather than
 * display or run it) under the given name. Uses RFC 5987 encoding so any name is safe to send.
 *
 * @param fileName The name the downloaded file should have
 */
export function attachmentDisposition(fileName: string): string {
  const encodedName = encodeURIComponent(fileName).replace(
    /['()*]/g,
    character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename*=UTF-8''${encodedName}`;
}

/**
 * Checks that an uploaded file may be shared: it is not empty or larger than
 * MAX_FILE_SIZE_BYTES, its extension is an allowed type, the type reported by the browser matches
 * that extension, and its contents really are of that type.
 *
 * @param fileName The file name as reported by the browser
 * @param reportedMimeType The MIME type as reported by the browser
 * @param contents The file's contents, in memory or in a file on disk. Only as much of a file as
 *        each check needs is read.
 * @returns The sanitized file name and the verified MIME type
 * @throws InvalidParametersError with a message saying which check failed
 */
export async function validateFile(
  fileName: string,
  reportedMimeType: string,
  contents: Buffer | FileContents,
): Promise<{ fileName: string; mimeType: string }> {
  const file = Buffer.isBuffer(contents) ? bufferContents(contents) : contents;
  if (file.size === 0) {
    throw new InvalidParametersError(FILE_EMPTY_MESSAGE);
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new InvalidParametersError(FILE_TOO_LARGE_MESSAGE);
  }
  const cleanedName = sanitizeFileName(fileName);
  const fileType = allowedFileTypes.get(path.extname(cleanedName).slice(1).toLowerCase());
  if (!fileType) {
    throw new InvalidParametersError(FILE_TYPE_NOT_ALLOWED_MESSAGE);
  }
  if (reportedMimeType.split(';')[0].trim().toLowerCase() !== fileType.mimeType) {
    throw new InvalidParametersError(FILE_TYPE_MISMATCH_MESSAGE);
  }
  if (!(await fileType.hasExpectedContents(file))) {
    throw new InvalidParametersError(FILE_CONTENTS_MISMATCH_MESSAGE);
  }
  return { fileName: cleanedName, mimeType: fileType.mimeType };
}
