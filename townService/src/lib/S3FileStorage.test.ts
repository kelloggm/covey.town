// Written with Claude Code (AI-assisted); transcript available on request
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  ServiceInputTypes,
} from '@aws-sdk/client-s3';
import { Readable } from 'stream';
import { bufferContents } from './FileContents';
import { DOWNLOAD_URL_TTL_SECONDS } from './IFileStorage';
import S3FileStorage from './S3FileStorage';

describe('S3FileStorage', () => {
  // Presigning happens locally, so these credentials are never sent anywhere
  const client = new S3Client({
    region: 'us-east-1',
    credentials: { accessKeyId: 'AKIATESTING', secretAccessKey: 'testing' },
  });
  let send: jest.SpyInstance;
  let storage: S3FileStorage;

  beforeEach(() => {
    send = jest.spyOn(client, 'send').mockImplementation(async () => ({}));
    storage = new S3FileStorage('test-bucket', client);
  });
  afterEach(() => {
    send.mockRestore();
  });

  function sentCommand<T>(commandType: new (input: never) => T): T & { input: ServiceInputTypes } {
    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0][0];
    expect(command).toBeInstanceOf(commandType);
    return command;
  }

  it('saveFile streams the file into the bucket under townID/fileID', async () => {
    const contents = Buffer.from('notes');
    await storage.saveFile('town1', 'file1', bufferContents(contents), 'text/plain');
    const { input } = sentCommand(PutObjectCommand);
    expect(input).toMatchObject({
      Bucket: 'test-bucket',
      Key: 'town1/file1',
      ContentLength: contents.length,
      ContentType: 'text/plain',
    });
    // Written with Claude Code (AI-assisted); transcript available on request
    // The body is a stream, so check what it streams
    const body = (input as { Body: Readable }).Body;
    expect(body).toBeInstanceOf(Readable);
    const chunks: Buffer[] = [];
    body.on('data', chunk => chunks.push(Buffer.from(chunk)));
    await new Promise(resolve => {
      body.on('end', resolve);
    });
    expect(Buffer.concat(chunks)).toEqual(contents);
  });

  it('deleteFile deletes the object for townID/fileID', async () => {
    await storage.deleteFile('town1', 'file1');
    expect(sentCommand(DeleteObjectCommand).input).toEqual({
      Bucket: 'test-bucket',
      Key: 'town1/file1',
    });
  });

  it('opens authorized preview bytes directly from S3', async () => {
    const contents = Readable.from(Buffer.from('pdf bytes'));
    send.mockResolvedValue({ Body: contents });
    expect(await storage.openFile('town1', 'file1')).toBe(contents);
    expect(sentCommand(GetObjectCommand).input).toEqual({
      Bucket: 'test-bucket',
      Key: 'town1/file1',
    });
  });
  it('rejects an S3 response without readable contents', async () => {
    await expect(storage.openFile('town1', 'file1')).rejects.toThrow('readable');
  });

  describe('getDownloadURL', () => {
    let url: URL;
    beforeEach(async () => {
      url = new URL(
        await storage.getDownloadURL('town1', 'file1', 'my notes.pdf', 'application/pdf'),
      );
    });
    it('links to the object for townID/fileID', () => {
      expect(url.hostname).toBe('test-bucket.s3.us-east-1.amazonaws.com');
      expect(url.pathname).toBe('/town1/file1');
    });
    it('is presigned to expire after DOWNLOAD_URL_TTL_SECONDS', () => {
      expect(url.searchParams.get('X-Amz-Expires')).toBe(String(DOWNLOAD_URL_TTL_SECONDS));
      expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy();
    });
    it('makes the browser download the file under its name and verified type', () => {
      expect(url.searchParams.get('response-content-disposition')).toBe(
        "attachment; filename*=UTF-8''my%20notes.pdf",
      );
      expect(url.searchParams.get('response-content-type')).toBe('application/pdf');
    });
    it('does not send any request to S3', () => {
      expect(send).not.toHaveBeenCalled();
    });
  });
});
