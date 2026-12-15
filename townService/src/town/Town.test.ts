// AI-assistance disclaimer: Bulletin-board tests developed with OpenAI Codex assistance.
// AI disclosure: parts of this file (file offer handling) were written with the help of Claude
// (Anthropic). Claude transcripts can be provided if necessary.
import { ITiledMap } from '@jonbell/tiled-map-type-guard';
import * as fs from 'fs/promises';
import { DeepMockProxy, mockClear, mockDeep, mockReset } from 'jest-mock-extended';
import { nanoid } from 'nanoid';
import * as path from 'path';
import FileStore from '../lib/FileStore';
import IFileStorage from '../lib/IFileStorage';
import Player from '../lib/Player';
import AgoraVideo from '../lib/AgoraVideo';
import {
  ClientEventTypes,
  expectArraysToContainSameMembers,
  getEventListener,
  getLastEmittedEvent,
  MockedPlayer,
  mockPlayer,
} from '../TestUtils';
import {
  BulletinBoardArea as BulletinBoardModel,
  ChatMessage,
  FileOfferAck,
  Interactable,
  PlayerID,
  PlayerLocation,
  SharedFile,
  TownEmitter,
  ViewingArea as ViewingAreaModel,
} from '../types/CoveyTownSocket';
import ConversationArea from './ConversationArea';
import Town, { HANDED_OFF_FILE_TTL_MS, UNUSED_UPLOAD_TTL_MS } from './Town';

const mockVideoClient = mockDeep<AgoraVideo>();
jest.spyOn(AgoraVideo, 'getInstance').mockReturnValue(mockVideoClient);

type TestMapDict = {
  [key in string]: ITiledMap;
};
const testingMaps: TestMapDict = {
  twoConv: {
    tiledversion: '1.9.0',
    tileheight: 32,
    tilesets: [],
    tilewidth: 32,
    type: 'map',
    layers: [
      {
        id: 4,
        name: 'Objects',
        objects: [
          {
            type: 'ConversationArea',
            height: 237,
            id: 39,
            name: 'Name1',
            rotation: 0,
            visible: true,
            width: 326,
            x: 40,
            y: 120,
          },
          {
            type: 'ConversationArea',
            height: 266,
            id: 43,
            name: 'Name2',
            rotation: 0,
            visible: true,
            width: 467,
            x: 612,
            y: 120,
          },
        ],
        opacity: 1,
        type: 'objectgroup',
        visible: true,
        x: 0,
        y: 0,
      },
    ],
  },
  overlapping: {
    tiledversion: '1.9.0',
    tileheight: 32,
    tilesets: [],
    tilewidth: 32,
    type: 'map',
    layers: [
      {
        id: 4,
        name: 'Objects',
        objects: [
          {
            type: 'ConversationArea',
            height: 237,
            id: 39,
            name: 'Name1',
            rotation: 0,
            visible: true,
            width: 326,
            x: 40,
            y: 120,
          },
          {
            type: 'ConversationArea',
            height: 266,
            id: 43,
            name: 'Name2',
            rotation: 0,
            visible: true,
            width: 467,
            x: 40,
            y: 120,
          },
        ],
        opacity: 1,
        type: 'objectgroup',
        visible: true,
        x: 0,
        y: 0,
      },
    ],
  },
  noObjects: {
    tiledversion: '1.9.0',
    tileheight: 32,
    tilesets: [],
    tilewidth: 32,
    type: 'map',
    layers: [],
  },
  duplicateNames: {
    tiledversion: '1.9.0',
    tileheight: 32,
    tilesets: [],
    tilewidth: 32,
    type: 'map',
    layers: [
      {
        id: 4,
        name: 'Objects',
        objects: [
          {
            type: 'ConversationArea',
            height: 237,
            id: 39,
            name: 'Name1',
            rotation: 0,
            visible: true,
            width: 326,
            x: 40,
            y: 120,
          },
          {
            type: 'ConversationArea',
            height: 266,
            id: 43,
            name: 'Name1',
            rotation: 0,
            visible: true,
            width: 467,
            x: 612,
            y: 120,
          },
        ],
        opacity: 1,
        type: 'objectgroup',
        visible: true,
        x: 0,
        y: 0,
      },
    ],
  },
  twoViewing: {
    tiledversion: '1.9.0',
    tileheight: 32,
    tilesets: [],
    tilewidth: 32,
    type: 'map',
    layers: [
      {
        id: 4,
        name: 'Objects',
        objects: [
          {
            type: 'ViewingArea',
            height: 237,
            id: 39,
            name: 'Name1',
            rotation: 0,
            visible: true,
            width: 326,
            x: 40,
            y: 120,
          },
          {
            type: 'ViewingArea',
            height: 266,
            id: 43,
            name: 'Name2',
            rotation: 0,
            visible: true,
            width: 467,
            x: 612,
            y: 120,
          },
        ],
        opacity: 1,
        type: 'objectgroup',
        visible: true,
        x: 0,
        y: 0,
      },
    ],
  },
  twoConvOneViewing: {
    tiledversion: '1.9.0',
    tileheight: 32,
    tilesets: [],
    tilewidth: 32,
    type: 'map',
    layers: [
      {
        id: 4,
        name: 'Objects',
        objects: [
          {
            type: 'ConversationArea',
            height: 237,
            id: 39,
            name: 'Name1',
            rotation: 0,
            visible: true,
            width: 326,
            x: 40,
            y: 120,
          },
          {
            type: 'ConversationArea',
            height: 266,
            id: 43,
            name: 'Name2',
            rotation: 0,
            visible: true,
            width: 467,
            x: 612,
            y: 120,
          },
          {
            type: 'ViewingArea',
            height: 237,
            id: 54,
            name: 'Name3',
            properties: [
              {
                name: 'video',
                type: 'string',
                value: 'someURL',
              },
            ],
            rotation: 0,
            visible: true,
            width: 326,
            x: 155,
            y: 566,
          },
        ],
        opacity: 1,
        type: 'objectgroup',
        visible: true,
        x: 0,
        y: 0,
      },
    ],
  },
  twoConvTwoViewing: {
    tiledversion: '1.9.0',
    tileheight: 32,
    tilesets: [],
    tilewidth: 32,
    type: 'map',
    layers: [
      {
        id: 4,
        name: 'Objects',
        objects: [
          {
            type: 'ConversationArea',
            height: 237,
            id: 39,
            name: 'Name1',
            rotation: 0,
            visible: true,
            width: 326,
            x: 40,
            y: 120,
          },
          {
            type: 'ConversationArea',
            height: 266,
            id: 43,
            name: 'Name2',
            rotation: 0,
            visible: true,
            width: 467,
            x: 612,
            y: 120,
          },
          {
            type: 'ViewingArea',
            height: 237,
            id: 54,
            name: 'Name3',
            properties: [
              {
                name: 'video',
                type: 'string',
                value: 'someURL',
              },
            ],
            rotation: 0,
            visible: true,
            width: 326,
            x: 155,
            y: 566,
          },
          {
            type: 'ViewingArea',
            height: 237,
            id: 55,
            name: 'Name4',
            properties: [
              {
                name: 'video',
                type: 'string',
                value: 'someURL',
              },
            ],
            rotation: 0,
            visible: true,
            width: 326,
            x: 600,
            y: 1200,
          },
        ],
        opacity: 1,
        type: 'objectgroup',
        visible: true,
        x: 0,
        y: 0,
      },
    ],
  },
};

