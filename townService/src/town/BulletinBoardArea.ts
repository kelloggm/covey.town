// AI-assistance disclaimer: Developed with OpenAI Codex assistance.
// Written with Claude Code (AI-assisted); transcript available on request
import { ITiledMapObject } from '@jonbell/tiled-map-type-guard';
import { nanoid } from 'nanoid';
import InvalidParametersError from '../lib/InvalidParametersError';
import Player from '../lib/Player';
import {
  BoundingBox,
  BulletinBoardArea as BulletinBoardModel,
  BulletinPost,
  CreateBulletinPostCommand,
  FileID,
  InteractableCommand,
  InteractableCommandReturnType,
  SharedFile,
  TownEmitter,
} from '../types/CoveyTownSocket';
import InteractableArea from './InteractableArea';

export const MAX_BULLETIN_POSTS = 25;
export const MAX_BULLETIN_TITLE_LENGTH = 80;
export const MAX_BULLETIN_TEXT_LENGTH = 280;
/** Links are broadcast to every player, so an unbounded string would bloat every board update. */
export const MAX_BULLETIN_LINK_LENGTH = 2048;

/** Town-owned storage operations keep file ownership shared across all boards. */
export interface BulletinBoardFiles {
  /** Looks up a file by ID in the current town. */
  getFile: (fileID: FileID) => SharedFile | undefined;
  /** Checks whether the file is available for an attachment. */
  isAvailable: (fileID: FileID) => boolean;
  /** Marks an upload as attached so its unused-upload timer is canceled. */
  claim: (fileID: FileID) => void;
  /** Cleans up a stored attachment when its post is deleted. */
  remove: (fileID: FileID) => void;
}

export default class BulletinBoardArea extends InteractableArea {
  private _posts: BulletinPost[] = [];

  private readonly _files: BulletinBoardFiles;

  constructor(id: string, bounds: BoundingBox, emitter: TownEmitter, files: BulletinBoardFiles) {
    super(id, bounds, emitter);
    this._files = files;
  }

  /** A mapped board remains available even with no posts or occupants. */
  public get isActive(): boolean {
    return true;
  }

  /** Models are detached so callers cannot mutate server-owned post state. */
  public toModel(): BulletinBoardModel {
    return {
      id: this.id,
      type: 'BulletinBoardArea',
      occupants: this.occupantsByID,
      posts: this._posts.map(post => ({
        ...post,
        content:
          post.content.type === 'file'
            ? { type: 'file', file: { ...post.content.file } }
            : { ...post.content },
      })),
    };
  }

  /**
   * Checks whether a current post references the file.
   * @param fileID The stored file ID to look up
   * @returns Whether this board contains an attachment with that ID
   */
  public hasFile(fileID: FileID): boolean {
    return this._posts.some(
      post => post.content.type === 'file' && post.content.file.id === fileID,
    );
  }

  /**
   * Creates a bulletin board from a rectangular Tiled map object.
   * @param object The map object defining the board's name and interaction bounds
   * @param emitter The emitter used to broadcast board updates to town members
   * @param files The file operations used to validate, claim, and delete attachments
   * @returns A board with the map object's identity and bounds
   */
  public static fromMapObject(
    object: ITiledMapObject,
    emitter: TownEmitter,
    files: BulletinBoardFiles,
  ): BulletinBoardArea {
    const { name, x, y, width, height } = object;
    if (!width || !height || width < 0 || height < 0) {
      throw new Error(`Malformed bulletin board ${name}`);
    }
    return new BulletinBoardArea(name, { x, y, width, height }, emitter, files);
  }

  /**
   * Applies a board command from a nearby player and broadcasts the updated board.
   * @param command The request to create or delete a post.
   * @param player The player issuing the command.
   */
  public handleCommand<CommandType extends InteractableCommand>(
    command: CommandType,
    player: Player,
  ): InteractableCommandReturnType<CommandType> {
    if (!this.contains(player.location)) {
      throw new InvalidParametersError('Walk up to the bulletin board first');
    }
    if (command.type === 'CreateBulletinPost') {
      this._createPost(command, player);
    } else if (command.type === 'DeleteBulletinPost') {
      const post = this._posts.find(each => each.id === command.postID);
      if (!post) {
        throw new InvalidParametersError('That post no longer exists');
      }
      if (post.authorID !== player.id) {
        throw new InvalidParametersError('You can only delete your own posts');
      }
      this._posts = this._posts.filter(each => each.id !== post.id);
      if (post.content.type === 'file') {
        this._files.remove(post.content.file.id);
      }
    } else {
      throw new InvalidParametersError('Unknown command type');
    }
    this._emitAreaChanged();
    return undefined as InteractableCommandReturnType<CommandType>;
  }

  private _createPost(command: CreateBulletinPostCommand, player: Player): void {
    // Titles are one line, so collapse newlines and runs of spaces from clients that skip the UI
    const title =
      typeof command.title === 'string' ? command.title.replace(/\s+/g, ' ').trim() : '';
    if (!title || title.length > MAX_BULLETIN_TITLE_LENGTH) {
      throw new InvalidParametersError(
        `Use a title between 1 and ${MAX_BULLETIN_TITLE_LENGTH} characters`,
      );
    }
    if (this._posts.length >= MAX_BULLETIN_POSTS) {
      throw new InvalidParametersError('This board is full. Delete an old post first.');
    }
    if (command.body !== undefined && typeof command.body !== 'string') {
      throw new InvalidParametersError('Post text must be a string');
    }
    const body = command.body?.trim();
    if (body && body.length > MAX_BULLETIN_TEXT_LENGTH) {
      throw new InvalidParametersError(
        `Keep post text within ${MAX_BULLETIN_TEXT_LENGTH} characters`,
      );
    }
    let content: BulletinPost['content'];
    if (command.content?.type === 'file') {
      const { fileID } = command.content;
      const file = typeof fileID === 'string' ? this._files.getFile(fileID) : undefined;
      if (!file || file.uploaderID !== player.id || !this._files.isAvailable(fileID)) {
        throw new InvalidParametersError('Upload a new file of your own for this post');
      }
      content = { type: 'file', file: { ...file } };
    } else if (command.content?.type === 'link') {
      try {
        if (typeof command.content.url !== 'string') throw new Error('Invalid link');
        const link = command.content.url.trim();
        if (link.length > MAX_BULLETIN_LINK_LENGTH) throw new Error('Link too long');
        const url = new URL(link);
        if (url.href.length > MAX_BULLETIN_LINK_LENGTH) throw new Error('Link too long');
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
          throw new Error('Unsupported protocol');
        }
        content = { type: 'link', url: url.href };
      } catch {
        throw new InvalidParametersError(
          `Use a valid HTTP or HTTPS link of at most ${MAX_BULLETIN_LINK_LENGTH} characters`,
        );
      }
    } else {
      throw new InvalidParametersError('Attach a file or share a link');
    }
    const post: BulletinPost = {
      id: nanoid(),
      title,
      authorID: player.id,
      authorName: player.userName,
      createdAt: Date.now(),
      ...(body ? { body } : {}),
      content,
    };
    this._posts.unshift(post);
    if (content.type === 'file') {
      this._files.claim(content.file.id);
    }
  }
}
