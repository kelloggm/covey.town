// AI-assistance disclaimer: Bulletin-board previews developed with OpenAI Codex assistance.
// Written with Claude Code (AI-assisted); transcript available on request
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Readable } from 'stream';
import { FileID } from '../types/CoveyTownSocket';
import FileContents from './FileContents';
import { attachmentDisposition } from './FileValidation';
import IFileStorage, { DOWNLOAD_URL_TTL_SECONDS } from './IFileStorage';

function objectKey(townID: string, fileID: FileID): string {
  return `${townID}/${fileID}`;
}

/**
 * Stores shared files in an Amazon S3 bucket, and downloads them through presigned links. The
 * bucket's lifecycle rule also deletes any file older than a day, in case one is never cleaned up.
 */
export default class S3FileStorage implements IFileStorage {
  private _bucket: string;

  private _client: S3Client;

  /**
   * @param bucket The name of the bucket to store files in
   * @param client The S3 client to use. By default, its region and credentials are read from the
   *        standard AWS environment variables (AWS_REGION, AWS_ACCESS_KEY_ID, ...)
   */
  constructor(bucket: string, client = new S3Client({})) {
    this._bucket = bucket;
    this._client = client;
  }

  /**
   * Uploads a file to the bucket under `<townID>/<fileID>`, streaming it rather than reading it
   * into memory first. S3 needs to know the length of a streamed body up front, and files are at
   * most 10 MB, so a single PUT is enough and a multipart upload isn't needed.
   *
   * @param townID The town the file was shared in
   * @param fileID The file's ID
   * @param contents The file's contents, which have already been validated
   * @param mimeType The file's verified MIME type, stored as the object's content type
   */
  async saveFile(townID: string, fileID: FileID, contents: FileContents, mimeType: string) {
    await this._client.send(
      new PutObjectCommand({
        Bucket: this._bucket,
        Key: objectKey(townID, fileID),
        Body: contents.stream(),
        ContentLength: contents.size,
        ContentType: mimeType,
      }),
    );
  }

  /**
   * Opens a readable stream for a file stored in the configured S3 bucket.
   * @param townID The town that owns the file.
   * @param fileID The stored file to open.
   */
  async openFile(townID: string, fileID: FileID): Promise<Readable> {
    const response = await this._client.send(
      new GetObjectCommand({
        Bucket: this._bucket,
        Key: objectKey(townID, fileID),
      }),
    );
    if (!(response.Body instanceof Readable)) {
      throw new Error('Stored file has no readable contents');
    }
    return response.Body;
  }

  /**
   * Creates a presigned link that downloads the file straight from S3. The response headers are
   * part of the signature, so a browser always receives the file as an attachment with its
   * verified type, and nobody can edit the link to have S3 serve it inline as something else.
   * No request is sent to S3; the link is signed locally.
   *
   * @param townID The town the file was shared in
   * @param fileID The file's ID
   * @param fileName The name the downloaded file should have
   * @param mimeType The file's verified MIME type
   * @returns A link that stops working after DOWNLOAD_URL_TTL_SECONDS
   */
  async getDownloadURL(townID: string, fileID: FileID, fileName: string, mimeType: string) {
    return getSignedUrl(
      this._client,
      new GetObjectCommand({
        Bucket: this._bucket,
        Key: objectKey(townID, fileID),
        ResponseContentDisposition: attachmentDisposition(fileName),
        ResponseContentType: mimeType,
      }),
      { expiresIn: DOWNLOAD_URL_TTL_SECONDS },
    );
  }

  /**
   * Deletes a file from the bucket. S3 treats deleting a missing object as a success, so a file
   * can safely be deleted twice.
   *
   * @param townID The town the file was shared in
   * @param fileID The file's ID
   */
  async deleteFile(townID: string, fileID: FileID) {
    await this._client.send(
      new DeleteObjectCommand({ Bucket: this._bucket, Key: objectKey(townID, fileID) }),
    );
  }
}
