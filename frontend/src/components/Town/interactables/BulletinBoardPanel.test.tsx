// AI-assistance disclaimer: Developed with OpenAI Codex assistance.
// Written with Claude Code (AI-assisted); transcript available on request
import { ChakraProvider } from '@chakra-ui/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { mock } from 'jest-mock-extended';
import React from 'react';
import { act } from 'react-dom/test-utils';
import BulletinBoardAreaController from '../../../classes/interactable/BulletinBoardAreaController';
import TownController, * as TownHooks from '../../../classes/TownController';
import TownControllerContext from '../../../contexts/TownControllerContext';
import { BulletinPost } from '../../../types/CoveyTownSocket';
import BulletinBoard from './BulletinBoard';
import BulletinBoardPanel from './BulletinBoardPanel';

const board = mock<BulletinBoard>({ id: 'Board', name: 'Community Board' });
const interaction = jest.spyOn(TownHooks, 'useInteractable');

describe('BulletinBoardPanel foundation', () => {
  let town: ReturnType<typeof mock<TownController>>;
  let controller: BulletinBoardAreaController;
  const post: BulletinPost = {
    id: 'post',
    title: 'Notes',
    authorID: 'author',
    authorName: 'Hesham',
    createdAt: 1,
    content: { type: 'link', url: 'https://example.com/' },
  };
  beforeEach(() => {
    town = mock<TownController>();
    Object.defineProperty(town, 'paused', { value: false });
    Object.defineProperty(town, 'userID', { value: 'author' });
    controller = new BulletinBoardAreaController(
      { id: 'Board', type: 'BulletinBoardArea', occupants: [], posts: [] },
      town,
    );
    town.getBulletinBoardController.mockReturnValue(controller);
    interaction.mockReturnValue(board);
  });
  const show = () =>
    render(
      <ChakraProvider>
        <TownControllerContext.Provider value={town}>
          <BulletinBoardPanel />
        </TownControllerContext.Provider>
      </ChakraProvider>,
    );

  it('renders only during a board interaction and releases movement on close', () => {
    interaction.mockReturnValue(undefined);
    const view = show();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    interaction.mockReturnValue(board);
    view.rerender(
      <ChakraProvider>
        <TownControllerContext.Provider value={town}>
          <BulletinBoardPanel />
        </TownControllerContext.Provider>
      </ChakraProvider>,
    );
    fireEvent.focus(screen.getByRole('dialog'));
    expect(town.pause).not.toHaveBeenCalled();
    fireEvent.focus(screen.getByLabelText(/Title/));
    expect(town.pause).toHaveBeenCalled();
    fireEvent.blur(screen.getByLabelText(/Title/), {
      relatedTarget: screen.getByText('Close board'),
    });
    expect(town.unPause).toHaveBeenCalled();
    expect(town.interactEnd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Close board'));
    expect(town.interactEnd).toHaveBeenCalledWith(board);
    expect(town.unPause).toHaveBeenCalled();
  });

  it('sends a link post and displays server errors', async () => {
    town.sendInteractableCommand.mockRejectedValue(new Error('Board full'));
    show();
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Notes' } });
    fireEvent.change(screen.getByLabelText('Attachment'), { target: { value: 'link' } });
    fireEvent.change(screen.getByLabelText(/Link/), { target: { value: 'https://example.com' } });
    fireEvent.submit(screen.getByText('Create post').closest('form') as HTMLFormElement);
    await waitFor(() =>
      expect(town.sendInteractableCommand).toHaveBeenCalledWith('Board', {
        type: 'CreateBulletinPost',
        title: 'Notes',
        content: { type: 'link', url: 'https://example.com' },
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Board full');
  });

  it('requires an explicit title and offers only file and link posts', async () => {
    show();
    expect(screen.queryByRole('option', { name: 'No attachment' })).not.toBeInTheDocument();
    fireEvent.submit(screen.getByText('Create post').closest('form') as HTMLFormElement);
    expect(await screen.findByRole('alert')).toHaveTextContent('Use a title');
    expect(town.sendInteractableCommand).not.toHaveBeenCalled();
  });

  it('renders captions alongside image attachments', async () => {
    town.getFileDownloadURL.mockResolvedValue('https://example.com/photo.png');
    show();
    act(() => {
      controller.updateFrom(
        {
          id: 'Board',
          type: 'BulletinBoardArea',
          occupants: [],
          posts: [
            {
              ...post,
              id: 'image',
              body: 'Our meeting photo',
              content: {
                type: 'file',
                file: {
                  id: 'photo',
                  fileName: 'photo.png',
                  mimeType: 'image/png',
                  size: 10,
                  uploaderID: 'author',
                  createdAt: 1,
                },
              },
            },
          ],
        },
        [],
      );
    });
    expect(screen.getByText('Our meeting photo')).toBeInTheDocument();
    expect(await screen.findByAltText('photo.png')).toHaveAttribute(
      'src',
      'https://example.com/photo.png',
    );
  });

  it('previews PDFs on demand and releases their object URLs', async () => {
    const createURL = jest.fn(() => 'blob:handout');
    const revokeURL = jest.fn();
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = createURL;
    URL.revokeObjectURL = revokeURL;
    try {
      town.getFilePreview.mockResolvedValue(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
      show();
      act(() => {
        controller.updateFrom(
          {
            id: 'Board',
            type: 'BulletinBoardArea',
            occupants: [],
            posts: [
              {
                ...post,
                content: {
                  type: 'file',
                  file: {
                    id: 'pdf',
                    fileName: 'handout.pdf',
                    mimeType: 'application/pdf',
                    size: 20,
                    uploaderID: 'author',
                    createdAt: 1,
                  },
                },
              },
            ],
          },
          [],
        );
      });
      expect(town.getFilePreview).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText('Preview PDF'));
      expect(await screen.findByTitle('Preview handout.pdf')).toHaveAttribute(
        'src',
        'blob:handout',
      );
      expect(town.getFilePreview).toHaveBeenCalledWith('pdf', expect.any(AbortSignal));
      fireEvent.click(screen.getByText('Hide PDF preview'));
      expect(revokeURL).toHaveBeenCalledWith('blob:handout');
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it('validates attachments before uploading', async () => {
    show();
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Handout' } });
    fireEvent.change(screen.getByLabelText(/File/), {
      target: { files: [new File(['bad'], 'program.exe', { type: 'application/octet-stream' })] },
    });
    fireEvent.submit(screen.getByText('Create post').closest('form') as HTMLFormElement);
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a PNG');
    expect(town.uploadFile).not.toHaveBeenCalled();
  });

  it('shows upload progress and sends the caption after uploading', async () => {
    let finishUpload:
      | ((value: import('../../../types/CoveyTownSocket').SharedFile) => void)
      | undefined;
    town.uploadFile.mockImplementation((_file, onProgress) => {
      onProgress?.(0.5);
      return new Promise(resolve => {
        finishUpload = resolve;
      });
    });
    show();
    fireEvent.change(screen.getByLabelText('Caption (optional)'), {
      target: { value: 'Handout caption' },
    });
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Handout' } });
    fireEvent.change(screen.getByLabelText(/File/), {
      target: { files: [new File(['notes'], 'notes.txt', { type: 'text/plain' })] },
    });
    fireEvent.submit(screen.getByText('Create post').closest('form') as HTMLFormElement);
    expect(await screen.findByText(/50%/)).toBeInTheDocument();
    await act(async () => {
      finishUpload?.({
        id: 'uploaded',
        fileName: 'notes.txt',
        mimeType: 'text/plain',
        size: 5,
        uploaderID: 'author',
        createdAt: 1,
      });
    });
    await waitFor(() =>
      expect(town.sendInteractableCommand).toHaveBeenCalledWith('Board', {
        type: 'CreateBulletinPost',
        title: 'Handout',
        body: 'Handout caption',
        content: { type: 'file', fileID: 'uploaded' },
      }),
    );
  });

  it('trims links before sending and rejects links that are too long', async () => {
    show();
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Syllabus' } });
    fireEvent.change(screen.getByLabelText('Attachment'), { target: { value: 'link' } });
    fireEvent.change(screen.getByLabelText(/Link/), {
      target: { value: `https://example.com/${'a'.repeat(2048)}` },
    });
    fireEvent.submit(screen.getByText('Create post').closest('form') as HTMLFormElement);
    expect(await screen.findByRole('alert')).toHaveTextContent('at most 2048');
    expect(town.sendInteractableCommand).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Link/), {
      target: { value: '  https://example.com/syllabus  ' },
    });
    fireEvent.submit(screen.getByText('Create post').closest('form') as HTMLFormElement);
    await waitFor(() =>
      expect(town.sendInteractableCommand).toHaveBeenCalledWith('Board', {
        type: 'CreateBulletinPost',
        title: 'Syllabus',
        content: { type: 'link', url: 'https://example.com/syllabus' },
      }),
    );
  });

  it('shows each post’s type next to its author and time', () => {
    show();
    act(() => {
      controller.updateFrom(
        {
          id: 'Board',
          type: 'BulletinBoardArea',
          occupants: [],
          posts: [
            post,
            {
              ...post,
              id: 'sheet',
              title: 'Grades',
              content: {
                type: 'file',
                file: {
                  id: 'sheet',
                  fileName: 'grades.xlsx',
                  mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                  size: 10,
                  uploaderID: 'author',
                  createdAt: 1,
                },
              },
            },
          ],
        },
        [],
      );
    });
    expect(screen.getAllByTestId('post-type').map(each => each.textContent)).toEqual([
      'Link',
      'Excel workbook',
    ]);
  });

  it('tells players to delete an old post when the board is full', () => {
    show();
    act(() => {
      controller.updateFrom(
        {
          id: 'Board',
          type: 'BulletinBoardArea',
          occupants: [],
          posts: Array.from({ length: 25 }, (_, i) => ({ ...post, id: `post${i}` })),
        },
        [],
      );
    });
    expect(screen.getByText('25/25 posts')).toBeInTheDocument();
    expect(screen.getByText('This board is full. Delete an old post first.')).toBeInTheDocument();
    expect(screen.getByText('Create post').closest('button')).toBeDisabled();
  });

  it('updates from server snapshots and shows deletion only for the author', async () => {
    show();
    act(() => {
      controller.updateFrom(
        {
          id: 'Board',
          type: 'BulletinBoardArea',
          occupants: [],
          posts: [post, { ...post, id: 'other', authorID: 'other', title: 'Other notes' }],
        },
        [],
      );
    });
    expect(screen.getByText('Notes')).toBeInTheDocument();
    expect(screen.getAllByText('Delete post')).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByText('Delete post'));
    });
    expect(town.sendInteractableCommand).toHaveBeenCalledWith('Board', {
      type: 'DeleteBulletinPost',
      postID: 'post',
    });
  });
});
