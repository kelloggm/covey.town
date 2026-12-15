// AI-assistance disclaimer: Developed with OpenAI Codex assistance.
// Written with Claude Code (AI-assisted); transcript available on request
import { mock, mockClear } from 'jest-mock-extended';
import Player from '../lib/Player';
import { BulletinPostContent, SharedFile, TownEmitter } from '../types/CoveyTownSocket';
import BulletinBoardArea, {
  BulletinBoardFiles,
  MAX_BULLETIN_LINK_LENGTH,
  MAX_BULLETIN_POSTS,
} from './BulletinBoardArea';

/** These cases exercise server authority even when a client bypasses the UI. */
describe('BulletinBoardArea', () => {
  const emitter = mock<TownEmitter>();
  const files = mock<BulletinBoardFiles>();
  let area: BulletinBoardArea;
  let author: Player;
  let other: Player;
  let file: SharedFile;
  const create = (
    content: BulletinPostContent = { type: 'link', url: 'https://example.com' },
    title = 'Notes',
  ) => area.handleCommand({ type: 'CreateBulletinPost', title, content }, author);

  beforeEach(() => {
    mockClear(emitter);
    mockClear(files);
    area = new BulletinBoardArea('Board', { x: 0, y: 0, width: 100, height: 100 }, emitter, files);
    author = new Player('Hesham', emitter);
    other = new Player('Other', emitter);
    file = {
      id: 'file',
      fileName: 'notes.txt',
      mimeType: 'text/plain',
      size: 5,
      uploaderID: author.id,
      createdAt: 1,
    };
    files.getFile.mockReturnValue(file);
    files.isAvailable.mockReturnValue(true);
  });

  it('Normalizes posts and broadcasts authenticated newest-first state', () => {
    create(undefined, '  First  ');
    create(undefined, 'Second');
    const model = area.toModel();
    expect(model.posts.map(post => post.title)).toEqual(['Second', 'First']);
    expect(model.posts[0]).toMatchObject({
      authorID: author.id,
      authorName: 'Hesham',
      createdAt: expect.any(Number),
    });
    expect(emitter.emit).toHaveBeenLastCalledWith('interactableUpdate', model);
  });

  it.each(['', '   ', 'x'.repeat(81)])(
    'rejects invalid title %p without claiming a file',
    title => {
      expect(() => create({ type: 'file', fileID: 'file' }, title)).toThrow('title');
      expect(files.claim).not.toHaveBeenCalled();
      expect(area.toModel().posts).toEqual([]);
    },
  );

  it('accepts a title of exactly 80 characters', () => {
    create(undefined, 'x'.repeat(80));
    expect(area.toModel().posts).toHaveLength(1);
  });

  // Intentionally unsafe input verifies the server rejects script URLs. It is joined from parts
  // because the linter flags script URLs written out in full.
  const scriptURL = ['javascript', 'alert(1)'].join(':');
  it.each([scriptURL, 'file:///tmp/file', 'not a url'])(
    'rejects unsafe or invalid link %p',
    url => {
      expect(() => create({ type: 'link', url })).toThrow('HTTP');
    },
  );

  it('collapses whitespace in titles so a title stays on one line', () => {
    create(undefined, ' Week\n3   handout\t');
    expect(area.toModel().posts[0].title).toBe('Week 3 handout');
  });

  it('trims links and rejects links longer than the limit', () => {
    create({ type: 'link', url: '  https://example.com/notes  ' });
    expect(area.toModel().posts[0].content).toEqual({
      type: 'link',
      url: 'https://example.com/notes',
    });
    const prefix = 'https://example.com/';
    const longest = prefix + 'a'.repeat(MAX_BULLETIN_LINK_LENGTH - prefix.length);
    create({ type: 'link', url: longest });
    expect(() => create({ type: 'link', url: `${longest}a` })).toThrow('HTTP');
    expect(area.toModel().posts).toHaveLength(2);
  });

  it('rejects a full board with a message asking for an old post to be deleted', () => {
    for (let i = 0; i < MAX_BULLETIN_POSTS; i += 1) create();
    expect(() => create()).toThrow('Delete an old post first');
    expect(files.claim).not.toHaveBeenCalled();
  });

  it('enforces capacity and permits posting after author deletion', () => {
    for (let i = 0; i < MAX_BULLETIN_POSTS; i += 1) create();
    expect(() => create()).toThrow('full');
    area.handleCommand({ type: 'DeleteBulletinPost', postID: area.toModel().posts[0].id }, author);
    create();
    expect(area.toModel().posts).toHaveLength(MAX_BULLETIN_POSTS);
  });

  it('claims a file only after validation and includes server-owned metadata', () => {
    create({ type: 'file', fileID: file.id });
    expect(files.claim).toHaveBeenCalledWith(file.id);
    expect(area.hasFile(file.id)).toBe(true);
    expect(area.toModel().posts[0].content).toEqual({ type: 'file', file });
  });

  it('rejects another player’s upload', () => {
    files.getFile.mockReturnValue({ ...file, uploaderID: other.id });
    expect(() => create({ type: 'file', fileID: file.id })).toThrow('own');
    expect(files.claim).not.toHaveBeenCalled();
  });

  it('rejects missing or already-claimed uploads', () => {
    files.getFile.mockReturnValue(undefined);
    expect(() => create({ type: 'file', fileID: file.id })).toThrow('Upload');
    files.getFile.mockReturnValue(file);
    files.isAvailable.mockReturnValue(false);
    expect(() => create({ type: 'file', fileID: file.id })).toThrow('Upload');
  });

  it('rejects remote commands outside the board’s bounds', () => {
    author.location.x = 500;
    expect(() => create()).toThrow('Walk up');
  });

  it('rejects non-author deletion and removes the attachment on author deletion', () => {
    create({ type: 'file', fileID: file.id });
    const { id } = area.toModel().posts[0];
    expect(() => area.handleCommand({ type: 'DeleteBulletinPost', postID: id }, other)).toThrow(
      'own',
    );
    expect(files.remove).not.toHaveBeenCalled();
    area.handleCommand({ type: 'DeleteBulletinPost', postID: id }, author);
    expect(files.remove).toHaveBeenCalledTimes(1);
    expect(files.remove).toHaveBeenCalledWith(file.id);
    expect(area.hasFile(file.id)).toBe(false);
    expect(() => area.handleCommand({ type: 'DeleteBulletinPost', postID: id }, author)).toThrow(
      'no longer',
    );
  });

  it('retains posts when the last occupant leaves', () => {
    area.add(author);
    create();
    area.remove(author);
    expect(area.toModel().posts).toHaveLength(1);
  });

  it('rejects text-only posts', () => {
    // Exercise malformed input sent by a client bypassing the shared types.
    const textContent = { type: 'text', text: 'Hello' } as unknown as BulletinPostContent;
    expect(() => create(textContent)).toThrow('Attach a file or share a link');
    expect(area.toModel().posts).toEqual([]);
  });

  it('accepts captions and rejects longer captions without claiming uploads', () => {
    area.handleCommand(
      {
        type: 'CreateBulletinPost',
        title: 'Photo',
        body: 'caption',
        content: { type: 'file', fileID: file.id },
      },
      author,
    );
    expect(area.toModel().posts[0].body).toBe('caption');
    files.claim.mockClear();
    expect(() =>
      area.handleCommand(
        {
          type: 'CreateBulletinPost',
          title: 'Bad caption',
          body: 'x'.repeat(281),
          content: { type: 'file', fileID: file.id },
        },
        author,
      ),
    ).toThrow('280');
    expect(files.claim).not.toHaveBeenCalled();
  });

  it('returns detached snapshots for later joiners', () => {
    create({ type: 'file', fileID: file.id });
    const snapshot = area.toModel();
    snapshot.posts[0].title = 'Changed';
    if (snapshot.posts[0].content.type === 'file')
      snapshot.posts[0].content.file.fileName = 'Changed';
    expect(area.toModel().posts[0]).toMatchObject({
      title: 'Notes',
      content: { file: { fileName: 'notes.txt' } },
    });
  });
});
