import axios from 'axios';
import { mock, mockClear, MockProxy } from 'jest-mock-extended';
import { nanoid } from 'nanoid';
import { LoginController } from '../contexts/LoginControllerContext';
import { ApiError, TownsService } from '../generated/client';
import {
  EventNames,
  getEventListener,
  mockTownControllerConnection,
  ReceivedEventParameter,
} from '../TestUtils';
import {
  ChatMessage,
  ConversationArea as ConversationAreaModel,
  CoveyTownSocket,
  DroppedFile,
  DropFileAck,
  FileOffer,
  FileOfferAck,
  PickUpFileAck,
  Player as PlayerModel,
  PlayerLocation,
  ServerToClientEvents,
  SharedFile,
  TownJoinResponse,
  ViewingArea,
} from '../types/CoveyTownSocket';
import { isConversationArea, isViewingArea } from '../types/TypeUtils';
import PlayerController from './PlayerController';
import TownController, { TownEvents } from './TownController';
import ViewingAreaController from './interactable/ViewingAreaController';

/**
 * Mocks the socket-io client constructor such that it will always return the same
 * mockSocket instance. Returns that mockSocket instance to the caller of this function,
 * allowing tests to make assertions about the messages emitted to the socket, and also to
 * simulate the receipt of events, @see getEventListener
 */
const mockSocket = mock<CoveyTownSocket>();
jest.mock('socket.io-client', () => {
  const actual = jest.requireActual('socket.io-client');
  return {
    ...actual,
    io: () => mockSocket,
  };
});