describe('Town', () => {
  const townEmitter: DeepMockProxy<TownEmitter> = mockDeep<TownEmitter>();
  let town: Town;
  let player: Player;
  let playerTestData: MockedPlayer;
  let playerID: PlayerID;

  beforeEach(async () => {
    town = new Town(nanoid(), false, nanoid(), townEmitter);
    playerTestData = mockPlayer(town.townID);
    player = await town.addPlayer(playerTestData.userName, playerTestData.socket);
    playerTestData.player = player;
    playerID = player.id;
    // Set this dummy player to be off the map so that they do not show up in conversation areas
    playerTestData.moveTo(-1, -1);

    mockReset(townEmitter);
  });

  it('constructor should set its properties', () => {
    const townName = `FriendlyNameTest-${nanoid()}`;
    const townID = nanoid();
    const testTown = new Town(townName, true, townID, townEmitter);
    expect(testTown.friendlyName).toBe(townName);
    expect(testTown.townID).toBe(townID);
    expect(testTown.isPubliclyListed).toBe(true);
  });
  describe('addPlayer', () => {
    it('should use the townID and player ID properties when requesting a video token', async () => {
      const newPlayer = mockPlayer(town.townID);
      mockVideoClient.getTokenForTown.mockClear();
      const newPlayerObj = await town.addPlayer(newPlayer.userName, newPlayer.socket);

      expect(mockVideoClient.getTokenForTown).toBeCalledTimes(1);
      expect(mockVideoClient.getTokenForTown).toBeCalledWith(town.townID, newPlayerObj.id);
    });
    it('should register callbacks for all client-to-server events', () => {
      const expectedEvents: ClientEventTypes[] = [
        'disconnect',
        'chatMessage',
        'playerMovement',
        'interactableUpdate',
      ];
      expectedEvents.forEach(eachEvent =>
        expect(getEventListener(playerTestData.socket, eachEvent)).toBeDefined(),
      );
    });
    describe('[T1] interactableUpdate callback', () => {
      let interactableUpdateHandler: (update: ViewingAreaModel) => void;
      beforeEach(() => {
        town.initializeFromMap(testingMaps.twoConvTwoViewing);
        interactableUpdateHandler = getEventListener(playerTestData.socket, 'interactableUpdate');
      });
      it('Should not throw an error for any interactable area that is not a viewing area', () => {
        expect(() =>
          interactableUpdateHandler({
            id: 'Name1',
            topic: nanoid(),
            occupantsByID: [],
          } as unknown as ViewingAreaModel),
        ).not.toThrowError();
      });
      it('Should not throw an error if there is no such viewing area', () => {
        expect(() =>
          interactableUpdateHandler({
            id: 'NotActuallyAnInteractable',
            topic: nanoid(),
            occupantsByID: [],
          } as unknown as ViewingAreaModel),
        ).not.toThrowError();
      });
      describe('When called passing a valid viewing area', () => {
        let newArea: ViewingAreaModel;
        let secondPlayer: MockedPlayer;
        beforeEach(async () => {
          newArea = {
            id: 'Name4',
            elapsedTimeSec: 0,
            isPlaying: true,
            video: nanoid(),
            occupants: [],
            type: 'ViewingArea',
          };
          expect(town.addViewingArea(newArea)).toBe(true);
          secondPlayer = mockPlayer(town.townID);
          mockVideoClient.getTokenForTown.mockClear();
          await town.addPlayer(secondPlayer.userName, secondPlayer.socket);

          newArea.elapsedTimeSec = 100;
          newArea.isPlaying = false;
          mockClear(townEmitter);

          mockClear(secondPlayer.socket);
          mockClear(secondPlayer.socketToRoomMock);
          interactableUpdateHandler(newArea);
        });
        it("Should emit the interactable update to the other players in the town using the player's townEmitter, after the viewing area was successfully created", () => {
          const updatedArea = town.getInteractable(newArea.id);
          expect(updatedArea.toModel()).toEqual(newArea);
        });
        it('Should update the model for the viewing area', () => {
          const lastUpdate = getLastEmittedEvent(
            playerTestData.socketToRoomMock,
            'interactableUpdate',
          );
          expect(lastUpdate).toEqual(newArea);
        });
        it('Should not emit interactableUpdate events to players directly, or to the whole town', () => {
          expect(() =>
            getLastEmittedEvent(playerTestData.socket, 'interactableUpdate'),
          ).toThrowError();
          expect(() => getLastEmittedEvent(townEmitter, 'interactableUpdate')).toThrowError();
          expect(() =>
            getLastEmittedEvent(secondPlayer.socket, 'interactableUpdate'),
          ).toThrowError();
          expect(() =>
            getLastEmittedEvent(secondPlayer.socketToRoomMock, 'interactableUpdate'),
          ).toThrowError();
        });
      });
    });
  });
  describe('Socket event listeners created in addPlayer', () => {
    describe('on socket disconnect', () => {
      function disconnectPlayer(playerToLeave: MockedPlayer) {
        // Call the disconnect event handler
        const disconnectHandler = getEventListener(playerToLeave.socket, 'disconnect');
        disconnectHandler('unknown');
      }
      it("Invalidates the players's session token", async () => {
        const token = player.sessionToken;

        expect(town.getPlayerBySessionToken(token)).toBe(player);
        disconnectPlayer(playerTestData);

        expect(town.getPlayerBySessionToken(token)).toEqual(undefined);
      });
      it('Informs all other players of the disconnection using the broadcast emitter', () => {
        const playerToLeaveID = player.id;

        disconnectPlayer(playerTestData);
        const callToDisconnect = getLastEmittedEvent(townEmitter, 'playerDisconnect');
        expect(callToDisconnect.id).toEqual(playerToLeaveID);
      });
      it('Removes the player from any active conversation area', () => {
        // Load in a map with a conversation area
        town.initializeFromMap(testingMaps.twoConvOneViewing);
        playerTestData.moveTo(45, 122); // Inside of "Name1" area
        expect(
          town.addConversationArea({
            id: 'Name1',
            topic: 'test',
            occupants: [],
            type: 'ConversationArea',
          }),
        ).toBeTruthy();
        const convArea = town.getInteractable('Name1') as ConversationArea;
        expect(convArea.occupantsByID).toEqual([player.id]);
        disconnectPlayer(playerTestData);
        expect(convArea.occupantsByID).toEqual([]);
        expect(town.occupancy).toBe(0);
      });

      it('Removes the player from any active viewing area', () => {
        // Load in a map with a conversation area
        town.initializeFromMap(testingMaps.twoConvOneViewing);
        playerTestData.moveTo(156, 567); // Inside of "Name3" area
        expect(
          town.addViewingArea({
            id: 'Name3',
            isPlaying: true,
            elapsedTimeSec: 0,
            video: nanoid(),
            occupants: [],
            type: 'ViewingArea',
          }),
        ).toBeTruthy();
        const viewingArea = town.getInteractable('Name3');
        expect(viewingArea.occupantsByID).toEqual([player.id]);
        disconnectPlayer(playerTestData);
        expect(viewingArea.occupantsByID).toEqual([]);
      });
    });
    describe('playerMovement', () => {
      const newLocation: PlayerLocation = {
        x: 100,
        y: 100,
        rotation: 'back',
        moving: true,
      };

      beforeEach(() => {
        playerTestData.moveTo(
          newLocation.x,
          newLocation.y,
          newLocation.rotation,
          newLocation.moving,
        );
      });

      it('Emits a playerMoved event', () => {
        const lastEmittedMovement = getLastEmittedEvent(townEmitter, 'playerMoved');
        expect(lastEmittedMovement.id).toEqual(playerTestData.player?.id);
        expect(lastEmittedMovement.location).toEqual(newLocation);
      });
      it("Updates the player's location", () => {
        expect(player.location).toEqual(newLocation);
      });
    });
    describe('interactableUpdate', () => {
      let interactableUpdateCallback: (update: Interactable) => void;
      let update: ViewingAreaModel;
      beforeEach(async () => {
        town.initializeFromMap(testingMaps.twoConvOneViewing);
        playerTestData.moveTo(156, 567); // Inside of "Name3" viewing area
        interactableUpdateCallback = getEventListener(playerTestData.socket, 'interactableUpdate');
        update = {
          id: 'Name3',
          isPlaying: true,
          elapsedTimeSec: 100,
          video: nanoid(),
          occupants: [],
          type: 'ViewingArea',
        };
        interactableUpdateCallback(update);
      });
      it('forwards updates to others in the town', () => {
        const lastEvent = getLastEmittedEvent(
          playerTestData.socketToRoomMock,
          'interactableUpdate',
        );
        expect(lastEvent).toEqual(update);
      });
      it('does not forward updates to the ENTIRE town', () => {
        expect(
          // getLastEmittedEvent will throw an error if no event was emitted, which we expect to be the case here
          () => getLastEmittedEvent(townEmitter, 'interactableUpdate'),
        ).toThrowError();
      });
      it('updates the local model for that interactable', () => {
        const interactable = town.getInteractable(update.id);
        expect(interactable?.toModel()).toEqual(update);
      });
    });
    it('Forwards chat messages to all players in the same town', async () => {
      const chatHandler = getEventListener(playerTestData.socket, 'chatMessage');
      const chatMessage: ChatMessage = {
        author: player.id,
        body: 'Test message',
        dateCreated: new Date(),
        sid: 'test message id',
      };

      chatHandler(chatMessage);

      const emittedMessage = getLastEmittedEvent(townEmitter, 'chatMessage');
      expect(emittedMessage).toEqual(chatMessage);
    });
  });
  describe('getNearbyPlayers', () => {
    const addPlayerAt = async (x: number, y: number) => {
      const data = mockPlayer(town.townID);
      const newPlayer = await town.addPlayer(data.userName, data.socket);
      data.player = newPlayer;
      data.moveTo(x, y);
      return newPlayer;
    };

    beforeEach(() => {
      playerTestData.moveTo(500, 500);
    });

    it('returns an empty list when no one else is in the town', () => {
      expect(town.getNearbyPlayers(player)).toEqual([]);
    });
    it('never includes the player themself', () => {
      expect(town.getNearbyPlayers(player)).not.toContain(player);
    });
    it('includes players within 3 tiles, including exactly 3 tiles away', async () => {
      const near = await addPlayerAt(500 + 32, 500);
      const edge = await addPlayerAt(500, 500 - 96);
      expect(town.getNearbyPlayers(player)).toEqual([near, edge]);
    });
    it('excludes players farther than 3 tiles, including diagonal corners', async () => {
      await addPlayerAt(500 + 97, 500);
      await addPlayerAt(500 + 80, 500 + 80);
      expect(town.getNearbyPlayers(player)).toEqual([]);
    });
    it('orders results nearest first', async () => {
      const far = await addPlayerAt(500 + 90, 500);
      const close = await addPlayerAt(500 + 10, 500);
      expect(town.getNearbyPlayers(player)).toEqual([close, far]);
    });
    it('respects a custom radius', async () => {
      const p = await addPlayerAt(500 + 40, 500);
      expect(town.getNearbyPlayers(player, 1)).toEqual([]);
      expect(town.getNearbyPlayers(player, 2)).toEqual([p]);
    });
    it('measures distance on both axes (vertical and diagonal)', async () => {
      const above = await addPlayerAt(500, 500 + 96);
      const diagonal = await addPlayerAt(500 + 67, 500 + 67); // ~94.8px < 96px
      await addPlayerAt(500 + 68, 500 + 68); // ~96.2px > 96px
      expect(town.getNearbyPlayers(player)).toEqual([diagonal, above]);
    });
    it('is symmetric: if A is near B then B is near A', async () => {
      const other = await addPlayerAt(500 + 50, 500 + 20);
      expect(town.getNearbyPlayers(player)).toEqual([other]);
      expect(town.getNearbyPlayers(other)).toEqual([player]);
    });
    it('follows players as they move in and out of range', async () => {
      const data = mockPlayer(town.townID);
      const other = await town.addPlayer(data.userName, data.socket);
      data.moveTo(500 + 200, 500);
      expect(town.getNearbyPlayers(player)).toEqual([]);
      data.moveTo(500 + 90, 500);
      expect(town.getNearbyPlayers(player)).toEqual([other]);
      data.moveTo(500 + 97, 500);
      expect(town.getNearbyPlayers(player)).toEqual([]);
    });
    it('treats a radius of 0 as only players at exactly the same spot', async () => {
      const same = await addPlayerAt(500, 500);
      await addPlayerAt(501, 500);
      expect(town.getNearbyPlayers(player, 0)).toEqual([same]);
    });
    it('stops including a player once they disconnect', async () => {
      const data = mockPlayer(town.townID);
      await town.addPlayer(data.userName, data.socket);
      data.moveTo(510, 500);
      expect(town.getNearbyPlayers(player)).toHaveLength(1);
      getEventListener(data.socket, 'disconnect')('unknown');
      expect(town.getNearbyPlayers(player)).toEqual([]);
    });
  });
  describe('file offers over sockets', () => {
    let recipientData: MockedPlayer;
    let recipientPlayer: Player;
    let bystanderData: MockedPlayer;
    let sendOffer: (recipientID: string, fileName?: string) => FileOfferAck;

    const emitted = (data: MockedPlayer, event: string) =>
      data.socket.emit.mock.calls.filter(c => c[0] === event);

    beforeEach(async () => {
      playerTestData.moveTo(500, 500);
      recipientData = mockPlayer(town.townID);
      recipientPlayer = await town.addPlayer(recipientData.userName, recipientData.socket);
      recipientData.moveTo(532, 500);
      bystanderData = mockPlayer(town.townID);
      await town.addPlayer(bystanderData.userName, bystanderData.socket);
      bystanderData.moveTo(540, 500);
      sendOffer = (recipientID, fileName = 'a.txt') => {
        const ack = jest.fn();
        getEventListener(playerTestData.socket, 'createFileOffer')({ recipientID, fileName }, ack);
        return ack.mock.calls[0][0];
      };
    });

    async function storedOffer() {
      const storage = mockDeep<IFileStorage>();
      FileStore.initializeFileStore(storage);
      const store = FileStore.getInstance();
      const file = await store.saveFile(
        town.townID,
        player.id,
        'notes.txt',
        'text/plain',
        Buffer.from('notes'),
      );
      const ack = jest.fn();
      getEventListener(playerTestData.socket, 'createFileOffer')(
        { recipientID: recipientPlayer.id, fileName: 'fake.exe', fileID: file.id },
        ack,
      );
      const result = ack.mock.calls[0][0] as FileOfferAck;
      if (!result.isOK) throw new Error(result.error);
      return { storage, store, file, offer: result.offer };
    }

    it('Uses stored metadata and grants access after acceptance', async () => {
      const { file, offer, storage } = await storedOffer();
      expect(offer.fileName).toBe('notes.txt');
      expect(town.canPlayerDownloadFile(recipientPlayer, file)).toBe(false);
      const ack = jest.fn();
      getEventListener(recipientData.socket, 'respondToFileOffer')(
        { offerID: offer.id, response: 'accepted' },
        ack,
      );
      expect(ack.mock.calls[0][0].offer.status).toBe('accepted');
      expect(town.canPlayerDownloadFile(recipientPlayer, file)).toBe(true);
      const bystander = town.players.find(
        p => p.id !== player.id && p.id !== recipientPlayer.id,
      ) as Player;
      expect(town.canPlayerDownloadFile(bystander, file)).toBe(false);
      expect(storage.deleteFile).not.toHaveBeenCalled();
    });

    it.each(['declined', 'canceled', 'expired'] as const)(
      'deletes a file when its only offer is %s',
      async status => {
        if (status === 'expired') jest.useFakeTimers({ doNotFake: ['performance'] });
        const { file, offer, storage, store } = await storedOffer();
        if (status === 'expired') {
          jest.advanceTimersByTime(60000);
        } else if (status === 'declined') {
          getEventListener(recipientData.socket, 'respondToFileOffer')(
            { offerID: offer.id, response: 'declined' },
            jest.fn(),
          );
        } else {
          getEventListener(playerTestData.socket, 'cancelFileOffer')(
            { offerID: offer.id },
            jest.fn(),
          );
        }
        expect(storage.deleteFile).toHaveBeenCalledWith(town.townID, file.id);
        expect(store.getFile(town.townID, file.id)).toBeUndefined();
        expect(town.canPlayerDownloadFile(recipientPlayer, file)).toBe(false);
        if (status === 'expired') jest.useRealTimers();
      },
    );

    it.each(['disconnect', 'out of range'])(
      'deletes a file when a pending offer is canceled by %s',
      async reason => {
        const { file, storage, store } = await storedOffer();
        if (reason === 'disconnect') {
          getEventListener(recipientData.socket, 'disconnect')('unknown');
        } else {
          recipientData.moveTo(900, 900);
        }
        expect(storage.deleteFile).toHaveBeenCalledWith(town.townID, file.id);
        expect(store.getFile(town.townID, file.id)).toBeUndefined();
      },
    );

    // Written with Claude Code (AI-assisted); transcript available on request
    describe('with the unused-upload timer', () => {
      let storage: DeepMockProxy<IFileStorage>;
      let file: SharedFile;
      const offerFile = (recipientID: string) => {
        const ack = jest.fn();
        getEventListener(playerTestData.socket, 'createFileOffer')(
          { recipientID, fileName: 'notes.txt', fileID: file.id },
          ack,
        );
        return ack.mock.calls[0][0] as FileOfferAck;
      };

      beforeEach(async () => {
        jest.useFakeTimers({ doNotFake: ['performance'] });
        storage = mockDeep<IFileStorage>();
        FileStore.initializeFileStore(storage);
        file = await FileStore.getInstance().saveFile(
          town.townID,
          player.id,
          'notes.txt',
          'text/plain',
          Buffer.from('notes'),
        );
        town.trackUpload(file.id);
      });
      afterEach(() => {
        jest.useRealTimers();
      });

      it('keeps a file whose offer was accepted after the time limit', () => {
        const result = offerFile(recipientPlayer.id);
        if (!result.isOK) throw new Error(result.error);
        getEventListener(recipientData.socket, 'respondToFileOffer')(
          { offerID: result.offer.id, response: 'accepted' },
          jest.fn(),
        );
        jest.advanceTimersByTime(UNUSED_UPLOAD_TTL_MS);
        expect(storage.deleteFile).not.toHaveBeenCalled();
        expect(town.canPlayerDownloadFile(recipientPlayer, file)).toBe(true);
      });
      it('deletes a file whose offer was refused once the time limit passes', () => {
        expect(offerFile('not-a-player').isOK).toBe(false);
        jest.advanceTimersByTime(UNUSED_UPLOAD_TTL_MS);
        expect(storage.deleteFile).toHaveBeenCalledWith(town.townID, file.id);
      });
    });

    // Written with Claude Code (AI-assisted); transcript available on request
    describe('with the handed-off file timer', () => {
      const respond = (data: MockedPlayer, offerID: string, response: 'accepted' | 'declined') =>
        getEventListener(data.socket, 'respondToFileOffer')({ offerID, response }, jest.fn());

      beforeEach(() => {
        jest.useFakeTimers({ doNotFake: ['performance'] });
      });
      afterEach(() => {
        jest.useRealTimers();
      });

      it('deletes an accepted file once the time limit passes, freeing its storage', async () => {
        const { file, offer, storage, store } = await storedOffer();
        respond(recipientData, offer.id, 'accepted');
        jest.advanceTimersByTime(HANDED_OFF_FILE_TTL_MS - 1);
        expect(storage.deleteFile).not.toHaveBeenCalled();
        expect(town.canPlayerDownloadFile(recipientPlayer, file)).toBe(true);
        jest.advanceTimersByTime(1);
        expect(storage.deleteFile).toHaveBeenCalledWith(town.townID, file.id);
        expect(store.getFile(town.townID, file.id)).toBeUndefined();
        expect(store.getTownStorageUsed(town.townID)).toBe(0);
      });
      it('keeps a file another offer is still waiting on, then deletes it', async () => {
        const { file, offer, storage } = await storedOffer();
        respond(recipientData, offer.id, 'accepted');
        // Pending offers expire after a minute, so make the second one just before the deadline
        jest.advanceTimersByTime(HANDED_OFF_FILE_TTL_MS - 30 * 1000);
        const bystander = town.players.find(
          p => p.id !== player.id && p.id !== recipientPlayer.id,
        ) as Player;
        const ack = jest.fn();
        getEventListener(playerTestData.socket, 'createFileOffer')(
          { recipientID: bystander.id, fileName: file.fileName, fileID: file.id },
          ack,
        );
        const second = ack.mock.calls[0][0] as FileOfferAck;
        if (!second.isOK) throw new Error(second.error);
        jest.advanceTimersByTime(30 * 1000);
        expect(storage.deleteFile).not.toHaveBeenCalled();
        respond(bystanderData, second.offer.id, 'declined');
        jest.advanceTimersByTime(HANDED_OFF_FILE_TTL_MS);
        expect(storage.deleteFile).toHaveBeenCalledWith(town.townID, file.id);
      });
      it('does nothing if the file was already deleted with the town', async () => {
        const { offer, storage, store } = await storedOffer();
        respond(recipientData, offer.id, 'accepted');
        await store.deleteTownFiles(town.townID);
        storage.deleteFile.mockClear();
        expect(() => jest.advanceTimersByTime(HANDED_OFF_FILE_TTL_MS)).not.toThrow();
        expect(storage.deleteFile).not.toHaveBeenCalled();
      });
    });

    it('keeps a file needed by another pending or accepted offer', async () => {
      const { file, offer, storage } = await storedOffer();
      const third = town.players.find(
        p => p.id !== player.id && p.id !== recipientPlayer.id,
      ) as Player;
      const ack = jest.fn();
      getEventListener(playerTestData.socket, 'createFileOffer')(
        { recipientID: third.id, fileName: file.fileName, fileID: file.id },
        ack,
      );
      expect(ack.mock.calls[0][0].offer.status).toBe('pending');
      getEventListener(recipientData.socket, 'respondToFileOffer')(
        { offerID: offer.id, response: 'declined' },
        jest.fn(),
      );
      expect(storage.deleteFile).not.toHaveBeenCalled();
      const thirdAck = jest.fn();
      getEventListener(bystanderData.socket, 'respondToFileOffer')(
        { offerID: ack.mock.calls[0][0].offer.id, response: 'accepted' },
        thirdAck,
      );
      expect(thirdAck.mock.calls[0][0].offer.status).toBe('accepted');
      const nextAck = jest.fn();
      getEventListener(playerTestData.socket, 'createFileOffer')(
        { recipientID: recipientPlayer.id, fileName: file.fileName, fileID: file.id },
        nextAck,
      );
      getEventListener(playerTestData.socket, 'cancelFileOffer')(
        { offerID: nextAck.mock.calls[0][0].offer.id },
        jest.fn(),
      );
      expect(storage.deleteFile).not.toHaveBeenCalled();
      expect(town.canPlayerDownloadFile(third, file)).toBe(true);
    });

    it('registers the file offer listeners', () => {
      ['createFileOffer', 'respondToFileOffer', 'cancelFileOffer'].forEach(ev =>
        expect(getEventListener(playerTestData.socket, ev as ClientEventTypes)).toBeDefined(),
      );
    });
    it('ignores file offer requests that come without an ack callback', () => {
      const request = { recipientID: recipientPlayer.id, fileName: 'a.txt', offerID: 'x' };
      ['createFileOffer', 'respondToFileOffer', 'cancelFileOffer'].forEach(ev =>
        expect(() =>
          (
            getEventListener(playerTestData.socket, ev as ClientEventTypes) as (
              ...a: unknown[]
            ) => void
          )(request),
        ).not.toThrow(),
      );
      expect(emitted(recipientData, 'fileOfferReceived')).toHaveLength(0);
    });
    it('sends fileOfferReceived only to the recipient, and acks the sender', () => {
      const ack = sendOffer(recipientPlayer.id);
      expect(ack.isOK).toBe(true);
      const received = emitted(recipientData, 'fileOfferReceived');
      expect(received).toHaveLength(1);
      expect(received[0][1]).toMatchObject({ senderID: player.id, status: 'pending' });
      expect(emitted(bystanderData, 'fileOfferReceived')).toHaveLength(0);
      expect(emitted(playerTestData, 'fileOfferReceived')).toHaveLength(0);
      expect(townEmitter.emit).not.toHaveBeenCalledWith('fileOfferReceived', expect.anything());
    });
    it('acks an error and notifies no one when the recipient is out of range', () => {
      recipientData.moveTo(5000, 500);
      const ack = sendOffer(recipientPlayer.id);
      expect(ack).toEqual({ isOK: false, error: expect.any(String) });
      expect(emitted(recipientData, 'fileOfferReceived')).toHaveLength(0);
    });
    it('Allows only the recipient to respond and only the pair to see cancellation', () => {
      const ack = sendOffer(recipientPlayer.id);
      const offerID = ack.isOK ? ack.offer.id : '';

      const bystanderAck = jest.fn();
      getEventListener(bystanderData.socket, 'respondToFileOffer')(
        { offerID, response: 'accepted' },
        bystanderAck,
      );
      expect(bystanderAck.mock.calls[0][0].isOK).toBe(false);

      const cancelAck = jest.fn();
      getEventListener(playerTestData.socket, 'cancelFileOffer')({ offerID }, cancelAck);
      expect(cancelAck.mock.calls[0][0]).toMatchObject({
        isOK: true,
        offer: { status: 'canceled' },
      });
      const updates = emitted(recipientData, 'fileOfferUpdated');
      expect(updates).toHaveLength(1);
      expect(updates[0][1]).toMatchObject({ id: offerID, status: 'canceled' });
      const senderUpdates = emitted(playerTestData, 'fileOfferUpdated');
      expect(senderUpdates).toHaveLength(1);
      expect(senderUpdates[0][1]).toMatchObject({ id: offerID, status: 'canceled' });
      expect(emitted(bystanderData, 'fileOfferUpdated')).toHaveLength(0);

      const respondAck = jest.fn();
      getEventListener(recipientData.socket, 'respondToFileOffer')(
        { offerID, response: 'accepted' },
        respondAck,
      );
      expect(respondAck.mock.calls[0][0].isOK).toBe(false);
    });
    it('tells both players when the recipient declines, and not a bystander', () => {
      const ack = sendOffer(recipientPlayer.id);
      const offerID = ack.isOK ? ack.offer.id : '';
      getEventListener(recipientData.socket, 'respondToFileOffer')(
        { offerID, response: 'declined' },
        jest.fn(),
      );
      [playerTestData, recipientData].forEach(data => {
        const updates = emitted(data, 'fileOfferUpdated');
        expect(updates).toHaveLength(1);
        expect(updates[0][1]).toMatchObject({ id: offerID, status: 'declined' });
      });
      expect(emitted(bystanderData, 'fileOfferUpdated')).toHaveLength(0);
    });
    it('tells both players when an offer expires', () => {
      jest.useFakeTimers({ doNotFake: ['performance'] });
      try {
        const ack = sendOffer(recipientPlayer.id);
        const offerID = ack.isOK ? ack.offer.id : '';
        jest.advanceTimersByTime(60 * 1000);
        [playerTestData, recipientData].forEach(data => {
          const updates = emitted(data, 'fileOfferUpdated');
          expect(updates).toHaveLength(1);
          expect(updates[0][1]).toMatchObject({ id: offerID, status: 'expired' });
        });
        expect(emitted(bystanderData, 'fileOfferUpdated')).toHaveLength(0);
      } finally {
        jest.useRealTimers();
      }
    });
    it('rejects a second pending offer to the same recipient', () => {
      expect(sendOffer(recipientPlayer.id).isOK).toBe(true);
      expect(sendOffer(recipientPlayer.id)).toEqual({ isOK: false, error: expect.any(String) });
      expect(emitted(recipientData, 'fileOfferReceived')).toHaveLength(1);
    });
    it('rejects an offer in the reverse direction while one is pending', () => {
      expect(sendOffer(recipientPlayer.id).isOK).toBe(true);
      const ack = jest.fn();
      getEventListener(recipientData.socket, 'createFileOffer')(
        { recipientID: player.id, fileName: 'b.txt' },
        ack,
      );
      expect(ack.mock.calls[0][0]).toEqual({ isOK: false, error: expect.any(String) });
      expect(emitted(playerTestData, 'fileOfferReceived')).toHaveLength(0);
    });
    it('cancels the offer for both players when the recipient walks out of range', () => {
      const ack = sendOffer(recipientPlayer.id);
      const offerID = ack.isOK ? ack.offer.id : '';
      recipientData.moveTo(532 + 100, 500);
      [playerTestData, recipientData].forEach(data => {
        const updates = emitted(data, 'fileOfferUpdated');
        expect(updates).toHaveLength(1);
        expect(updates[0][1]).toMatchObject({ id: offerID, status: 'canceled' });
      });
      expect(emitted(bystanderData, 'fileOfferUpdated')).toHaveLength(0);
    });
    it('cancels the offer for both players when the sender walks out of range', () => {
      sendOffer(recipientPlayer.id);
      playerTestData.moveTo(500 - 200, 500);
      expect(emitted(playerTestData, 'fileOfferUpdated')).toHaveLength(1);
      expect(emitted(recipientData, 'fileOfferUpdated')).toHaveLength(1);
    });
    it('keeps the offer when players move but stay within 3 tiles', () => {
      sendOffer(recipientPlayer.id);
      recipientData.moveTo(532 + 20, 500 + 20);
      playerTestData.moveTo(500 + 10, 500);
      expect(emitted(recipientData, 'fileOfferUpdated')).toHaveLength(0);
    });
    it('lets a new offer be sent after a range cancellation', () => {
      sendOffer(recipientPlayer.id);
      recipientData.moveTo(900, 500);
      recipientData.moveTo(532, 500);
      expect(sendOffer(recipientPlayer.id).isOK).toBe(true);
    });
    it('lets the recipient accept', () => {
      const ack = sendOffer(recipientPlayer.id);
      const respondAck = jest.fn();
      getEventListener(recipientData.socket, 'respondToFileOffer')(
        { offerID: ack.isOK ? ack.offer.id : '', response: 'accepted' },
        respondAck,
      );
      expect(respondAck.mock.calls[0][0]).toMatchObject({
        isOK: true,
        offer: { status: 'accepted' },
      });
    });
    it('cancels the offer and tells the recipient when the sender disconnects', () => {
      sendOffer(recipientPlayer.id);
      getEventListener(playerTestData.socket, 'disconnect')('unknown');
      const updates = emitted(recipientData, 'fileOfferUpdated');
      expect(updates).toHaveLength(1);
      expect(updates[0][1]).toMatchObject({ status: 'canceled' });
    });
  });
  describe('dropped files over sockets', () => {
    let finderData: MockedPlayer;
    let finder: Player;
    let storage: DeepMockProxy<IFileStorage>;
    let file: SharedFile;

    const call = (data: MockedPlayer, event: 'dropFile' | 'pickUpFile', request: unknown) => {
      const ack = jest.fn();
      (getEventListener(data.socket, event) as (...a: unknown[]) => void)(request, ack);
      return ack.mock.calls[0][0];
    };

    beforeEach(async () => {
      storage = mockDeep<IFileStorage>();
      FileStore.initializeFileStore(storage);
      file = await FileStore.getInstance().saveFile(
        town.townID,
        player.id,
        'notes.txt',
        'text/plain',
        Buffer.from('notes'),
      );
      playerTestData.moveTo(500, 500);
      finderData = mockPlayer(town.townID);
      finder = await town.addPlayer(finderData.userName, finderData.socket);
      finderData.moveTo(530, 500);
      mockReset(townEmitter);
    });

    it('registers the listeners', () => {
      ['dropFile', 'pickUpFile'].forEach(ev =>
        expect(getEventListener(playerTestData.socket, ev as ClientEventTypes)).toBeDefined(),
      );
    });
    it('drops a file where the player stands and tells the whole town', () => {
      const result = call(playerTestData, 'dropFile', { fileID: file.id });
      expect(result).toMatchObject({
        isOK: true,
        drop: { fileID: file.id, fileName: 'notes.txt', ownerID: player.id, x: 500, y: 500 },
      });
      expect(townEmitter.emit).toHaveBeenCalledWith('fileDropped', result.drop);
      expect(town.droppedFiles).toEqual([result.drop]);
    });
    it('Rejects blocked locations and allows retry on open floor', async () => {
      const mapPath = path.join(__dirname, '../../../frontend/public/assets/tilemaps/indoors.json');
      town.initializeFromMap(ITiledMap.parse(JSON.parse(await fs.readFile(mapPath, 'utf-8'))));
      town.trackUpload(file.id);
      const claimUpload = jest.spyOn(town, 'claimUpload');

      const blockedLocations = [
        { x: 272, y: 112, error: 'You can only drop files on walkable tiles' }, // Wall
        { x: 368, y: 112, error: 'You can only drop files on walkable tiles' }, // World obstacle
        { x: 1360, y: 1136, error: 'Move outside the area before dropping a file' },
        { x: 3840, y: 112, error: 'You can only drop files on walkable tiles' }, // Outside the map
      ];
      for (const { x, y, error } of blockedLocations) {
        playerTestData.moveTo(x, y);
        expect(call(playerTestData, 'dropFile', { fileID: file.id })).toEqual({
          isOK: false,
          error,
        });
      }
      expect(town.droppedFiles).toEqual([]);
      expect(townEmitter.emit).not.toHaveBeenCalledWith('fileDropped', expect.anything());
      expect(claimUpload).not.toHaveBeenCalled();

      playerTestData.moveTo(304, 112);
      const result = call(playerTestData, 'dropFile', { fileID: file.id });
      expect(result).toMatchObject({ isOK: true, drop: { x: 304, y: 112 } });
      expect(townEmitter.emit).toHaveBeenCalledWith('fileDropped', result.drop);
      expect(claimUpload).toHaveBeenCalledWith(file.id);
    });
    it('rejects bad requests with an error ack instead of throwing', () => {
      expect(call(playerTestData, 'dropFile', { fileID: 'nope' })).toEqual({
        isOK: false,
        error: 'No such file',
      });
      expect(call(playerTestData, 'dropFile', undefined).isOK).toBe(false);
      expect(call(finderData, 'dropFile', { fileID: file.id }).isOK).toBe(false);
      expect(call(finderData, 'pickUpFile', { dropID: 'nope' }).isOK).toBe(false);
    });
    it('ignores requests that come without an ack callback', () => {
      expect(() =>
        (getEventListener(playerTestData.socket, 'dropFile') as (...a: unknown[]) => void)({
          fileID: file.id,
        }),
      ).not.toThrow();
      expect(town.droppedFiles).toHaveLength(0);
    });
    it('lets a nearby player pick the file up and download it afterwards', () => {
      const { drop } = call(playerTestData, 'dropFile', { fileID: file.id });
      expect(town.canPlayerDownloadFile(finder, file)).toBe(false);
      const picked = call(finderData, 'pickUpFile', { dropID: drop.id });
      expect(picked).toMatchObject({ isOK: true, file: { id: file.id, fileName: 'notes.txt' } });
      expect(town.droppedFiles).toEqual([]);
      expect(town.canPlayerDownloadFile(finder, file)).toBe(true);
      expect(townEmitter.emit).toHaveBeenCalledWith(
        'fileDropRemoved',
        expect.objectContaining({ dropID: drop.id, reason: 'picked_up', pickedUpByID: finder.id }),
      );
      expect(storage.deleteFile).not.toHaveBeenCalled();
    });
    it('refuses a pick-up from a player who is too far away', () => {
      const { drop } = call(playerTestData, 'dropFile', { fileID: file.id });
      finderData.moveTo(800, 800);
      expect(call(finderData, 'pickUpFile', { dropID: drop.id })).toEqual({
        isOK: false,
        error: 'You are too far away to pick that up',
      });
      expect(town.droppedFiles).toHaveLength(1);
    });
    it('lets the owner pick their own file back up', () => {
      const { drop } = call(playerTestData, 'dropFile', { fileID: file.id });
      expect(call(playerTestData, 'pickUpFile', { dropID: drop.id }).isOK).toBe(true);
      expect(town.droppedFiles).toEqual([]);
      expect(town.canPlayerDownloadFile(player, file)).toBe(true);
    });
    it('keeps a drop on the ground with no time limit, even after the owner leaves', () => {
      jest.useFakeTimers({ doNotFake: ['performance'] });
      try {
        const { drop } = call(playerTestData, 'dropFile', { fileID: file.id });
        jest.advanceTimersByTime(24 * 60 * 60 * 1000);
        getEventListener(playerTestData.socket, 'disconnect')('client namespace disconnect');
        expect(town.droppedFiles).toEqual([drop]);
        expect(storage.deleteFile).not.toHaveBeenCalled();
        expect(townEmitter.emit).not.toHaveBeenCalledWith('fileDropRemoved', expect.anything());
        expect(call(finderData, 'pickUpFile', { dropID: drop.id }).isOK).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });
    // Written with Claude Code (AI-assisted); transcript available on request
    it('keeps a dropped file, and the copy someone picked up, past the unused-upload limit', () => {
      jest.useFakeTimers({ doNotFake: ['performance'] });
      try {
        town.trackUpload(file.id);
        const { drop } = call(playerTestData, 'dropFile', { fileID: file.id });
        jest.advanceTimersByTime(UNUSED_UPLOAD_TTL_MS);
        expect(storage.deleteFile).not.toHaveBeenCalled();
        expect(call(finderData, 'pickUpFile', { dropID: drop.id }).isOK).toBe(true);
        jest.advanceTimersByTime(UNUSED_UPLOAD_TTL_MS);
        expect(storage.deleteFile).not.toHaveBeenCalled();
        expect(town.canPlayerDownloadFile(finder, file)).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });
    // Written with Claude Code (AI-assisted); transcript available on request
    it('deletes a picked-up file once the handed-off time limit passes', () => {
      jest.useFakeTimers({ doNotFake: ['performance'] });
      try {
        const { drop } = call(playerTestData, 'dropFile', { fileID: file.id });
        expect(call(finderData, 'pickUpFile', { dropID: drop.id }).isOK).toBe(true);
        jest.advanceTimersByTime(HANDED_OFF_FILE_TTL_MS - 1);
        expect(storage.deleteFile).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1);
        expect(storage.deleteFile).toHaveBeenCalledWith(town.townID, file.id);
        expect(FileStore.getInstance().getTownStorageUsed(town.townID)).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });
    it('still deletes an upload whose drop was refused', () => {
      jest.useFakeTimers({ doNotFake: ['performance'] });
      try {
        town.trackUpload(file.id);
        expect(call(finderData, 'dropFile', { fileID: file.id }).isOK).toBe(false);
        jest.advanceTimersByTime(UNUSED_UPLOAD_TTL_MS);
        expect(storage.deleteFile).toHaveBeenCalledWith(town.townID, file.id);
      } finally {
        jest.useRealTimers();
      }
    });
    it('does not let a dropped file be offered, and keeps it if an offer is declined', () => {
      call(playerTestData, 'dropFile', { fileID: file.id });
      const ack = jest.fn();
      getEventListener(playerTestData.socket, 'createFileOffer')(
        { recipientID: finder.id, fileName: 'x', fileID: file.id },
        ack,
      );
      expect(ack.mock.calls[0][0]).toEqual({
        isOK: false,
        error: 'That file is on the ground, so it cannot be offered',
      });
      expect(storage.deleteFile).not.toHaveBeenCalled();
    });
  });

  describe('addConversationArea', () => {
    beforeEach(async () => {
      town.initializeFromMap(testingMaps.twoConvOneViewing);
    });
    it('Should return false if no area exists with that ID', () => {
      expect(
        town.addConversationArea({
          id: nanoid(),
          topic: nanoid(),
          occupants: [],
          type: 'ConversationArea',
        }),
      ).toEqual(false);
    });
    it('Should return false if the requested topic is empty', () => {
      expect(
        town.addConversationArea({
          id: 'Name1',
          topic: '',
          occupants: [],
          type: 'ConversationArea',
        }),
      ).toEqual(false);
      expect(
        town.addConversationArea({
          id: 'Name1',
          topic: undefined,
          occupants: [],
          type: 'ConversationArea',
        }),
      ).toEqual(false);
    });
    it('Should return false if the area already has a topic', () => {
      expect(
        town.addConversationArea({
          id: 'Name1',
          topic: 'new topic',
          occupants: [],
          type: 'ConversationArea',
        }),
      ).toEqual(true);
      expect(
        town.addConversationArea({
          id: 'Name1',
          topic: 'new new topic',
          occupants: [],
          type: 'ConversationArea',
        }),
      ).toEqual(false);
    });
    describe('When successful', () => {
      const newTopic = 'new topic';
      beforeEach(() => {
        playerTestData.moveTo(45, 122); // Inside of "Name1" area
        expect(
          town.addConversationArea({
            id: 'Name1',
            topic: newTopic,
            occupants: [],
            type: 'ConversationArea',
          }),
        ).toEqual(true);
      });
      it('Should update the local model for that area', () => {
        const convArea = town.getInteractable('Name1') as ConversationArea;
        expect(convArea.topic).toEqual(newTopic);
      });
      it('Should include any players in that area as occupants', () => {
        const convArea = town.getInteractable('Name1') as ConversationArea;
        expect(convArea.occupantsByID).toEqual([player.id]);
      });
      it('Should emit an interactableUpdate message', () => {
        const lastEmittedUpdate = getLastEmittedEvent(townEmitter, 'interactableUpdate');
        expect(lastEmittedUpdate).toEqual({
          id: 'Name1',
          topic: newTopic,
          occupants: [player.id],
          type: 'ConversationArea',
        });
      });
    });
  });
  describe('[T1] addViewingArea', () => {
    beforeEach(async () => {
      town.initializeFromMap(testingMaps.twoConvOneViewing);
    });
    it('Should return false if no area exists with that ID', () => {
      expect(
        town.addViewingArea({
          id: nanoid(),
          isPlaying: false,
          elapsedTimeSec: 0,
          video: nanoid(),
          occupants: [],
          type: 'ViewingArea',
        }),
      ).toBe(false);
    });
    it('Should return false if the requested video is empty', () => {
      expect(
        town.addViewingArea({
          id: 'Name3',
          isPlaying: false,
          elapsedTimeSec: 0,
          video: '',
          occupants: [],
          type: 'ViewingArea',
        }),
      ).toBe(false);
      expect(
        town.addViewingArea({
          id: 'Name3',
          isPlaying: false,
          elapsedTimeSec: 0,
          video: undefined,
          occupants: [],
          type: 'ViewingArea',
        }),
      ).toBe(false);
    });
    it('Should return false if the area is already active', () => {
      expect(
        town.addViewingArea({
          id: 'Name3',
          isPlaying: false,
          elapsedTimeSec: 0,
          video: 'test',
          occupants: [],
          type: 'ViewingArea',
        }),
      ).toBe(true);
      expect(
        town.addViewingArea({
          id: 'Name3',
          isPlaying: false,
          elapsedTimeSec: 0,
          video: 'test2',
          occupants: [],
          type: 'ViewingArea',
        }),
      ).toBe(false);
    });
    describe('When successful', () => {
      const newModel: ViewingAreaModel = {
        id: 'Name3',
        isPlaying: true,
        elapsedTimeSec: 100,
        video: nanoid(),
        occupants: [playerID],
        type: 'ViewingArea',
      };
      beforeEach(() => {
        playerTestData.moveTo(160, 570); // Inside of "Name3" area
        expect(town.addViewingArea(newModel)).toBe(true);
        newModel.occupants = [playerID];
      });

      it('Should update the local model for that area', () => {
        const viewingArea = town.getInteractable('Name3');
        expect(viewingArea.toModel()).toEqual(newModel);
      });

      it('Should emit an interactableUpdate message', () => {
        const lastEmittedUpdate = getLastEmittedEvent(townEmitter, 'interactableUpdate');
        expect(lastEmittedUpdate).toEqual(newModel);
      });
      it('Should include any players in that area as occupants', () => {
        const viewingArea = town.getInteractable('Name3');
        expect(viewingArea.occupantsByID).toEqual([player.id]);
      });
    });
  });

  // Written with Claude Code (AI-assisted); transcript available on request
  describe('canPlayerDownloadFile', () => {
    const sharedFile = (uploaderID: PlayerID): SharedFile => ({
      id: nanoid(),
      fileName: 'notes.txt',
      mimeType: 'text/plain',
      size: 5,
      uploaderID,
      createdAt: Date.now(),
    });
    it('allows the player who uploaded the file', () => {
      expect(town.canPlayerDownloadFile(player, sharedFile(player.id))).toBe(true);
    });
    it('does not allow other players', async () => {
      const otherPlayer = mockPlayer(town.townID);
      const other = await town.addPlayer(otherPlayer.userName, otherPlayer.socket);
      expect(town.canPlayerDownloadFile(other, sharedFile(player.id))).toBe(false);
    });
  });

  // Written with Claude Code (AI-assisted); transcript available on request
  describe('unused uploads', () => {
    let storage: DeepMockProxy<IFileStorage>;
    let file: SharedFile;

    beforeEach(async () => {
      jest.useFakeTimers({ doNotFake: ['performance'] });
      storage = mockDeep<IFileStorage>();
      FileStore.initializeFileStore(storage);
      file = await FileStore.getInstance().saveFile(
        town.townID,
        player.id,
        'notes.txt',
        'text/plain',
        Buffer.from('notes'),
      );
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it('deletes an upload that nothing uses within the time limit', () => {
      town.trackUpload(file.id);
      jest.advanceTimersByTime(UNUSED_UPLOAD_TTL_MS - 1);
      expect(storage.deleteFile).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
      expect(storage.deleteFile).toHaveBeenCalledWith(town.townID, file.id);
      expect(FileStore.getInstance().getFile(town.townID, file.id)).toBeUndefined();
    });
    it('keeps an upload that was claimed', () => {
      town.trackUpload(file.id);
      town.claimUpload(file.id);
      jest.advanceTimersByTime(UNUSED_UPLOAD_TTL_MS * 2);
      expect(storage.deleteFile).not.toHaveBeenCalled();
      expect(FileStore.getInstance().getFile(town.townID, file.id)).toBeDefined();
    });
    it('does nothing if the file was already deleted', async () => {
      town.trackUpload(file.id);
      await FileStore.getInstance().deleteTownFiles(town.townID);
      storage.deleteFile.mockClear();
      jest.advanceTimersByTime(UNUSED_UPLOAD_TTL_MS);
      expect(storage.deleteFile).not.toHaveBeenCalled();
    });
    it('ignores claims for files that are not being tracked', () => {
      expect(() => town.claimUpload('not-tracked')).not.toThrow();
    });
  });

  describe('bulletin-board integration', () => {
    let file: SharedFile;
    let storage: DeepMockProxy<IFileStorage>;
    const command = (title: string) => ({
      type: 'CreateBulletinPost' as const,
      title,
      content: { type: 'file' as const, fileID: file.id },
    });
    beforeEach(async () => {
      jest.useFakeTimers({ doNotFake: ['performance'] });
      storage = mockDeep<IFileStorage>();
      FileStore.initializeFileStore(storage);
      const map = JSON.parse(JSON.stringify(testingMaps.twoConv)) as ITiledMap;
      const layer = map.layers[0];
      if (layer.type !== 'objectgroup') throw new Error('Expected objects');
      layer.objects[0].type = 'BulletinBoardArea';
      layer.objects[1].type = 'BulletinBoardArea';
      town.initializeFromMap(map);
      playerTestData.moveTo(50, 130);
      file = await FileStore.getInstance().saveFile(
        town.townID,
        player.id,
        'notes.txt',
        'text/plain',
        Buffer.from('notes'),
      );
      town.trackUpload(file.id);
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it('Broadcasts socket posts and retains their attachments', () => {
      getEventListener(
        playerTestData.socket,
        'interactableCommand',
      )({ ...command('Notes'), commandID: 'create', interactableID: 'Name1' });
      expect(playerTestData.socket.emit).toHaveBeenCalledWith(
        'commandResponse',
        expect.objectContaining({ commandID: 'create', isOK: true }),
      );
      const model = town.getInteractable('Name1').toModel();
      expect(model).toMatchObject({
        type: 'BulletinBoardArea',
        posts: [{ title: 'Notes', authorID: player.id }],
      });
      expect(getLastEmittedEvent(townEmitter, 'interactableUpdate')).toEqual(model);
      jest.advanceTimersByTime(UNUSED_UPLOAD_TTL_MS * 2);
      expect(FileStore.getInstance().getFile(town.townID, file.id)).toBeDefined();
    });

    it('Authorizes downloads until the post and attachment are deleted', async () => {
      const board = town.getInteractable('Name1');
      board.handleCommand(command('Notes'), player);
      const data = mockPlayer(town.townID);
      const other = await town.addPlayer(data.userName, data.socket);
      expect(town.canPlayerDownloadFile(other, file)).toBe(true);
      const model = board.toModel();
      if (model.type !== 'BulletinBoardArea') throw new Error('Expected board');
      // The base class exposes Interactable, so narrow the snapshot for this test.
      const snapshot = model as import('../types/CoveyTownSocket').BulletinBoardArea;
      board.handleCommand({ type: 'DeleteBulletinPost', postID: snapshot.posts[0].id }, player);
      expect(town.canPlayerDownloadFile(other, file)).toBe(false);
      expect(FileStore.getInstance().getFile(town.townID, file.id)).toBeUndefined();
      expect(storage.deleteFile).toHaveBeenCalledWith(town.townID, file.id);
    });

    it('rejects attaching the same upload to a second board', () => {
      town.getInteractable('Name1').handleCommand(command('First'), player);
      playerTestData.moveTo(50, 500);
      expect(() =>
        town.getInteractable('Name2').handleCommand(command('Second'), player),
      ).toThrow();
    });

    it('keeps each board’s posts separate so several boards can share a town', () => {
      town.getInteractable('Name1').handleCommand(command('Lecture notes'), player);
      const first = town.getInteractable('Name1').toModel() as BulletinBoardModel;
      const second = town.getInteractable('Name2').toModel() as BulletinBoardModel;
      expect(first.posts.map(post => post.title)).toEqual(['Lecture notes']);
      expect(second.posts).toEqual([]);
      expect(() =>
        town
          .getInteractable('Name2')
          .handleCommand({ type: 'DeleteBulletinPost', postID: first.posts[0].id }, player),
      ).toThrow();
    });

    it('loads every bulletin board placed on the real town map', async () => {
      const mapTown = new Town(nanoid(), false, nanoid(), townEmitter);
      const mapFile = path.join(__dirname, '../../../frontend/public/assets/tilemaps/indoors.json');
      const map = ITiledMap.parse(JSON.parse(await fs.readFile(mapFile, 'utf-8')));
      mapTown.initializeFromMap(map);
      const boards = ['Community Board', 'Lecture Hall Board', 'Foyer Board'];
      boards.forEach(id =>
        expect(mapTown.getInteractable(id).toModel()).toMatchObject({
          type: 'BulletinBoardArea',
          posts: [],
        }),
      );
    });

    it('prevents posted attachments from being dropped or offered', async () => {
      town.getInteractable('Name1').handleCommand(command('Notes'), player);
      const ack = jest.fn();
      getEventListener(playerTestData.socket, 'dropFile')({ fileID: file.id }, ack);
      expect(ack).toHaveBeenCalledWith({
        isOK: false,
        error: expect.stringContaining('bulletin-board'),
      });
      const data = mockPlayer(town.townID);
      const recipient = await town.addPlayer(data.userName, data.socket);
      data.player = recipient;
      data.moveTo(50, 130);
      getEventListener(playerTestData.socket, 'createFileOffer')(
        { recipientID: recipient.id, fileName: file.fileName, fileID: file.id },
        ack,
      );
      expect(ack).toHaveBeenLastCalledWith({
        isOK: false,
        error: expect.stringContaining('bulletin-board'),
      });
    });
  });

  describe('disconnectAllPlayers', () => {
    beforeEach(() => {
      town.disconnectAllPlayers();
    });
    it('Should emit the townClosing event', () => {
      getLastEmittedEvent(townEmitter, 'townClosing'); // Throws an error if no event existed
    });
    it("Should disconnect each players's socket", () => {
      expect(playerTestData.socket.disconnect).toBeCalledWith(true);
    });
  });
  describe('initializeFromMap', () => {
    const expectInitializingFromMapToThrowError = (map: ITiledMap) => {
      expect(() => town.initializeFromMap(map)).toThrowError();
    };
    it('Throws an error if there is no layer called "objects"', async () => {
      expectInitializingFromMapToThrowError(testingMaps.noObjects);
    });
    it('Throws an error if there are duplicate interactable object IDs', async () => {
      expectInitializingFromMapToThrowError(testingMaps.duplicateNames);
    });
    it('Throws an error if there are overlapping objects', async () => {
      expectInitializingFromMapToThrowError(testingMaps.overlapping);
    });
    it('Creates a ConversationArea instance for each region on the map', async () => {
      town.initializeFromMap(testingMaps.twoConv);
      const conv1 = town.getInteractable('Name1');
      const conv2 = town.getInteractable('Name2');
      expect(conv1.id).toEqual('Name1');
      expect(conv1.boundingBox).toEqual({ x: 40, y: 120, height: 237, width: 326 });
      expect(conv2.id).toEqual('Name2');
      expect(conv2.boundingBox).toEqual({ x: 612, y: 120, height: 266, width: 467 });
      expect(town.interactables.length).toBe(2);
    });
    it('Creates a ViewingArea instance for each region on the map', async () => {
      town.initializeFromMap(testingMaps.twoViewing);
      const viewingArea1 = town.getInteractable('Name1');
      const viewingArea2 = town.getInteractable('Name2');
      expect(viewingArea1.id).toEqual('Name1');
      expect(viewingArea1.boundingBox).toEqual({ x: 40, y: 120, height: 237, width: 326 });
      expect(viewingArea2.id).toEqual('Name2');
      expect(viewingArea2.boundingBox).toEqual({ x: 612, y: 120, height: 266, width: 467 });
      expect(town.interactables.length).toBe(2);
    });
    describe('Updating interactable state in playerMovements', () => {
      beforeEach(async () => {
        town.initializeFromMap(testingMaps.twoConvOneViewing);
        playerTestData.moveTo(51, 121);
        expect(
          town.addConversationArea({
            id: 'Name1',
            topic: 'test',
            occupants: [],
            type: 'ViewingArea',
          }),
        ).toBe(true);
      });
      it('Adds a player to a new interactable and sets their conversation label, if they move into it', async () => {
        const newPlayer = mockPlayer(town.townID);
        const newPlayerObj = await town.addPlayer(newPlayer.userName, newPlayer.socket);
        newPlayer.moveTo(51, 121);

        // Check that the player's location was updated
        expect(newPlayerObj.location.interactableID).toEqual('Name1');

        // Check that a movement event was emitted with the correct label
        const lastEmittedMovement = getLastEmittedEvent(townEmitter, 'playerMoved');
        expect(lastEmittedMovement.location.interactableID).toEqual('Name1');

        // Check that the conversation area occupants was updated
        const occupants = town.getInteractable('Name1').occupantsByID;
        expectArraysToContainSameMembers(occupants, [newPlayerObj.id, player.id]);
      });
      it('Removes a player from their prior interactable and sets their conversation label, if they moved outside of it', () => {
        expect(player.location.interactableID).toEqual('Name1');
        playerTestData.moveTo(0, 0);
        expect(player.location.interactableID).toBeUndefined();
      });
    });
  });
  describe('Updating town settings', () => {
    it('Emits townSettingsUpdated events when friendlyName changes', async () => {
      const newFriendlyName = nanoid();
      town.friendlyName = newFriendlyName;
      expect(townEmitter.emit).toBeCalledWith('townSettingsUpdated', {
        friendlyName: newFriendlyName,
      });
    });
    it('Emits townSettingsUpdated events when isPubliclyListed changes', async () => {
      const expected = !town.isPubliclyListed;
      town.isPubliclyListed = expected;
      expect(townEmitter.emit).toBeCalledWith('townSettingsUpdated', {
        isPubliclyListed: expected,
      });
    });
  });
});
