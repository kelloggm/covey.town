// Written with Claude Code (AI-assisted); transcript available on request
import { ChakraProvider } from '@chakra-ui/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { mock, mockClear } from 'jest-mock-extended';
import { nanoid } from 'nanoid';
import React from 'react';
import { act } from 'react-dom/test-utils';
import PlayerController from '../../classes/PlayerController';
import TownController, * as TownControllerHooks from '../../classes/TownController';
import TownControllerContext from '../../contexts/TownControllerContext';
import { randomLocation } from '../../TestUtils';
import { FileOffer } from '../../types/CoveyTownSocket';
import IncomingFileOfferPopup from './IncomingFileOfferPopup';

const mockToast = jest.fn();
jest.mock('@chakra-ui/react', () => {
  const ui = jest.requireActual('@chakra-ui/react');
  const mockUseToast = () => mockToast;
  return {
    ...ui,
    useToast: mockUseToast,
  };
});

const OUR_ID = nanoid();
const sender = new PlayerController(nanoid(), 'Rami', randomLocation());
const useIncomingFileOffersSpy = jest.spyOn(TownControllerHooks, 'useIncomingFileOffers');
jest.spyOn(TownControllerHooks, 'usePlayers').mockReturnValue([sender]);

function makeOffer(overrides: Partial<FileOffer> = {}): FileOffer {
  return {
    id: nanoid(),
    senderID: sender.id,
    recipientID: OUR_ID,
    fileName: 'notes.pdf',
    fileID: nanoid(),
    mimeType: 'application/pdf',
    size: 2.5 * 1024 * 1024,
    status: 'pending',
    createdAt: Date.now(),
    expiresAt: Date.now() + 60 * 1000,
    ...overrides,
  };
}