describe('TownController', () => {
  let mockLoginController: MockProxy<LoginController>;
  let userName: string;
  let townID: string;
  beforeAll(() => {
    mockLoginController = mock<LoginController>();
    process.env.NEXT_PUBLIC_TOWNS_SERVICE_URL = 'test';
  });
  let testController: TownController;

  /**
   * Testing harness that mocks the arrival of an event from the CoveyTownSocket and expects that
   * a given listener is invoked, optionally with an expected listener parameter.
   *
   * Returns a mock listener callback that represents the listener under expectation
   *
   * @param receivedEvent
   * @param receivedParameter
   * @param listenerToExpect
   * @param expectedListenerParam
   * @returns mock listener mock
   */
  const emitEventAndExpectListenerFiring = <
    ReceivedEventFromSocket extends EventNames<ServerToClientEvents>,
    ExpectedListenerName extends EventNames<TownEvents>,
  >(
    receivedEvent: ReceivedEventFromSocket,
    receivedParameter: ReceivedEventParameter<ReceivedEventFromSocket>,
    listenerToExpect: ExpectedListenerName,
    expectedListenerParam?: Parameters<TownEvents[ExpectedListenerName]>[0],
  ): jest.MockedFunction<TownEvents[ExpectedListenerName]> => {
    const eventListener = getEventListener(mockSocket, receivedEvent);
    const mockListener = jest.fn() as jest.MockedFunction<TownEvents[ExpectedListenerName]>;
    testController.addListener(listenerToExpect, mockListener);
    eventListener(receivedParameter);
    if (expectedListenerParam === undefined) {
      expect(mockListener).toHaveBeenCalled();
    } else {
      expect(mockListener).toHaveBeenCalledWith(expectedListenerParam);
    }
    return mockListener;
  };

  beforeEach(() => {
    mockClear(mockSocket);
    userName = nanoid();
    townID = nanoid();
    testController = new TownController({ userName, townID, loginController: mockLoginController });
  });
  describe('With an unsuccesful connection', () => {
    it('Throws an error', async () => {
      mockSocket.on.mockImplementation((eventName, eventListener) => {
        if (eventName === 'disconnect') {
          const listener = eventListener as () => void;
          listener();
        }
        return mockSocket;
      });
      await expect(testController.connect()).rejects.toThrowError();
      mockSocket.on.mockReset();
    });
  });
  describe('With a successful connection', () => {
    let townJoinResponse: TownJoinResponse;

    beforeEach(async () => {
      townJoinResponse = await mockTownControllerConnection(testController, mockSocket);
    });
    it('Initializes the properties of the controller', () => {
      expect(testController.providerVideoToken).toEqual(townJoinResponse.providerVideoToken);
      expect(testController.friendlyName).toEqual(townJoinResponse.friendlyName);
      expect(testController.townIsPubliclyListed).toEqual(townJoinResponse.isPubliclyListed);
      expect(testController.sessionToken).toEqual(townJoinResponse.sessionToken);
      expect(testController.userID).toEqual(townJoinResponse.userID);
    });

    it('Forwards update town calls to local CoveyTownEvents listeners', () => {
      const newFriendlyName = nanoid();
      emitEventAndExpectListenerFiring(
        'townSettingsUpdated',
        { friendlyName: newFriendlyName },
        'townSettingsUpdated',
        { friendlyName: newFriendlyName },
      );
    });
    it('Forwards delete town calls to local CoveyTownEvents listeners', () => {
      emitEventAndExpectListenerFiring('townClosing', undefined, 'disconnect', undefined);
    });
    it('Forwards chat messages to local CoveyTownEvents listeners', () => {
      const message: ChatMessage = {
        author: nanoid(),
        body: nanoid(),
        dateCreated: new Date(),
        sid: nanoid(),
      };
      emitEventAndExpectListenerFiring('chatMessage', message, 'chatMessage', message);
    });
    it("Emits the local player's movement updates to the socket and to locally subscribed CoveyTownEvents listeners", () => {
      const newLocation: PlayerLocation = { ...testController.ourPlayer.location, x: 10, y: 10 };
      const expectedPlayerUpdate = testController.ourPlayer;
      expectedPlayerUpdate.location = newLocation;
      const movedPlayerListener = jest.fn();

      testController.addListener('playerMoved', movedPlayerListener);

      testController.emitMovement(newLocation);

      //Emits the event to the socket
      expect(mockSocket.emit).toBeCalledWith('playerMovement', newLocation);

      //Emits the playerMovement event to locally subscribed listerners, indicating that the player moved
      expect(movedPlayerListener).toBeCalledWith(expectedPlayerUpdate);

      //Uses the correct (new) location when emitting that update locally
      expect(expectedPlayerUpdate.location).toEqual(newLocation);
    });
    it('Emits locally written chat messages to the socket, and dispatches no other events', () => {
      const testMessage: ChatMessage = {
        author: nanoid(),
        body: nanoid(),
        dateCreated: new Date(),
        sid: nanoid(),
      };
      testController.emitChatMessage(testMessage);

      expect(mockSocket.emit).toBeCalledWith('chatMessage', testMessage);
    });
    // Written with Claude Code (AI-assisted); transcript available on request
    describe('uploadFile', () => {
      const file = new File(['shared notes'], 'notes.txt', { type: 'text/plain' });
      const uploadedFile: SharedFile = {
        id: nanoid(),
        fileName: 'notes.txt',
        mimeType: 'text/plain',
        size: 12,
        uploaderID: nanoid(),
        createdAt: Date.now(),
      };
      let post: jest.SpyInstance;
      beforeEach(() => {
        post = jest.spyOn(axios, 'post');
      });
      afterEach(() => {
        post.mockRestore();
      });
      it('Uploads with the session token and returns file metadata', async () => {
        post.mockResolvedValue({ data: uploadedFile });
        await expect(testController.uploadFile(file)).resolves.toEqual(uploadedFile);
        expect(post).toHaveBeenCalledTimes(1);
        const [url, body, config] = post.mock.calls[0];
        expect(url).toEqual(`test/towns/${townID}/files`);
        expect((body as FormData).get('file')).toBeInstanceOf(File);
        expect(config.headers).toEqual({ 'X-Session-Token': townJoinResponse.sessionToken });
      });
      it('Reports upload progress as a fraction of the file sent', async () => {
        post.mockImplementation(async (_url, _body, config) => {
          config.onUploadProgress({ loaded: 3, total: 12 });
          config.onUploadProgress({ loaded: 12, total: 12 });
          return { data: uploadedFile };
        });
        const onProgress = jest.fn();
        await testController.uploadFile(file, onProgress);
        expect(onProgress.mock.calls).toEqual([[0.25], [1]]);
      });
      it('Throws an error with the town service error when the upload is rejected', async () => {
        post.mockRejectedValue({
          isAxiosError: true,
          response: { status: 413, data: { message: 'File is larger than 10 MB' } },
        });
        await expect(testController.uploadFile(file)).rejects.toThrow('File is larger than 10 MB');
      });
      it('Rethrows errors that have no reason from the townService', async () => {
        const networkError = new Error('Network Error');
        post.mockRejectedValue(networkError);
        await expect(testController.uploadFile(file)).rejects.toBe(networkError);
      });
    });
    // Written with Claude Code (AI-assisted); transcript available on request
    describe('getFileDownloadURL', () => {
      it('Returns a download link using the session token', async () => {
        const fileID = nanoid();
        const getFileDownloadUrl = jest
          .spyOn(TownsService.prototype, 'getFileDownloadUrl')
          .mockResolvedValue({ url: 'https://example.com/file' } as never);
        await expect(testController.getFileDownloadURL(fileID)).resolves.toEqual(
          'https://example.com/file',
        );
        expect(getFileDownloadUrl).toHaveBeenCalledWith(
          townID,
          fileID,
          townJoinResponse.sessionToken,
        );
        getFileDownloadUrl.mockRestore();
      });
      it('Preserves download rejection messages', async () => {
        const refused = new ApiError(
          { method: 'GET', url: '/towns/{townID}/files/{fileID}' },
          {
            url: '',
            ok: false,
            status: 400,
            statusText: 'Bad Request',
            body: { message: 'This file is no longer available' },
          },
          'Bad Request',
        );
        const networkError = new Error('Network Error');
        const getFileDownloadUrl = jest
          .spyOn(TownsService.prototype, 'getFileDownloadUrl')
          .mockRejectedValueOnce(refused as never)
          .mockRejectedValueOnce(networkError as never);
        await expect(testController.getFileDownloadURL(nanoid())).rejects.toThrow(
          'This file is no longer available',
        );
        await expect(testController.getFileDownloadURL(nanoid())).rejects.toBe(networkError);
        getFileDownloadUrl.mockRestore();
      });
    });
    // Written with Claude Code (AI-assisted); transcript available on request
    describe('Dropped files', () => {
      const makeDrop = (overrides: Partial<DroppedFile> = {}): DroppedFile => ({
        id: nanoid(),
        fileID: nanoid(),
        fileName: 'notes.txt',
        mimeType: 'text/plain',
        size: 12,
        ownerID: nanoid(),
        ownerName: 'Owner',
        x: 10,
        y: 20,
        droppedAt: Date.now(),
        ...overrides,
      });
      const ackNextRequestWith = (result: DropFileAck | PickUpFileAck) => {
        mockSocket.emit.mockImplementationOnce((...args: unknown[]) => {
          (args[args.length - 1] as (ackResult: unknown) => void)(result);
          return mockSocket;
        });
      };
      it('Tracks files that are dropped, once each, and tells listeners', () => {
        const drop = makeDrop();
        const listener = emitEventAndExpectListenerFiring('fileDropped', drop, 'fileDropsChanged', [
          drop,
        ]);
        getEventListener(mockSocket, 'fileDropped')(drop);
        expect(listener).toHaveBeenCalledTimes(1);
        expect(testController.droppedFiles).toEqual([drop]);
      });
      it('Forgets files that leave the ground, and passes on the removed drop', () => {
        const first = makeDrop();
        const second = makeDrop();
        getEventListener(mockSocket, 'fileDropped')(first);
        getEventListener(mockSocket, 'fileDropped')(second);
        const removed = jest.fn();
        testController.addListener('fileDropRemoved', removed);
        const removal = { dropID: first.id, reason: 'unavailable' as const };
        getEventListener(mockSocket, 'fileDropRemoved')(removal);
        expect(testController.droppedFiles).toEqual([second]);
        expect(removed).toHaveBeenCalledWith(removal, first);
      });
      it('Asks the townService to drop a file and returns the drop', async () => {
        const drop = makeDrop();
        ackNextRequestWith({ isOK: true, drop });
        await expect(testController.dropFile(drop.fileID)).resolves.toEqual(drop);
        expect(mockSocket.emit).toHaveBeenCalledWith(
          'dropFile',
          { fileID: drop.fileID },
          expect.any(Function),
        );
      });
      it('Throws the town service error when a drop is refused', async () => {
        ackNextRequestWith({ isOK: false, error: 'You already have 3 files on the ground' });
        await expect(testController.dropFile('x')).rejects.toThrow(
          'You already have 3 files on the ground',
        );
      });
      it('Puts a picked up file in our file storage', async () => {
        const drop = makeDrop();
        const file: SharedFile = {
          id: drop.fileID,
          fileName: drop.fileName,
          mimeType: drop.mimeType,
          size: drop.size,
          uploaderID: drop.ownerID,
          createdAt: 0,
        };
        ackNextRequestWith({ isOK: true, drop, file });
        const listener = jest.fn();
        testController.addListener('fileStorageChanged', listener);
        await expect(testController.pickUpFile(drop.id)).resolves.toEqual(file);
        expect(mockSocket.emit).toHaveBeenCalledWith(
          'pickUpFile',
          { dropID: drop.id },
          expect.any(Function),
        );
        expect(testController.fileStorage).toEqual([file]);
        expect(listener).toHaveBeenCalledWith([file]);
      });
      it('Does not change our file storage when a pick-up is refused', async () => {
        ackNextRequestWith({ isOK: false, error: 'You are too far away to pick that up' });
        await expect(testController.pickUpFile('x')).rejects.toThrow('too far away');
        expect(testController.fileStorage).toEqual([]);
      });
      it('Keeps a file we accepted from an offer in our file storage', () => {
        const offer: FileOffer = {
          id: nanoid(),
          senderID: nanoid(),
          recipientID: townJoinResponse.userID,
          fileName: 'offered.txt',
          fileID: nanoid(),
          mimeType: 'text/plain',
          size: 5,
          status: 'accepted',
          createdAt: 1,
          expiresAt: 2,
        };
        getEventListener(mockSocket, 'fileOfferUpdated')(offer);
        expect(testController.fileStorage).toEqual([
          expect.objectContaining({ id: offer.fileID, fileName: 'offered.txt' }),
        ]);
        // Offers we sent, and offers that were declined, do not add anything
        getEventListener(mockSocket, 'fileOfferUpdated')({ ...offer, recipientID: 'someone' });
        getEventListener(mockSocket, 'fileOfferUpdated')({ ...offer, id: 'b', status: 'declined' });
        expect(testController.fileStorage).toHaveLength(1);
      });
    });
    describe('File offers', () => {
      const makeOffer = (overrides: Partial<FileOffer> = {}): FileOffer => ({
        id: nanoid(),
        senderID: nanoid(),
        recipientID: townJoinResponse.userID,
        fileName: 'notes.txt',
        fileID: nanoid(),
        mimeType: 'text/plain',
        size: 12,
        status: 'pending',
        createdAt: Date.now(),
        expiresAt: Date.now() + 60000,
        ...overrides,
      });
      /** Makes the socket answer the next emitted request with the given acknowledgement */
      const ackNextRequestWith = (result: FileOfferAck) => {
        mockSocket.emit.mockImplementationOnce((...args: unknown[]) => {
          (args[args.length - 1] as (ackResult: FileOfferAck) => void)(result);
          return mockSocket;
        });
      };

      it('Tracks offers sent to us and forwards them to listeners', () => {
        const offer = makeOffer();
        emitEventAndExpectListenerFiring('fileOfferReceived', offer, 'fileOfferReceived', offer);
        expect(testController.incomingFileOffers).toEqual([offer]);
      });
      it('Emits incomingFileOffersChanged with the offers in the order they arrived', () => {
        const first = makeOffer();
        const second = makeOffer();
        const listener = getEventListener(mockSocket, 'fileOfferReceived');
        const changed = jest.fn();
        testController.addListener('incomingFileOffersChanged', changed);
        listener(first);
        listener(second);
        expect(changed).toHaveBeenLastCalledWith([first, second]);
      });
      it('Drops an incoming offer once it is no longer pending, and forwards the update', () => {
        const offer = makeOffer();
        getEventListener(mockSocket, 'fileOfferReceived')(offer);
        const changed = jest.fn();
        testController.addListener('incomingFileOffersChanged', changed);
        const expired = { ...offer, status: 'expired' as const };
        emitEventAndExpectListenerFiring('fileOfferUpdated', expired, 'fileOfferUpdated', expired);
        expect(testController.incomingFileOffers).toEqual([]);
        expect(changed).toHaveBeenCalledWith([]);
      });
      it('Does not emit incomingFileOffersChanged for updates to offers we sent', () => {
        const changed = jest.fn();
        testController.addListener('incomingFileOffersChanged', changed);
        const sent = makeOffer({ senderID: townJoinResponse.userID, status: 'accepted' });
        emitEventAndExpectListenerFiring('fileOfferUpdated', sent, 'fileOfferUpdated', sent);
        expect(changed).not.toHaveBeenCalled();
      });
      it('Sends createFileOffer and resolves with the new offer', async () => {
        const offer = makeOffer();
        const request = { recipientID: offer.recipientID, fileName: offer.fileName };
        ackNextRequestWith({ isOK: true, offer });
        await expect(testController.createFileOffer(request)).resolves.toEqual(offer);
        expect(mockSocket.emit).toHaveBeenCalledWith(
          'createFileOffer',
          request,
          expect.any(Function),
        );
      });
      it('Sends respondToFileOffer and resolves with the updated offer', async () => {
        const offer = makeOffer({ status: 'accepted' });
        ackNextRequestWith({ isOK: true, offer });
        await expect(testController.respondToFileOffer(offer.id, 'accepted')).resolves.toEqual(
          offer,
        );
        expect(mockSocket.emit).toHaveBeenCalledWith(
          'respondToFileOffer',
          { offerID: offer.id, response: 'accepted' },
          expect.any(Function),
        );
      });
      it('Sends cancelFileOffer and resolves with the updated offer', async () => {
        const offer = makeOffer({ status: 'canceled' });
        ackNextRequestWith({ isOK: true, offer });
        await expect(testController.cancelFileOffer(offer.id)).resolves.toEqual(offer);
        expect(mockSocket.emit).toHaveBeenCalledWith(
          'cancelFileOffer',
          { offerID: offer.id },
          expect.any(Function),
        );
      });
      it('Rejects with the town service error when a request fails', async () => {
        ackNextRequestWith({ isOK: false, error: 'Offer has expired' });
        await expect(testController.respondToFileOffer(nanoid(), 'declined')).rejects.toThrow(
          'Offer has expired',
        );
      });
      it('Rejects if the townService does not answer in time', async () => {
        jest.useFakeTimers({ doNotFake: ['performance'] });
        const response = testController.cancelFileOffer(nanoid());
        jest.runOnlyPendingTimers();
        await expect(response).rejects.toThrow('Request timed out');
        jest.useRealTimers();
      });
    });
    it('Emits interactableAreasChanged when a conversation area is created', () => {
      const newConvArea = townJoinResponse.interactables.find(
        eachInteractable => isConversationArea(eachInteractable) && !eachInteractable.topic,
      ) as ConversationAreaModel;
      if (newConvArea) {
        newConvArea.topic = nanoid();
        newConvArea.occupants = [townJoinResponse.userID];
        emitEventAndExpectListenerFiring(
          'interactableUpdate',
          newConvArea,
          'interactableAreasChanged',
        );
      } else {
        fail('Did not find an existing, empty conversation area in the town join response');
      }
    });
    describe('interactableUpdate events', () => {
      describe('Conversation Area updates', () => {
        function emptyConversationArea() {
          return {
            ...(townJoinResponse.interactables.find(
              eachInteractable =>
                isConversationArea(eachInteractable) && eachInteractable.occupants.length == 0,
            ) as ConversationAreaModel),
          };
        }
        function occupiedConversationArea() {
          return {
            ...(townJoinResponse.interactables.find(
              eachInteractable =>
                isConversationArea(eachInteractable) && eachInteractable.occupants.length > 0,
            ) as ConversationAreaModel),
          };
        }
        it('Emits a interactableAreasChanged event with the updated list of conversation areas if the area is newly occupied', () => {
          const convArea = emptyConversationArea();
          convArea.occupants = [townJoinResponse.userID];
          convArea.topic = nanoid();
          const updatedConversationAreas = testController.conversationAreas;

          emitEventAndExpectListenerFiring(
            'interactableUpdate',
            convArea,
            'interactableAreasChanged',
          );

          const updatedController = updatedConversationAreas.find(
            eachArea => eachArea.id === convArea.id,
          );
          expect(updatedController?.topic).toEqual(convArea.topic);
          expect(updatedController?.occupants.map(eachOccupant => eachOccupant.id)).toEqual(
            convArea.occupants,
          );
          expect(updatedController?.toInteractableAreaModel()).toEqual({
            id: convArea.id,
            topic: convArea.topic,
            occupants: [townJoinResponse.userID],
            type: 'ConversationArea',
          });
        });
        it('Emits a interactableAreasChanged event with the updated list of converation areas if the area is newly vacant', () => {
          const convArea = occupiedConversationArea();
          convArea.occupants = [];
          convArea.topic = undefined;
          const updatedConversationAreas = testController.conversationAreas;

          emitEventAndExpectListenerFiring(
            'interactableUpdate',
            convArea,
            'interactableAreasChanged',
          );
          const updatedController = updatedConversationAreas.find(
            eachArea => eachArea.id === convArea.id,
          );
          expect(updatedController?.topic).toEqual(convArea.topic);
          expect(updatedController?.occupants.map(eachOccupant => eachOccupant.id)).toEqual(
            convArea.occupants,
          );
        });
        it('Does not emit a conversationAreasChanged event if the set of active areas has not changed', () => {
          const convArea = occupiedConversationArea();
          convArea.topic = nanoid();
          const updatedConversationAreas = testController.conversationAreas;

          const eventListener = getEventListener(mockSocket, 'interactableUpdate');
          const mockListener = jest.fn() as jest.MockedFunction<
            TownEvents['interactableAreasChanged']
          >;
          testController.addListener('interactableAreasChanged', mockListener);
          eventListener(convArea);
          expect(mockListener).not.toBeCalled();

          const updatedController = updatedConversationAreas.find(
            eachArea => eachArea.id === convArea.id,
          );
          expect(updatedController?.topic).toEqual(convArea.topic);
          expect(updatedController?.occupants.map(eachOccupant => eachOccupant.id)).toEqual(
            convArea.occupants,
          );
        });
        it('Emits a topicChange event if the topic of a conversation area changes', () => {
          const convArea = occupiedConversationArea();
          convArea.topic = nanoid();
          //Set up a topicChange listener
          const topicChangeListener = jest.fn();
          const convAreaController = testController.conversationAreas.find(
            eachArea => eachArea.id === convArea.id,
          );
          if (!convAreaController) {
            fail('Could not find conversation area controller');
            return;
          }
          convAreaController.addListener('topicChange', topicChangeListener);

          // Perform the update
          const eventListener = getEventListener(mockSocket, 'interactableUpdate');
          eventListener(convArea);

          expect(topicChangeListener).toBeCalledWith(convArea.topic);
        });
        it('Does not emit a topicChange event if the topic is unchanged', () => {
          const convArea = occupiedConversationArea();
          //Set up a topicChange listener
          const topicChangeListener = jest.fn();
          const convAreaController = testController.conversationAreas.find(
            eachArea => eachArea.id === convArea.id,
          );
          if (!convAreaController) {
            fail('Could not find conversation area controller');
          }
          convAreaController.addListener('topicChange', topicChangeListener);

          // Perform the update
          const eventListener = getEventListener(mockSocket, 'interactableUpdate');
          eventListener(convArea);

          expect(topicChangeListener).not.toBeCalled();
        });
        it('Emits an occupantsChange event if the occupants changed', () => {
          const convArea = occupiedConversationArea();
          convArea.occupants = [townJoinResponse.userID, townJoinResponse.currentPlayers[1].id];

          //Set up an occupantsChange listener
          const occupantsChangeListener = jest.fn();
          const convAreaController = testController.conversationAreas.find(
            eachArea => eachArea.id === convArea.id,
          );
          if (!convAreaController) {
            fail('Could not find conversation area controller');
          }
          convAreaController.addListener('occupantsChange', occupantsChangeListener);

          // Perform the update
          const eventListener = getEventListener(mockSocket, 'interactableUpdate');
          eventListener(convArea);

          expect(occupantsChangeListener).toBeCalledTimes(1);
        });
        it('Does not emit an occupantsChange if the occupants have not changed', () => {
          const convArea = occupiedConversationArea();
          convArea.topic = nanoid();

          //Set up an occupantsChange listener
          const occupantsChangeListener = jest.fn();
          const convAreaController = testController.conversationAreas.find(
            eachArea => eachArea.id === convArea.id,
          );
          if (!convAreaController) {
            fail('Could not find conversation area controller');
          }
          convAreaController.addListener('occupantsChange', occupantsChangeListener);

          // Perform the update
          const eventListener = getEventListener(mockSocket, 'interactableUpdate');
          eventListener(convArea);

          expect(occupantsChangeListener).not.toBeCalled();
        });
      });
      describe('Viewing Area updates', () => {
        function viewingAreaOnTown() {
          return {
            ...(townJoinResponse.interactables.find(eachInteractable =>
              isViewingArea(eachInteractable),
            ) as ViewingArea),
          };
        }
        let viewingArea: ViewingArea;
        let viewingAreaController: ViewingAreaController;
        let eventListener: (update: ViewingArea) => void;
        beforeEach(() => {
          viewingArea = viewingAreaOnTown();
          const controller = testController.viewingAreas.find(
            eachArea => eachArea.id === viewingArea.id,
          );
          if (!controller) {
            fail(`Could not find viewing area controller for viewing area ${viewingArea.id}`);
          }
          viewingAreaController = controller;
          eventListener = getEventListener(mockSocket, 'interactableUpdate');
        });
        it('Updates the viewing area model', () => {
          viewingArea.video = nanoid();
          viewingArea.elapsedTimeSec++;
          viewingArea.isPlaying = !viewingArea.isPlaying;

          eventListener(viewingArea);

          expect(viewingAreaController.toInteractableAreaModel()).toEqual(viewingArea);
        });
        it('Emits a playbackChange event if isPlaying changes', () => {
          const listener = jest.fn();
          viewingAreaController.addListener('playbackChange', listener);

          viewingArea.isPlaying = !viewingArea.isPlaying;
          eventListener(viewingArea);
          expect(listener).toBeCalledWith(viewingArea.isPlaying);
        });
        it('Emits a progressChange event if the elapsedTimeSec chagnes', () => {
          const listener = jest.fn();
          viewingAreaController.addListener('progressChange', listener);

          viewingArea.elapsedTimeSec++;
          eventListener(viewingArea);
          expect(listener).toBeCalledWith(viewingArea.elapsedTimeSec);
        });
        it('Emits a videoChange event if the video changes', () => {
          const listener = jest.fn();
          viewingAreaController.addListener('videoChange', listener);

          viewingArea.video = nanoid();
          eventListener(viewingArea);
          expect(listener).toBeCalledWith(viewingArea.video);
        });
      });
    });
  });
  describe('Processing events that are received over the socket from the townService', () => {
    let testPlayer: PlayerModel;
    let testPlayerPlayersChangedFn: jest.MockedFunction<TownEvents['playersChanged']>;

    beforeEach(() => {
      //Create a new PlayerModel
      testPlayer = {
        id: nanoid(),
        location: { moving: false, rotation: 'back', x: 0, y: 1, interactableID: nanoid() },
        userName: nanoid(),
      };
      //Add that player to the test town
      testPlayerPlayersChangedFn = emitEventAndExpectListenerFiring(
        'playerJoined',
        testPlayer,
        'playersChanged',
      );
    });
    it('Emits playersChanged events when players join', () => {
      expect(testPlayerPlayersChangedFn).toBeCalledWith([
        PlayerController.fromPlayerModel(testPlayer),
      ]);
    });

    it('Emits playersChanged events when players leave', () => {
      emitEventAndExpectListenerFiring('playerDisconnect', testPlayer, 'playersChanged', []);
    });
    it('Emits playerMoved events when players join', async () => {
      emitEventAndExpectListenerFiring(
        'playerJoined',
        testPlayer,
        'playerMoved',
        PlayerController.fromPlayerModel(testPlayer),
      );
    });
    it('Emits playerMoved events when players move', async () => {
      testPlayer.location = {
        moving: true,
        rotation: 'front',
        x: 1,
        y: 0,
        interactableID: nanoid(),
      };
      emitEventAndExpectListenerFiring(
        'playerMoved',
        testPlayer,
        'playerMoved',
        PlayerController.fromPlayerModel(testPlayer),
      );
    });
  });
  it('Disconnects the socket and clears the coveyTownController when disconnection', async () => {
    emitEventAndExpectListenerFiring('townClosing', undefined, 'disconnect');
    expect(mockLoginController.setTownController).toBeCalledWith(null);
  });
});
