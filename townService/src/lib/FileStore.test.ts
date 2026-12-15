// Written with Claude Code (AI-assisted); transcript available on request
import * as fs from 'fs/promises';
import { mock, MockProxy } from 'jest-mock-extended';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { diskContents } from './FileContents';
import FileStore, {
  FILE_NOT_FOUND_MESSAGE,
  MAX_TOWN_STORAGE_BYTES,
  NOT_STORED_LOCALLY_MESSAGE,
  TOWN_STORAGE_FULL_MESSAGE,
} from './FileStore';
import { FILE_TYPE_NOT_ALLOWED_MESSAGE } from './FileValidation';
import IFileStorage from './IFileStorage';
import LocalFileStorage, { INVALID_DOWNLOAD_LINK_MESSAGE } from './LocalFileStorage';

const notes = Buffer.from('shared notes');

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

describe('FileStore', () => {
  let storage: MockProxy<IFileStorage>;
  let fileStore: FileStore;

  beforeEach(() => {
    storage = mock<IFileStorage>();
    FileStore.initializeFileStore(storage);
    fileStore = FileStore.getInstance();
  });

  it('getInstance returns the store made by the latest initializeFileStore', () => {
    expect(FileStore.getInstance()).toBe(fileStore);
    FileStore.initializeFileStore(mock<IFileStorage>());
    expect(FileStore.getInstance()).not.toBe(fileStore);
  });

  describe('saveFile', () => {
    it('stores a valid file and returns its details', async () => {
      const file = await fileStore.saveFile(
        'town1',
        'player1',
        'dir/notes.txt',
        'text/plain',
        notes,
      );
      expect(file).toMatchObject({
        fileName: 'notes.txt',
        mimeType: 'text/plain',
        size: notes.length,
        uploaderID: 'player1',
      });
      expect(file.id).toBeTruthy();
      expect(storage.saveFile).toHaveBeenCalledWith(
        'town1',
        file.id,
        expect.objectContaining({ size: notes.length }),
        'text/plain',
      );
      expect(fileStore.getFile('town1', file.id)).toEqual(file);
    });
    it('gives each file a different ID', async () => {
      const first = await fileStore.saveFile('town1', 'player1', 'a.txt', 'text/plain', notes);
      const second = await fileStore.saveFile('town1', 'player1', 'a.txt', 'text/plain', notes);
      expect(first.id).not.toBe(second.id);
    });
    // Written with Claude Code (AI-assisted); transcript available on request
    it('stores a file read from disk, such as a temporary upload', async () => {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'file-store-test-'));
      try {
        const upload = path.join(directory, 'upload.tmp');
        await fs.writeFile(upload, notes);
        const contents = diskContents(upload, notes.length);
        const file = await fileStore.saveFile(
          'town1',
          'player1',
          'notes.txt',
          'text/plain',
          contents,
        );
        expect(file).toMatchObject({ fileName: 'notes.txt', size: notes.length });
        expect(storage.saveFile).toHaveBeenCalledWith('town1', file.id, contents, 'text/plain');
      } finally {
        await fs.rm(directory, { recursive: true, force: true });
      }
    });
    it('rejects an invalid file without storing it', async () => {
      await expect(
        fileStore.saveFile('town1', 'player1', 'virus.exe', 'text/plain', notes),
      ).rejects.toThrow(FILE_TYPE_NOT_ALLOWED_MESSAGE);
      expect(storage.saveFile).not.toHaveBeenCalled();
    });
    it('does not record the file if storing it fails', async () => {
      storage.saveFile.mockRejectedValue(new Error('S3 is down'));
      await expect(
        fileStore.saveFile('town1', 'player1', 'notes.txt', 'text/plain', notes),
      ).rejects.toThrow('S3 is down');
      const savedID = storage.saveFile.mock.calls[0][1];
      expect(fileStore.getFile('town1', savedID)).toBeUndefined();
    });
  });

  describe('getFile', () => {
    it('only finds a file in the town it was shared in', async () => {
      const file = await fileStore.saveFile('town1', 'player1', 'notes.txt', 'text/plain', notes);
      expect(fileStore.getFile('town2', file.id)).toBeUndefined();
      expect(fileStore.getFile('town1', 'missing')).toBeUndefined();
    });
    it('returns a copy that cannot change the stored file', async () => {
      const file = await fileStore.saveFile('town1', 'player1', 'notes.txt', 'text/plain', notes);
      (fileStore.getFile('town1', file.id) as { fileName: string }).fileName = 'changed.txt';
      expect(fileStore.getFile('town1', file.id)?.fileName).toBe('notes.txt');
    });
  });

  describe('getDownloadURL', () => {
    it('asks the storage for a link with the file name and type', async () => {
      storage.getDownloadURL.mockResolvedValue('https://example.com/download');
      const file = await fileStore.saveFile('town1', 'player1', 'notes.txt', 'text/plain', notes);
      await expect(fileStore.getDownloadURL('town1', file.id)).resolves.toBe(
        'https://example.com/download',
      );
      expect(storage.getDownloadURL).toHaveBeenCalledWith(
        'town1',
        file.id,
        'notes.txt',
        'text/plain',
      );
    });
    it('rejects a file that does not exist in the town', async () => {
      await expect(fileStore.getDownloadURL('town1', 'missing')).rejects.toThrow(
        FILE_NOT_FOUND_MESSAGE,
      );
    });
  });

  // Written with Claude Code (AI-assisted); transcript available on request
  describe('storage limit per town', () => {
    const tenBytes = Buffer.from('0123456789');
    const save = (townID: string, contents = tenBytes) =>
      FileStore.getInstance().saveFile(townID, 'player1', 'notes.txt', 'text/plain', contents);

    beforeEach(() => {
      FileStore.initializeFileStore(storage, 30);
    });

    it('defaults to 100 MB', () => {
      expect(MAX_TOWN_STORAGE_BYTES).toBe(100 * 1024 * 1024);
    });
    it('allows files up to exactly the limit', async () => {
      await save('town1');
      await save('town1');
      await save('town1');
      expect(FileStore.getInstance().getTownStorageUsed('town1')).toBe(30);
    });
    it('rejects a file that would go over the limit, without storing it', async () => {
      await save('town1');
      await save('town1');
      storage.saveFile.mockClear();
      await expect(save('town1', Buffer.from('01234567890'))).rejects.toThrow(
        TOWN_STORAGE_FULL_MESSAGE,
      );
      expect(storage.saveFile).not.toHaveBeenCalled();
      expect(FileStore.getInstance().getTownStorageUsed('town1')).toBe(20);
    });
    it('counts each town separately', async () => {
      await save('town1');
      await save('town1');
      await save('town1');
      await expect(save('town2')).resolves.toBeDefined();
    });
    it('frees the space when a file is deleted', async () => {
      const first = await save('town1');
      await save('town1');
      await save('town1');
      await FileStore.getInstance().deleteFile('town1', first.id);
      await expect(save('town1')).resolves.toBeDefined();
    });
    it('does not let uploads that finish together go over the limit', async () => {
      await save('town1');
      await save('town1');
      const results = await Promise.allSettled([save('town1'), save('town1')]);
      expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
      expect(FileStore.getInstance().getTownStorageUsed('town1')).toBe(30);
    });
    it('gives back the held space when an upload fails', async () => {
      storage.saveFile.mockRejectedValueOnce(new Error('S3 is down'));
      await expect(save('town1')).rejects.toThrow('S3 is down');
      await expect(save('town1', Buffer.from('not text\u0000'))).rejects.toThrow();
      expect(FileStore.getInstance().getTownStorageUsed('town1')).toBe(0);
    });
  });

  describe('deleteFile', () => {
    it('deletes the file from the storage and the list of files', async () => {
      const file = await fileStore.saveFile('town1', 'player1', 'notes.txt', 'text/plain', notes);
      await fileStore.deleteFile('town1', file.id);
      expect(storage.deleteFile).toHaveBeenCalledWith('town1', file.id);
      expect(fileStore.getFile('town1', file.id)).toBeUndefined();
    });
  });

  describe('deleteTownFiles', () => {
    it('deletes every file in the town and leaves files in other towns alone', async () => {
      const first = await fileStore.saveFile('town1', 'player1', 'a.txt', 'text/plain', notes);
      const second = await fileStore.saveFile('town1', 'player2', 'b.txt', 'text/plain', notes);
      const other = await fileStore.saveFile('town2', 'player3', 'c.txt', 'text/plain', notes);
      await fileStore.deleteTownFiles('town1');
      expect(storage.deleteFile).toHaveBeenCalledTimes(2);
      expect(storage.deleteFile).toHaveBeenCalledWith('town1', first.id);
      expect(storage.deleteFile).toHaveBeenCalledWith('town1', second.id);
      expect(fileStore.getFile('town1', first.id)).toBeUndefined();
      expect(fileStore.getFile('town1', second.id)).toBeUndefined();
      expect(fileStore.getFile('town2', other.id)).toEqual(other);
    });
    it('does nothing for a town without files', async () => {
      await fileStore.deleteTownFiles('town1');
      expect(storage.deleteFile).not.toHaveBeenCalled();
    });
  });

  describe('openLocalDownload', () => {
    let directory: string;
    let localStorage: LocalFileStorage;

    beforeEach(async () => {
      directory = await fs.mkdtemp(path.join(os.tmpdir(), 'covey-town-files-test-'));
      localStorage = new LocalFileStorage(directory);
      FileStore.initializeFileStore(localStorage);
      fileStore = FileStore.getInstance();
    });
    afterEach(async () => {
      await fs.rm(directory, { recursive: true, force: true });
    });

    function linkArguments(url: string) {
      const parsed = new URL(url, 'http://localhost');
      return {
        expires: Number(parsed.searchParams.get('expires')),
        signature: parsed.searchParams.get('signature') as string,
      };
    }

    it('returns the file and its contents for a valid link', async () => {
      const file = await fileStore.saveFile('town1', 'player1', 'notes.txt', 'text/plain', notes);
      const { expires, signature } = linkArguments(
        await fileStore.getDownloadURL('town1', file.id),
      );
      const download = fileStore.openLocalDownload('town1', file.id, expires, signature);
      expect(download.file).toEqual(file);
      expect(await readAll(download.contents)).toEqual(notes);
    });
    it('rejects a link to a file that has since been deleted', async () => {
      const file = await fileStore.saveFile('town1', 'player1', 'notes.txt', 'text/plain', notes);
      const { expires, signature } = linkArguments(
        await fileStore.getDownloadURL('town1', file.id),
      );
      await fileStore.deleteFile('town1', file.id);
      expect(() => fileStore.openLocalDownload('town1', file.id, expires, signature)).toThrow(
        INVALID_DOWNLOAD_LINK_MESSAGE,
      );
    });
    it('rejects downloads when files are not stored on this server', async () => {
      FileStore.initializeFileStore(mock<IFileStorage>());
      expect(() =>
        FileStore.getInstance().openLocalDownload('town1', 'file1', 0, 'signature'),
      ).toThrow(NOT_STORED_LOCALLY_MESSAGE);
    });
  });
});