describe('IncomingFileOfferPopup', () => {
  const townController = mock<TownController>();
  Object.defineProperty(townController, 'userID', { value: OUR_ID });
  let offers: FileOffer[];

  const renderPopup = () =>
    render(
      <ChakraProvider>
        <TownControllerContext.Provider value={townController}>
          <IncomingFileOfferPopup />
        </TownControllerContext.Provider>
      </ChakraProvider>,
    );

  /** Simulates the townService reporting that an offer is no longer pending */
  const emitOfferUpdated = (offer: FileOffer) => {
    const listener = townController.addListener.mock.calls.find(
      ([eventName]) => eventName === 'fileOfferUpdated',
    )?.[1] as (updatedOffer: FileOffer) => void;
    act(() => listener(offer));
  };

  beforeEach(() => {
    mockClear(townController);
    mockToast.mockClear();
    offers = [];
    useIncomingFileOffersSpy.mockImplementation(() => offers);
  });

  it('Shows nothing when there are no offers', () => {
    renderPopup();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/Incoming file/)).toBeNull();
  });

  it('Shows the sender name and the file name, type, and size', () => {
    offers = [makeOffer()];
    renderPopup();
    expect(screen.getByText('Rami is handing you a file')).toBeInTheDocument();
    expect(screen.getByText('Only you can see this offer.')).toBeInTheDocument();
    expect(screen.getByText('notes.pdf')).toBeInTheDocument();
    expect(screen.getByText('PDF document · 2.5 MB')).toBeInTheDocument();
  });

  it('Shows Unknown when the type and size are missing', () => {
    offers = [makeOffer({ mimeType: undefined, size: undefined })];
    renderPopup();
    expect(screen.getByText('Unknown · Unknown')).toBeInTheDocument();
  });

  it('Shows where a link leads for link offers', () => {
    offers = [makeOffer({ fileID: undefined, link: 'https://example.com/slides', fileName: '' })];
    renderPopup();
    expect(screen.getByText('Rami is handing you a link')).toBeInTheDocument();
    expect(screen.getByText('https://example.com/slides')).toBeInTheDocument();
    expect(screen.getByText('HTTPS link · example.com')).toBeInTheDocument();
    expect(screen.getByText('Accept link')).toBeInTheDocument();
  });

  it('Shows only the oldest offer, then the next one once it is answered', () => {
    const first = makeOffer({ fileName: 'first.pdf' });
    const second = makeOffer({ fileName: 'second.pdf' });
    offers = [first, second];
    const { rerender } = renderPopup();
    expect(screen.getByText('first.pdf')).toBeInTheDocument();
    expect(screen.queryByText('second.pdf')).toBeNull();
    offers = [second];
    rerender(
      <ChakraProvider>
        <TownControllerContext.Provider value={townController}>
          <IncomingFileOfferPopup />
        </TownControllerContext.Provider>
      </ChakraProvider>,
    );
    expect(screen.getByText('second.pdf')).toBeInTheDocument();
  });

  it('Pauses the game while the popup is open', () => {
    offers = [makeOffer()];
    renderPopup();
    expect(townController.pause).toHaveBeenCalled();
  });

  it('Hides the popup when closed, and shows a button that reopens it', async () => {
    offers = [makeOffer()];
    renderPopup();
    fireEvent.click(screen.getByLabelText('Close'));
    // The reopen button appears as soon as the popup hides, without waiting for its closing
    // animation
    const reopenButton = await screen.findByText('Incoming file (1)');
    expect(townController.unPause).toHaveBeenCalled();
    expect(townController.respondToFileOffer).not.toHaveBeenCalled();

    fireEvent.click(reopenButton);
    await waitFor(() => expect(screen.queryByText('Incoming file (1)')).toBeNull());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('Accepts a file offer, downloads the file, and confirms it was received', async () => {
    const offer = makeOffer();
    offers = [offer];
    townController.respondToFileOffer.mockResolvedValue({ ...offer, status: 'accepted' });
    townController.getFileDownloadURL.mockResolvedValue('https://example.com/download');
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderPopup();

    fireEvent.click(screen.getByText('Accept file'));

    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(townController.respondToFileOffer).toHaveBeenCalledWith(offer.id, 'accepted');
    expect(townController.getFileDownloadURL).toHaveBeenCalledWith(offer.fileID);
    expect((click.mock.instances[0] as unknown as HTMLAnchorElement).href).toEqual(
      'https://example.com/download',
    );
    expect(mockToast).toHaveBeenCalledWith({
      title: 'Download started',
      description: 'notes.pdf · 2.5 MB',
      status: 'success',
    });
    expect(await screen.findByText('File received')).toBeInTheDocument();
    expect(screen.getByText('Rami has been notified that you accepted.')).toBeInTheDocument();
    expect(screen.getByText('Accepted')).toBeInTheDocument();
    click.mockRestore();
  });

  it('Keeps the confirmation and supports downloading again', async () => {
    const offer = makeOffer();
    offers = [offer];
    townController.respondToFileOffer.mockResolvedValue({ ...offer, status: 'accepted' });
    townController.getFileDownloadURL.mockResolvedValue('https://example.com/download');
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { rerender } = renderPopup();
    fireEvent.click(screen.getByText('Accept file'));
    await screen.findByText('File received');

    offers = [];
    rerender(
      <ChakraProvider>
        <TownControllerContext.Provider value={townController}>
          <IncomingFileOfferPopup />
        </TownControllerContext.Provider>
      </ChakraProvider>,
    );
    fireEvent.click(screen.getByText('↓ Download'));

    await waitFor(() => expect(click).toHaveBeenCalledTimes(2));
    click.mockRestore();
  });

  it('Closes the confirmation without showing the reopen button', async () => {
    const offer = makeOffer();
    offers = [offer];
    townController.respondToFileOffer.mockResolvedValue({ ...offer, status: 'accepted' });
    townController.getFileDownloadURL.mockResolvedValue('https://example.com/download');
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderPopup();
    fireEvent.click(screen.getByText('Accept file'));
    await screen.findByText('File received');
    offers = [];

    fireEvent.click(screen.getByLabelText('Close'));

    await waitFor(() => expect(screen.queryByText('File received')).toBeNull());
    expect(screen.queryByText(/Incoming file/)).toBeNull();
    click.mockRestore();
  });

  it('Still confirms the offer when the download link cannot be fetched', async () => {
    const offer = makeOffer();
    offers = [offer];
    townController.respondToFileOffer.mockResolvedValue({ ...offer, status: 'accepted' });
    townController.getFileDownloadURL.mockRejectedValue(new Error('Not allowed'));
    renderPopup();

    fireEvent.click(screen.getByText('Accept file'));

    expect(await screen.findByText('File received')).toBeInTheDocument();
    expect(mockToast).toHaveBeenCalledWith({
      title: 'Unable to download file',
      description: 'Error: Not allowed',
      status: 'error',
    });
  });

  it('Accepts a link offer and opens the link in a new tab', async () => {
    const offer = makeOffer({ fileID: undefined, link: 'https://example.com/slides' });
    offers = [offer];
    townController.respondToFileOffer.mockResolvedValue({ ...offer, status: 'accepted' });
    const open = jest.spyOn(window, 'open').mockImplementation(() => null);
    renderPopup();

    fireEvent.click(screen.getByText('Accept link'));

    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        'https://example.com/slides',
        '_blank',
        'noopener,noreferrer',
      ),
    );
    expect(townController.getFileDownloadURL).not.toHaveBeenCalled();
    expect(await screen.findByText('Link received')).toBeInTheDocument();
    fireEvent.click(screen.getByText('↗ Open link'));
    expect(open).toHaveBeenCalledTimes(2);
    open.mockRestore();
  });

  it('Refuses to accept a link that is not http or https', () => {
    offers = [makeOffer({ fileID: undefined, link: 'javascript:alert(1)' })];
    const open = jest.spyOn(window, 'open').mockImplementation(() => null);
    renderPopup();

    fireEvent.click(screen.getByText('Accept link'));

    expect(townController.respondToFileOffer).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
    open.mockRestore();
  });

  it('Declines an offer', async () => {
    const offer = makeOffer();
    offers = [offer];
    townController.respondToFileOffer.mockResolvedValue({ ...offer, status: 'declined' });
    renderPopup();

    fireEvent.click(screen.getByText('Decline'));

    await waitFor(() =>
      expect(townController.respondToFileOffer).toHaveBeenCalledWith(offer.id, 'declined'),
    );
    expect(townController.getFileDownloadURL).not.toHaveBeenCalled();
  });

  it('Shows the town service error when answering fails', async () => {
    offers = [makeOffer()];
    townController.respondToFileOffer.mockRejectedValue(new Error('Offer has expired'));
    renderPopup();

    fireEvent.click(screen.getByText('Accept file'));

    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith({
        title: 'Unable to accept offer',
        description: 'Error: Offer has expired',
        status: 'error',
      }),
    );
  });

  it('Counts down to when the offer expires', () => {
    jest.useFakeTimers({ doNotFake: ['performance'] });
    offers = [makeOffer({ expiresAt: Date.now() + 30 * 1000 })];
    renderPopup();
    expect(screen.getByText('Expires in 30s')).toBeInTheDocument();
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(screen.getByText('Expires in 25s')).toBeInTheDocument();
    jest.useRealTimers();
  });

  it('Tells us when an offer sent to us expires or is canceled', () => {
    renderPopup();
    emitOfferUpdated(makeOffer({ status: 'expired' }));
    expect(mockToast).toHaveBeenCalledWith({ title: 'Offer from Rami expired', status: 'info' });
    emitOfferUpdated(makeOffer({ status: 'canceled' }));
    expect(mockToast).toHaveBeenCalledWith({
      title: 'Offer from Rami was canceled',
      status: 'info',
    });
  });

  it('Does not show messages for offers we sent, or for offers we answered', () => {
    renderPopup();
    emitOfferUpdated(makeOffer({ status: 'expired', recipientID: nanoid() }));
    emitOfferUpdated(makeOffer({ status: 'declined' }));
    expect(mockToast).not.toHaveBeenCalled();
  });
});
