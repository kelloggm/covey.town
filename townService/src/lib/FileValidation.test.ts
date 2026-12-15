// Written with Claude Code (AI-assisted); transcript available on request
import * as fs from 'fs/promises';
import JSZip from 'jszip';
import os from 'os';
import path from 'path';
import FileContents, { diskContents } from './FileContents';
import InvalidParametersError from './InvalidParametersError';
import {
  attachmentDisposition,
  FILE_CONTENTS_MISMATCH_MESSAGE,
  FILE_EMPTY_MESSAGE,
  FILE_TOO_LARGE_MESSAGE,
  FILE_TYPE_MISMATCH_MESSAGE,
  FILE_TYPE_NOT_ALLOWED_MESSAGE,
  MAX_FILE_NAME_LENGTH,
  MAX_FILE_SIZE_BYTES,
  sanitizeFileName,
  validateFile,
} from './FileValidation';

const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DOCX_MAIN_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const XLSX_MAIN_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const pdf = Buffer.from('%PDF-1.7\n%%EOF');

/** Builds a minimal Office Open XML package with the given main part and main content type */
async function officePackage(
  mainPartName: string,
  mainContentType: string,
  { includeRels = true, includeMainPart = true } = {},
): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types>' +
      `<Override PartName="/${mainPartName}" ContentType="${mainContentType}"/></Types>`,
  );
  if (includeRels) {
    zip.file('_rels/.rels', '<Relationships/>');
  }
  if (includeMainPart) {
    zip.file(mainPartName, '<document/>');
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function expectRejection(promise: Promise<unknown>, message: string) {
  await expect(promise).rejects.toThrow(InvalidParametersError);
  await expect(promise).rejects.toThrow(message);
}

describe('FileValidation', () => {
  describe('validateFile', () => {
    describe('accepts every allowed type', () => {
      it.each([
        ['photo.png', 'image/png', png],
        ['photo.jpg', 'image/jpeg', jpeg],
        ['photo.JPEG', 'image/jpeg', jpeg],
        ['anim.gif', 'image/gif', Buffer.from('GIF89a....')],
        ['old.gif', 'image/gif', Buffer.from('GIF87a....')],
        ['notes.pdf', 'application/pdf', pdf],
        ['notes.txt', 'text/plain', Buffer.from('héllo wörld\n')],
      ])('%s', async (fileName, mimeType, contents) => {
        await expect(validateFile(fileName, mimeType, contents)).resolves.toEqual({
          fileName,
          mimeType,
        });
      });
      it('docx', async () => {
        const contents = await officePackage('word/document.xml', DOCX_MAIN_TYPE);
        await expect(validateFile('essay.docx', DOCX_MIME_TYPE, contents)).resolves.toEqual({
          fileName: 'essay.docx',
          mimeType: DOCX_MIME_TYPE,
        });
      });
      it('xlsx', async () => {
        const contents = await officePackage('xl/workbook.xml', XLSX_MAIN_TYPE);
        await expect(validateFile('grades.xlsx', XLSX_MIME_TYPE, contents)).resolves.toEqual({
          fileName: 'grades.xlsx',
          mimeType: XLSX_MIME_TYPE,
        });
      });
    });

    it('ignores parameters and case in the reported MIME type', async () => {
      await expect(
        validateFile('notes.txt', 'Text/Plain; charset=UTF-8', Buffer.from('hi')),
      ).resolves.toEqual({ fileName: 'notes.txt', mimeType: 'text/plain' });
    });
    it('returns the sanitized file name', async () => {
      await expect(validateFile('../../etc/photo.png', 'image/png', png)).resolves.toEqual({
        fileName: 'photo.png',
        mimeType: 'image/png',
      });
    });

    describe('size', () => {
      it('rejects an empty file', async () => {
        await expectRejection(
          validateFile('a.txt', 'text/plain', Buffer.alloc(0)),
          FILE_EMPTY_MESSAGE,
        );
      });
      it('accepts a file of exactly the maximum size', async () => {
        const contents = Buffer.alloc(MAX_FILE_SIZE_BYTES, 'a');
        await expect(validateFile('a.txt', 'text/plain', contents)).resolves.toBeDefined();
      });
      it('rejects a file over the maximum size', async () => {
        const contents = Buffer.alloc(MAX_FILE_SIZE_BYTES + 1, 'a');
        await expectRejection(
          validateFile('a.txt', 'text/plain', contents),
          FILE_TOO_LARGE_MESSAGE,
        );
      });
    });

    describe('type', () => {
      it.each([
        'virus.exe',
        'page.html',
        'image.svg',
        'macro.docm',
        'noextension',
        'file.constructor',
      ])('rejects %s', async fileName => {
        await expectRejection(
          validateFile(fileName, 'application/octet-stream', png),
          FILE_TYPE_NOT_ALLOWED_MESSAGE,
        );
      });
      it('rejects a reported MIME type that does not match the extension', async () => {
        await expectRejection(
          validateFile('photo.png', 'image/jpeg', png),
          FILE_TYPE_MISMATCH_MESSAGE,
        );
      });
      it('rejects a missing reported MIME type', async () => {
        await expectRejection(validateFile('photo.png', '', png), FILE_TYPE_MISMATCH_MESSAGE);
      });
    });

    describe('contents', () => {
      it('rejects a PNG renamed to .pdf', async () => {
        await expectRejection(
          validateFile('notes.pdf', 'application/pdf', png),
          FILE_CONTENTS_MISMATCH_MESSAGE,
        );
      });
      it('rejects a PDF renamed to .jpg', async () => {
        await expectRejection(
          validateFile('photo.jpg', 'image/jpeg', pdf),
          FILE_CONTENTS_MISMATCH_MESSAGE,
        );
      });
      it('rejects a text file containing a NUL byte', async () => {
        await expectRejection(
          validateFile('notes.txt', 'text/plain', Buffer.from('ab\0cd')),
          FILE_CONTENTS_MISMATCH_MESSAGE,
        );
      });
      it('rejects a text file that is not valid UTF-8', async () => {
        await expectRejection(
          validateFile('notes.txt', 'text/plain', Buffer.from([0x68, 0x69, 0xc3, 0x28])),
          FILE_CONTENTS_MISMATCH_MESSAGE,
        );
      });
      it('rejects a plain ZIP archive named .docx', async () => {
        const zip = new JSZip();
        zip.file('readme.txt', 'not a document');
        const contents = await zip.generateAsync({ type: 'nodebuffer' });
        await expectRejection(
          validateFile('essay.docx', DOCX_MIME_TYPE, contents),
          FILE_CONTENTS_MISMATCH_MESSAGE,
        );
      });
      it('rejects a package without its main part', async () => {
        const contents = await officePackage('word/document.xml', DOCX_MAIN_TYPE, {
          includeMainPart: false,
        });
        await expectRejection(
          validateFile('essay.docx', DOCX_MIME_TYPE, contents),
          FILE_CONTENTS_MISMATCH_MESSAGE,
        );
      });
      it('rejects a package without its relationships part', async () => {
        const contents = await officePackage('xl/workbook.xml', XLSX_MAIN_TYPE, {
          includeRels: false,
        });
        await expectRejection(
          validateFile('grades.xlsx', XLSX_MIME_TYPE, contents),
          FILE_CONTENTS_MISMATCH_MESSAGE,
        );
      });
      it('rejects a macro-enabled document renamed to .docx', async () => {
        const contents = await officePackage(
          'word/document.xml',
          'application/vnd.ms-word.document.macroEnabled.main+xml',
        );
        await expectRejection(
          validateFile('essay.docx', DOCX_MIME_TYPE, contents),
          FILE_CONTENTS_MISMATCH_MESSAGE,
        );
      });
      it('rejects a spreadsheet renamed to .docx', async () => {
        const contents = await officePackage('xl/workbook.xml', XLSX_MAIN_TYPE);
        await expectRejection(
          validateFile('essay.docx', DOCX_MIME_TYPE, contents),
          FILE_CONTENTS_MISMATCH_MESSAGE,
        );
      });
      it('rejects a corrupt archive', async () => {
        const contents = await officePackage('word/document.xml', DOCX_MAIN_TYPE);
        await expectRejection(
          validateFile('essay.docx', DOCX_MIME_TYPE, contents.subarray(0, contents.length / 2)),
          FILE_CONTENTS_MISMATCH_MESSAGE,
        );
      });
      it('rejects a package whose content types part is too large to read', async () => {
        const zip = new JSZip();
        zip.file(
          '[Content_Types].xml',
          `<Types>${' '.repeat(100 * 1024)}<Default ContentType="${DOCX_MAIN_TYPE}"/></Types>`,
        );
        zip.file('_rels/.rels', '<Relationships/>');
        zip.file('word/document.xml', '<document/>');
        const contents = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
        await expectRejection(
          validateFile('essay.docx', DOCX_MIME_TYPE, contents),
          FILE_CONTENTS_MISMATCH_MESSAGE,
        );
      });
    });
  });

  // Written with Claude Code (AI-assisted); transcript available on request
  describe('validateFile reading from a file on disk', () => {
    let directory: string;
    /** Larger than a read stream's 64 KB chunks, so these files are checked in several chunks */
    const multiChunkBytes = 200 * 1024;

    beforeAll(async () => {
      directory = await fs.mkdtemp(path.join(os.tmpdir(), 'file-validation-test-'));
    });
    afterAll(async () => {
      await fs.rm(directory, { recursive: true, force: true });
    });

    async function onDisk(contents: Buffer): Promise<FileContents> {
      const filePath = path.join(directory, `${Math.random()}`);
      await fs.writeFile(filePath, contents);
      return diskContents(filePath, contents.length);
    }

    it('accepts a file whose start matches its type', async () => {
      await expect(validateFile('photo.png', 'image/png', await onDisk(png))).resolves.toEqual({
        fileName: 'photo.png',
        mimeType: 'image/png',
      });
    });
    it('rejects a file whose start does not match its type', async () => {
      await expectRejection(
        validateFile('notes.pdf', 'application/pdf', await onDisk(png)),
        FILE_CONTENTS_MISMATCH_MESSAGE,
      );
    });
    it('accepts long text with a character split across two chunks', async () => {
      // 'é' is two bytes; an odd number of ASCII bytes first puts one on the 64 KB boundary
      const text = Buffer.from(`${'a'.repeat(64 * 1024 - 1)}${'é'.repeat(multiChunkBytes)}`);
      await expect(validateFile('long.txt', 'text/plain', await onDisk(text))).resolves.toEqual({
        fileName: 'long.txt',
        mimeType: 'text/plain',
      });
    });
    it('rejects text with a NUL byte in a later chunk', async () => {
      const text = Buffer.alloc(multiChunkBytes, 'a');
      text[multiChunkBytes - 10] = 0;
      await expectRejection(
        validateFile('notes.txt', 'text/plain', await onDisk(text)),
        FILE_CONTENTS_MISMATCH_MESSAGE,
      );
    });
    it('rejects text that ends partway through a character', async () => {
      const text = Buffer.concat([Buffer.from('caf'), Buffer.from('é').subarray(0, 1)]);
      await expectRejection(
        validateFile('notes.txt', 'text/plain', await onDisk(text)),
        FILE_CONTENTS_MISMATCH_MESSAGE,
      );
    });
    it('rejects an empty file', async () => {
      await expectRejection(
        validateFile('notes.txt', 'text/plain', await onDisk(Buffer.alloc(0))),
        FILE_EMPTY_MESSAGE,
      );
    });
    it('accepts a docx and an xlsx', async () => {
      const docx = await onDisk(await officePackage('word/document.xml', DOCX_MAIN_TYPE));
      const xlsx = await onDisk(await officePackage('xl/workbook.xml', XLSX_MAIN_TYPE));
      await expect(validateFile('essay.docx', DOCX_MIME_TYPE, docx)).resolves.toEqual({
        fileName: 'essay.docx',
        mimeType: DOCX_MIME_TYPE,
      });
      await expect(validateFile('grades.xlsx', XLSX_MIME_TYPE, xlsx)).resolves.toEqual({
        fileName: 'grades.xlsx',
        mimeType: XLSX_MIME_TYPE,
      });
    });
    it('rejects a spreadsheet renamed to .docx', async () => {
      const xlsx = await onDisk(await officePackage('xl/workbook.xml', XLSX_MAIN_TYPE));
      await expectRejection(
        validateFile('essay.docx', DOCX_MIME_TYPE, xlsx),
        FILE_CONTENTS_MISMATCH_MESSAGE,
      );
    });
    it('rejects a corrupt archive', async () => {
      const zip = await officePackage('word/document.xml', DOCX_MAIN_TYPE);
      const truncated = await onDisk(zip.subarray(0, zip.length - 30));
      await expectRejection(
        validateFile('essay.docx', DOCX_MIME_TYPE, truncated),
        FILE_CONTENTS_MISMATCH_MESSAGE,
      );
    });
  });

  describe('sanitizeFileName', () => {
    it('removes directories from both kinds of path', () => {
      expect(sanitizeFileName('/home/me/notes.txt')).toBe('notes.txt');
      expect(sanitizeFileName('C:\\Users\\me\\notes.txt')).toBe('notes.txt');
    });
    it('removes control characters and surrounding spaces', () => {
      expect(sanitizeFileName(' no\ttes\u0000.t\u007fxt ')).toBe('notes.txt');
    });
    it('shortens long names but keeps the extension', () => {
      const sanitized = sanitizeFileName(`${'a'.repeat(300)}.pdf`);
      expect(sanitized).toHaveLength(MAX_FILE_NAME_LENGTH);
      expect(sanitized.endsWith('.pdf')).toBe(true);
    });
  });

  describe('attachmentDisposition', () => {
    it('encodes the file name so any characters are safe in the header', () => {
      expect(attachmentDisposition('my "notes" (v2)*.pdf')).toBe(
        "attachment; filename*=UTF-8''my%20%22notes%22%20%28v2%29%2A.pdf",
      );
    });
  });
});
