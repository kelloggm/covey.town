// Written with Claude Code (AI-assisted); transcript available on request
import { ReadStream } from 'fs';
import * as fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { bufferContents, diskContents } from './FileContents';
import { DOWNLOAD_URL_TTL_SECONDS } from './IFileStorage';
import InvalidParametersError from './InvalidParametersError';
import LocalFileStorage, {
  INVALID_DOWNLOAD_LINK_MESSAGE,
  INVALID_FILE_PATH_MESSAGE,
} from './LocalFileStorage';

async function readAll(stream: ReadStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Splits a download link into the arguments openDownload takes */
function parseDownloadURL(url: string) {
  const parsed = new URL(url, 'http://localhost');
  const [, towns, townID, files, fileID, content] = parsed.pathname.split('/');
  expect([towns, files, content]).toEqual(['towns', 'files', 'content']);
  return {
    townID: decodeURIComponent(townID),
    fileID: decodeURIComponent(fileID),
    expires: Number(parsed.searchParams.get('expires')),
    signature: parsed.searchParams.get('signature') as string,
  };
}

describe('LocalFileStorage', () => {
  const contents = Buffer.from('shared notes');
  let directory: string;
  let storage: LocalFileStorage;

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'covey-town-files-test-'));
    storage = new LocalFileStorage(directory);
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.rm(directory, { recursive: true, force: true });
  });

  describe('saveFile', () => {
    it('opens stored contents for a preview and rejects a missing file', async () => {
      await storage.saveFile('town1', 'file1', bufferContents(contents));
      expect(await readAll(await storage.openFile('town1', 'file1'))).toEqual(contents);
      await expect(storage.openFile('town1', 'missing')).rejects.toThrow();
    });

    it('stores the contents under the town and file IDs', async () => {
      await storage.saveFile('town1', 'file1', bufferContents(contents));
      expect(await fs.readFile(path.join(directory, 'town1', 'file1'))).toEqual(contents);
    });
    // Written with Claude Code (AI-assisted); transcript available on request
    it('copies a file from disk, such as a temporary upload', async () => {
      const upload = path.join(directory, 'upload.tmp');
      await fs.writeFile(upload, contents);
      await storage.saveFile('town1', 'file1', diskContents(upload, contents.length));
      expect(await fs.readFile(path.join(directory, 'town1', 'file1'))).toEqual(contents);
    });
    it('refuses IDs that would point outside the storage folder', async () => {
      await expect(storage.saveFile('..', 'escaped', bufferContents(contents))).rejects.toThrow(
        INVALID_FILE_PATH_MESSAGE,
      );
      await expect(
        storage.saveFile('town1', '../../escaped', bufferContents(contents)),
      ).rejects.toThrow(InvalidParametersError);
    });
  });

  describe('download links', () => {
    beforeEach(async () => {
      await storage.saveFile('town1', 'file1', bufferContents(contents));
    });
    it('opens the file through a link from getDownloadURL', async () => {
      const link = parseDownloadURL(await storage.getDownloadURL('town1', 'file1'));
      expect(link.townID).toBe('town1');
      expect(link.fileID).toBe('file1');
      const stream = storage.openDownload(link.townID, link.fileID, link.expires, link.signature);
      expect(await readAll(stream)).toEqual(contents);
    });
    it('makes links that expire after DOWNLOAD_URL_TTL_SECONDS', async () => {
      const now = Date.now();
      jest.spyOn(Date, 'now').mockReturnValue(now);
      const link = parseDownloadURL(await storage.getDownloadURL('town1', 'file1'));
      expect(link.expires).toBe(Math.floor(now / 1000) + DOWNLOAD_URL_TTL_SECONDS);

      jest.spyOn(Date, 'now').mockReturnValue(link.expires * 1000);
      expect(() =>
        storage.openDownload(link.townID, link.fileID, link.expires, link.signature).destroy(),
      ).not.toThrow();

      jest.spyOn(Date, 'now').mockReturnValue(link.expires * 1000 + 1);
      expect(() =>
        storage.openDownload(link.townID, link.fileID, link.expires, link.signature),
      ).toThrow(INVALID_DOWNLOAD_LINK_MESSAGE);
    });
    it('rejects a link with an altered signature', async () => {
      const link = parseDownloadURL(await storage.getDownloadURL('town1', 'file1'));
      const altered = `${link.signature[0] === 'A' ? 'B' : 'A'}${link.signature.slice(1)}`;
      expect(() => storage.openDownload(link.townID, link.fileID, link.expires, altered)).toThrow(
        INVALID_DOWNLOAD_LINK_MESSAGE,
      );
      expect(() => storage.openDownload(link.townID, link.fileID, link.expires, '')).toThrow(
        INVALID_DOWNLOAD_LINK_MESSAGE,
      );
    });
    it('rejects a link whose expiry time was extended', async () => {
      const link = parseDownloadURL(await storage.getDownloadURL('town1', 'file1'));
      expect(() =>
        storage.openDownload(link.townID, link.fileID, link.expires + 3600, link.signature),
      ).toThrow(INVALID_DOWNLOAD_LINK_MESSAGE);
    });
    it('rejects a link that was signed for a different file', async () => {
      await storage.saveFile('town1', 'file2', bufferContents(contents));
      const link = parseDownloadURL(await storage.getDownloadURL('town1', 'file1'));
      expect(() => storage.openDownload('town1', 'file2', link.expires, link.signature)).toThrow(
        INVALID_DOWNLOAD_LINK_MESSAGE,
      );
    });
    it('rejects a link made by a storage with a different secret', async () => {
      const link = parseDownloadURL(await storage.getDownloadURL('town1', 'file1'));
      const otherStorage = new LocalFileStorage(directory);
      expect(() =>
        otherStorage.openDownload(link.townID, link.fileID, link.expires, link.signature),
      ).toThrow(INVALID_DOWNLOAD_LINK_MESSAGE);
    });
  });

  describe('deleteFile', () => {
    it('removes the stored file', async () => {
      await storage.saveFile('town1', 'file1', bufferContents(contents));
      await storage.deleteFile('town1', 'file1');
      await expect(fs.access(path.join(directory, 'town1', 'file1'))).rejects.toThrow();
    });
    it('does nothing if there is no such file', async () => {
      await expect(storage.deleteFile('town1', 'missing')).resolves.toBeUndefined();
    });
  });
});
