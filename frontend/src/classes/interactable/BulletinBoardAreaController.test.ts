// AI-assistance disclaimer: Developed with OpenAI Codex assistance.
import { mock } from 'jest-mock-extended';
import { BulletinBoardArea, BulletinPost } from '../../types/CoveyTownSocket';
import TownController from '../TownController';
import BulletinBoardAreaController from './BulletinBoardAreaController';

describe('BulletinBoardAreaController', () => {
  const post: BulletinPost = {
    id: 'post',
    title: 'Notes',
    authorID: 'author',
    authorName: 'Hesham',
    createdAt: 1,
    content: { type: 'link', url: 'https://example.com/' },
  };
  const initial: BulletinBoardArea = {
    id: 'Board',
    type: 'BulletinBoardArea',
    occupants: [],
    posts: [],
  };

  it('starts from the server snapshot, including posts for later joiners', () => {
    const area = new BulletinBoardAreaController(
      { ...initial, posts: [post] },
      mock<TownController>(),
    );
    expect(area.posts).toEqual([post]);
    expect(area.isActive()).toBe(true);
  });

  it('emits updated posts once and keeps detached snapshots', () => {
    const area = new BulletinBoardAreaController(initial, mock<TownController>());
    const listener = jest.fn();
    area.addListener('postsChange', listener);
    const update = { ...initial, posts: [post] };
    area.updateFrom(update, []);
    area.updateFrom(update, []);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith([post]);
    const snapshot = area.posts;
    snapshot[0].title = 'Mutated';
    expect(area.posts[0].title).toBe('Notes');
    area.updateFrom(initial, []);
    expect(area.isActive()).toBe(false);
  });

  it('sends create and delete commands without optimistic mutation', async () => {
    const town = mock<TownController>();
    const area = new BulletinBoardAreaController(initial, town);
    await area.createPost('Notes', { type: 'file', fileID: 'file' });
    expect(town.sendInteractableCommand).toHaveBeenCalledWith('Board', {
      type: 'CreateBulletinPost',
      title: 'Notes',
      content: { type: 'file', fileID: 'file' },
    });
    await area.deletePost('post');
    expect(town.sendInteractableCommand).toHaveBeenLastCalledWith('Board', {
      type: 'DeleteBulletinPost',
      postID: 'post',
    });
    expect(area.posts).toEqual([]);
  });

  it('propagates command errors to the interface', async () => {
    const town = mock<TownController>();
    town.sendInteractableCommand.mockRejectedValue(new Error('Board full'));
    const area = new BulletinBoardAreaController(initial, town);
    await expect(
      area.createPost('Notes', { type: 'link', url: 'https://example.com' }),
    ).rejects.toThrow('Board full');
  });
});
