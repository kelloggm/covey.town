// AI-assistance disclaimer: Developed with OpenAI Codex assistance.
import _ from 'lodash';
import { BulletinBoardArea, BulletinPost, BulletinPostContent } from '../../types/CoveyTownSocket';
import type TownController from '../TownController';
import InteractableAreaController, { BaseInteractableEventMap } from './InteractableAreaController';

export type BulletinBoardEvents = BaseInteractableEventMap & {
  postsChange: (posts: BulletinPost[]) => void;
};

/** Bridges server snapshots and commands to the board interface. */
export default class BulletinBoardAreaController extends InteractableAreaController<
  BulletinBoardEvents,
  BulletinBoardArea
> {
  private _model: BulletinBoardArea;

  private readonly _town: Pick<TownController, 'sendInteractableCommand'>;

  constructor(model: BulletinBoardArea, town: Pick<TownController, 'sendInteractableCommand'>) {
    super(model.id);
    this._model = _.cloneDeep(model);
    this._town = town;
  }

  public get posts(): BulletinPost[] {
    return _.cloneDeep(this._model.posts);
  }

  public get friendlyName(): string {
    return this.id;
  }

  public get type(): string {
    return 'Bulletin Board';
  }

  /** Reports whether the board contains any posts. */
  public isActive(): boolean {
    return this._model.posts.length > 0;
  }

  /** Returns a detached board snapshot with the current occupants. */
  public toInteractableAreaModel(): BulletinBoardArea {
    return { ..._.cloneDeep(this._model), occupants: this.occupantsByID };
  }

  protected _updateFrom(model: BulletinBoardArea): void {
    const changed = !_.isEqual(this._model.posts, model.posts);
    this._model = _.cloneDeep(model);
    if (changed) this.emit('postsChange', this.posts);
  }

  /** State changes arrive through interactableUpdate, including updates from other players. */
  public async createPost(
    title: string,
    content: BulletinPostContent,
    body?: string,
  ): Promise<void> {
    await this._town.sendInteractableCommand(this.id, {
      type: 'CreateBulletinPost',
      title,
      content,
      ...(body ? { body } : {}),
    });
  }

  /**
   * Requests deletion of a post. The server checks that the player authored it.
   * @param postID The post to delete.
   */
  public async deletePost(postID: string): Promise<void> {
    await this._town.sendInteractableCommand(this.id, { type: 'DeleteBulletinPost', postID });
  }
}
