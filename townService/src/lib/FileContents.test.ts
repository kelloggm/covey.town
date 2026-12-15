// Written with Claude Code (AI-assisted); transcript available on request
import * as fs from 'fs/promises';
import JSZip from 'jszip';
import { nanoid } from 'nanoid';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import yauzl from 'yauzl';
import FileContents, { bufferContents, diskContents } from './FileContents';

/** Reads a whole stream into one buffer */
async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  stream.on('data', chunk => chunks.push(Buffer.from(chunk)));
  await new Promise((resolve, reject) => {
    stream.on('end', resolve).on('error', reject);
  });
  return Buffer.concat(chunks);
}

/** Lists the names of every entry in an open archive, then closes it */
function entryNames(zip: yauzl.ZipFile): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const names: string[] = [];
    zip.on('entry', (entry: yauzl.Entry) => {
      names.push(entry.fileName);
      zip.readEntry();
    });
    zip.on('end', () => {
      zip.close();
      resolve(names);
    });
    zip.on('error', reject);
    zip.readEntry();
  });
}

let directory: string;

beforeAll(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'file-contents-test-'));
});
afterAll(async () => {
  await fs.rm(directory, { recursive: true, force: true });
});

/** Writes the bytes to a temporary file and wraps that file */
async function onDisk(bytes: Buffer): Promise<FileContents> {
  const filePath = path.join(directory, nanoid());
  await fs.writeFile(filePath, bytes);
  return diskContents(filePath, bytes.length);
}

describe.each([
  ['in memory', async (bytes: Buffer) => bufferContents(bytes)],
  ['on disk', onDisk],
])('FileContents %s', (_kind, make) => {
  const text = Buffer.from('hello, covey town');

  it('reports the size', async () => {
    expect((await make(text)).size).toBe(text.length);
  });

  it('reads the start of the file, and no more than the file has', async () => {
    const contents = await make(text);
    expect((await contents.readStart(5)).toString()).toBe('hello');
    expect(await contents.readStart(1000)).toEqual(text);
  });

  it('streams the whole file', async () => {
    expect(await readAll((await make(text)).stream())).toEqual(text);
  });

  it('opens a ZIP archive and reads its entries', async () => {
    const zip = new JSZip();
    zip.file('a.txt', 'a');
    zip.file('b.txt', 'b');
    const contents = await make(await zip.generateAsync({ type: 'nodebuffer' }));
    expect((await entryNames(await contents.openZip())).sort()).toEqual(['a.txt', 'b.txt']);
  });

  it('refuses to open a file that is not a ZIP archive', async () => {
    await expect((await make(text)).openZip()).rejects.toThrow();
  });

  it('handles an empty file', async () => {
    const contents = await make(Buffer.alloc(0));
    expect(contents.size).toBe(0);
    expect(await contents.readStart(8)).toEqual(Buffer.alloc(0));
    expect(await readAll(contents.stream())).toEqual(Buffer.alloc(0));
  });
});
