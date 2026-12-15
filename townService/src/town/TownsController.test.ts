// AI-assistance disclaimer: Bulletin-board preview tests developed with OpenAI Codex assistance.
import assert from 'assert';
import Express from 'express';
import * as fs from 'fs/promises';
import { DeepMockProxy, mockDeep } from 'jest-mock-extended';
import { nanoid } from 'nanoid';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { Town } from '../api/Model';
import { ConversationArea, Interactable, TownEmitter, ViewingArea } from '../types/CoveyTownSocket';
import FileStore, { FILE_NO_LONGER_AVAILABLE_MESSAGE } from '../lib/FileStore';
import { FILE_TYPE_NOT_ALLOWED_MESSAGE } from '../lib/FileValidation';
import LocalFileStorage, { INVALID_DOWNLOAD_LINK_MESSAGE } from '../lib/LocalFileStorage';
import TownsStore from '../lib/TownsStore';
import {
  createConversationForTesting,
  getLastEmittedEvent,
  extractSessionToken,
  mockPlayer,
  isViewingArea,
  isConversationArea,
  MockedPlayer,
} from '../TestUtils';
import { TownsController } from './TownsController';

type TestTownData = {
  friendlyName: string;
  townID: string;
  isPubliclyListed: boolean;
  townUpdatePassword: string;
};

function expectTownListMatches(towns: Town[], town: TestTownData) {
  const matching = towns.find(townInfo => townInfo.townID === town.townID);
  if (town.isPubliclyListed) {
    expect(matching).toBeDefined();
    assert(matching);
    expect(matching.friendlyName).toBe(town.friendlyName);
  } else {
    expect(matching).toBeUndefined();
  }
}

const broadcastEmitter = jest.fn();
describe('TownsController integration tests', () => {
  let controller: TownsController;

  const createdTownEmitters: Map<string, DeepMockProxy<TownEmitter>> = new Map();
  async function createTownForTesting(
    friendlyNameToUse?: string,
    isPublic = false,
  ): Promise<TestTownData> {
    const friendlyName =
      friendlyNameToUse !== undefined
        ? friendlyNameToUse
        : `${isPublic ? 'Public' : 'Private'}TestingTown=${nanoid()}`;
    const ret = await controller.createTown({
      friendlyName,
      isPubliclyListed: isPublic,
      mapFile: 'testData/indoors.json',
    });
    return {
      friendlyName,
      isPubliclyListed: isPublic,
      townID: ret.townID,
      townUpdatePassword: ret.townUpdatePassword,
    };
  }
  function getBroadcastEmitterForTownID(townID: string) {
    const ret = createdTownEmitters.get(townID);
    if (!ret) {
      throw new Error(`Could not find broadcast emitter for ${townID}`);
    }
    return ret;
  }

  let filesDirectory: string;

  beforeAll(async () => {
    // Written with Claude Code (AI-assisted); transcript available on request
    // Made-up Agora credentials, so players get a real (unusable) video token when they join
    process.env.AGORA_APP_ID = '970CA35de60c44645bbae8a215061b33';
    process.env.AGORA_APP_CERTIFICATE = '5CFd2fd1755d40ecb72977518be15d3b';
    filesDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'covey-town-files-test-'));
  });
  afterAll(async () => {
    await fs.rm(filesDirectory, { recursive: true, force: true });
  });

  beforeEach(async () => {
    createdTownEmitters.clear();
    broadcastEmitter.mockImplementation((townID: string) => {
      const mockRoomEmitter = mockDeep<TownEmitter>();
      createdTownEmitters.set(townID, mockRoomEmitter);
      return mockRoomEmitter;
    });
    TownsStore.initializeTownsStore(broadcastEmitter);
    FileStore.initializeFileStore(new LocalFileStorage(filesDirectory));
    controller = new TownsController();
  });
  describe('createTown', () => {
    it('Allows for multiple towns with the same friendlyName', async () => {
      const firstTown = await createTownForTesting();
      const secondTown = await createTownForTesting(firstTown.friendlyName);
      expect(firstTown.townID).not.toBe(secondTown.townID);
    });
    it('Prohibits a blank friendlyName', async () => {
      await expect(createTownForTesting('')).rejects.toThrowError();
    });
  });

  describe('listTowns', () => {
    it('Lists public towns, but not private towns', async () => {
      const pubTown1 = await createTownForTesting(undefined, true);
      const privTown1 = await createTownForTesting(undefined, false);
      const pubTown2 = await createTownForTesting(undefined, true);
      const privTown2 = await createTownForTesting(undefined, false);

      const towns = await controller.listTowns();
      expectTownListMatches(towns, pubTown1);
      expectTownListMatches(towns, pubTown2);
      expectTownListMatches(towns, privTown1);
      expectTownListMatches(towns, privTown2);
    });
    it('Allows for multiple towns with the same friendlyName', async () => {
      const pubTown1 = await createTownForTesting(undefined, true);
      const privTown1 = await createTownForTesting(pubTown1.friendlyName, false);
      const pubTown2 = await createTownForTesting(pubTown1.friendlyName, true);
      const privTown2 = await createTownForTesting(pubTown1.friendlyName, false);

      const towns = await controller.listTowns();
      expectTownListMatches(towns, pubTown1);
      expectTownListMatches(towns, pubTown2);
      expectTownListMatches(towns, privTown1);
      expectTownListMatches(towns, privTown2);
    });
  });

  describe('deleteTown', () => {
    it('Throws an error if the password is invalid', async () => {
      const { townID } = await createTownForTesting(undefined, true);
      await expect(controller.deleteTown(townID, nanoid())).rejects.toThrowError();
    });
    it('Throws an error if the townID is invalid', async () => {
      const { townUpdatePassword } = await createTownForTesting(undefined, true);
      await expect(controller.deleteTown(nanoid(), townUpdatePassword)).rejects.toThrowError();
    });
    it('Deletes a town if given a valid password and town, no longer allowing it to be joined or listed', async () => {
      const { townID, townUpdatePassword } = await createTownForTesting(undefined, true);
      await controller.deleteTown(townID, townUpdatePassword);

      const { socket } = mockPlayer(townID);
      await controller.joinTown(socket);
      expect(socket.emit).not.toHaveBeenCalled();
      expect(socket.disconnect).toHaveBeenCalled();

      const listedTowns = await controller.listTowns();
      if (listedTowns.find(r => r.townID === townID)) {
        fail('Expected the deleted town to no longer be listed');
      }
    });
    it('Informs all players when a town is destroyed using the broadcast emitter and then disconnects them', async () => {
      const town = await createTownForTesting();
      const players = await Promise.all(
        [...Array(10)].map(async () => {
          const player = mockPlayer(town.townID);
          await controller.joinTown(player.socket);
          return player;
        }),
      );
      const townEmitter = getBroadcastEmitterForTownID(town.townID);
      await controller.deleteTown(town.townID, town.townUpdatePassword);
      getLastEmittedEvent(townEmitter, 'townClosing');
      // extractLastCallToEmit will throw an error if no townClosing was emitted

      players.forEach(eachPlayer => expect(eachPlayer.socket.disconnect).toBeCalledWith(true));
    });
  });
  describe('updateTown', () => {
    it('Checks the password before updating any values', async () => {
      const pubTown1 = await createTownForTesting(undefined, true);
      expectTownListMatches(await controller.listTowns(), pubTown1);
      await expect(
        controller.updateTown(pubTown1.townID, `${pubTown1.townUpdatePassword}*`, {
          friendlyName: 'broken',
          isPubliclyListed: false,
        }),
      ).rejects.toThrowError();

      // Make sure name or vis didn't change
      expectTownListMatches(await controller.listTowns(), pubTown1);
    });
    it('Updates the friendlyName and visbility as requested', async () => {
      const pubTown1 = await createTownForTesting(undefined, false);
      expectTownListMatches(await controller.listTowns(), pubTown1);
      await controller.updateTown(pubTown1.townID, pubTown1.townUpdatePassword, {
        friendlyName: 'newName',
        isPubliclyListed: true,
      });
      pubTown1.friendlyName = 'newName';
      pubTown1.isPubliclyListed = true;
      expectTownListMatches(await controller.listTowns(), pubTown1);
    });
    it('Should fail if the townID does not exist', async () => {
      await expect(
        controller.updateTown(nanoid(), nanoid(), { friendlyName: 'test', isPubliclyListed: true }),
      ).rejects.toThrow();
    });
  });

  describe('joinTown', () => {
    it('Disconnects the socket if the town does not exist', async () => {
      await createTownForTesting(undefined, true);
      const { socket } = mockPlayer(nanoid());
      await controller.joinTown(socket);
      expect(socket.emit).not.toHaveBeenCalled();
      expect(socket.disconnect).toHaveBeenCalled();
    });
    it('Admits a user to a valid public or private town and sends back initial data', async () => {
      const joinAndCheckInitialData = async (publiclyListed: boolean) => {
        const town = await createTownForTesting(undefined, publiclyListed);
        const player = mockPlayer(town.townID);
        await controller.joinTown(player.socket);
        expect(player.socket.emit).toHaveBeenCalled();
        expect(player.socket.disconnect).not.toHaveBeenCalled();

        const initialData = getLastEmittedEvent(player.socket, 'initialize');

        expect(initialData.friendlyName).toEqual(town.friendlyName);
        expect(initialData.isPubliclyListed).toEqual(publiclyListed);
        expect(initialData.interactables.length).toBeGreaterThan(0);
        expect(initialData.providerVideoToken).toBeDefined();
        expect(initialData.sessionToken).toBeDefined();
        expect(initialData.currentPlayers.length).toBe(1);
        expect(initialData.currentPlayers[0].userName).toEqual(player.userName);
        expect(initialData.currentPlayers[0].id).toEqual(initialData.userID);
      };
      await joinAndCheckInitialData(true);
      await joinAndCheckInitialData(false);
    });
    it('Includes active conversation areas in the initial join data', async () => {
      const town = await createTownForTesting(undefined, true);
      const player = mockPlayer(town.townID);
      await controller.joinTown(player.socket);
      const initialData = getLastEmittedEvent(player.socket, 'initialize');
      const conversationArea = createConversationForTesting({
        boundingBox: { x: 10, y: 10, width: 1, height: 1 },
        conversationID: initialData.interactables.find(eachInteractable =>
          isConversationArea(eachInteractable),
        )?.id,
      });
      await controller.createConversationArea(
        town.townID,
        extractSessionToken(player),
        conversationArea,
      );

      const player2 = mockPlayer(town.townID);
      await controller.joinTown(player2.socket);
      const initialData2 = getLastEmittedEvent(player2.socket, 'initialize');
      const createdArea = initialData2.interactables.find(
        eachInteractable => eachInteractable.id === conversationArea.id,
      ) as ConversationArea;
      expect(createdArea.topic).toEqual(conversationArea.topic);
      expect(initialData2.interactables.length).toEqual(initialData.interactables.length);
    });
  });
  describe('Interactables', () => {
    let testingTown: TestTownData;
    let player: MockedPlayer;
    let sessionToken: string;
    let interactables: Interactable[];
    beforeEach(async () => {
      testingTown = await createTownForTesting(undefined, true);
      player = mockPlayer(testingTown.townID);
      await controller.joinTown(player.socket);
      const initialData = getLastEmittedEvent(player.socket, 'initialize');
      sessionToken = initialData.sessionToken;
      interactables = initialData.interactables;
    });

    describe('Create Conversation Area', () => {
      it('Executes without error when creating a new conversation', async () => {
        await controller.createConversationArea(
          testingTown.townID,
          sessionToken,
          createConversationForTesting({
            conversationID: interactables.find(isConversationArea)?.id,
          }),
        );
      });
      it('Returns an error message if the town ID is invalid', async () => {
        await expect(
          controller.createConversationArea(nanoid(), sessionToken, createConversationForTesting()),
        ).rejects.toThrow();
      });
      it('Checks for a valid session token before creating a conversation area', async () => {
        const conversationArea = createConversationForTesting();
        const invalidSessionToken = nanoid();

        await expect(
          controller.createConversationArea(
            testingTown.townID,
            invalidSessionToken,
            conversationArea,
          ),
        ).rejects.toThrow();
      });
      it('Returns an error message if addConversation returns false', async () => {
        const conversationArea = createConversationForTesting();
        await expect(
          controller.createConversationArea(testingTown.townID, sessionToken, conversationArea),
        ).rejects.toThrow();
      });
    });

    describe('[T1] Create Viewing Area', () => {
      it('Executes without error when creating a new viewing area', async () => {
        const viewingArea = interactables.find(isViewingArea) as ViewingArea;
        if (!viewingArea) {
          fail('Expected at least one viewing area to be returned in the initial join data');
        } else {
          const newViewingArea: ViewingArea = {
            elapsedTimeSec: 100,
            id: viewingArea.id,
            video: nanoid(),
            isPlaying: true,
            occupants: [],
            type: 'ViewingArea',
          };
          await controller.createViewingArea(testingTown.townID, sessionToken, newViewingArea);
          // Check to see that the viewing area was successfully updated
          const townEmitter = getBroadcastEmitterForTownID(testingTown.townID);
          const updateMessage = getLastEmittedEvent(townEmitter, 'interactableUpdate');
          if (isViewingArea(updateMessage)) {
            expect(updateMessage).toEqual(newViewingArea);
          } else {
            fail('Expected an interactableUpdate to be dispatched with the new viewing area');
          }
        }
      });
      it('Returns an error message if the town ID is invalid', async () => {
        const viewingArea = interactables.find(isViewingArea) as ViewingArea;
        const newViewingArea: ViewingArea = {
          elapsedTimeSec: 100,
          id: viewingArea.id,
          video: nanoid(),
          isPlaying: true,
          occupants: [],
          type: 'ViewingArea',
        };
        await expect(
          controller.createViewingArea(nanoid(), sessionToken, newViewingArea),
        ).rejects.toThrow();
      });
      it('Checks for a valid session token before creating a viewing area', async () => {
        const invalidSessionToken = nanoid();
        const viewingArea = interactables.find(isViewingArea) as ViewingArea;
        const newViewingArea: ViewingArea = {
          elapsedTimeSec: 100,
          id: viewingArea.id,
          video: nanoid(),
          isPlaying: true,
          occupants: [],
          type: 'ViewingArea',
        };
        await expect(
          controller.createViewingArea(testingTown.townID, invalidSessionToken, newViewingArea),
        ).rejects.toThrow();
      });
      it('Returns an error message if addViewingArea returns false', async () => {
        const viewingArea = interactables.find(isViewingArea) as ViewingArea;
        viewingArea.id = nanoid();
        await expect(
          controller.createViewingArea(testingTown.townID, sessionToken, viewingArea),
        ).rejects.toThrow();
      });
    });
  });
  // Written with Claude Code (AI-assisted); transcript available on request
  describe('Shared files', () => {
    const notes = Buffer.from('shared notes');
    let testingTown: TestTownData;
    let uploaderToken: string;
    let otherPlayerToken: string;

    async function joinAndGetSessionToken(townID: string): Promise<string> {
      const player = mockPlayer(townID);
      await controller.joinTown(player.socket);
      return getLastEmittedEvent(player.socket, 'initialize').sessionToken;
    }

    /**
     * A request carrying an uploaded file, as multer leaves it for the controller: written to a
     * temporary file, with its path and size
     */
    async function uploadRequest(
      originalname = 'notes.txt',
      mimetype = 'text/plain',
      buffer = notes,
    ): Promise<Express.Request> {
      const tempPath = path.join(filesDirectory, `upload-${nanoid()}`);
      await fs.writeFile(tempPath, buffer);
      return {
        file: { originalname, mimetype, path: tempPath, size: buffer.length },
      } as Express.Request;
    }

    /** Whether a temporary upload file still exists */
    async function exists(filePath: string): Promise<boolean> {
      return fs.stat(filePath).then(
        () => true,
        () => false,
      );
    }

    /** A request made to the town service at localhost:8081 */
    const serviceRequest = {
      protocol: 'http',
      get: () => 'localhost:8081',
    } as unknown as Express.Request;

    async function readAll(stream: Readable): Promise<Buffer> {
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(chunk as Buffer);
      }
      return Buffer.concat(chunks);
    }

    beforeEach(async () => {
      testingTown = await createTownForTesting(undefined, true);
      uploaderToken = await joinAndGetSessionToken(testingTown.townID);
      otherPlayerToken = await joinAndGetSessionToken(testingTown.townID);
    });

    describe('uploadFile', () => {
      it('stores the file and returns it, uploaded by the requesting player', async () => {
        const file = await controller.uploadFile(
          testingTown.townID,
          uploaderToken,
          await uploadRequest(),
        );
        const town = TownsStore.getInstance().getTownByID(testingTown.townID);
        expect(file).toMatchObject({
          fileName: 'notes.txt',
          mimeType: 'text/plain',
          size: notes.length,
          uploaderID: town?.getPlayerBySessionToken(uploaderToken)?.id,
        });
        expect(FileStore.getInstance().getFile(testingTown.townID, file.id)).toEqual(file);
      });
      it('Returns an error message if the town ID is invalid', async () => {
        await expect(
          controller.uploadFile(nanoid(), uploaderToken, await uploadRequest()),
        ).rejects.toThrow('Invalid values specified');
      });
      it('Checks for a valid session token before storing the file', async () => {
        await expect(
          controller.uploadFile(testingTown.townID, nanoid(), await uploadRequest()),
        ).rejects.toThrow('Invalid values specified');
      });
      it('Returns an error message if no file was sent', async () => {
        await expect(
          controller.uploadFile(testingTown.townID, uploaderToken, {} as Express.Request),
        ).rejects.toThrow('A file is required');
      });
      it('Returns the validation error if the file is not allowed', async () => {
        await expect(
          controller.uploadFile(
            testingTown.townID,
            uploaderToken,
            await uploadRequest('virus.exe', 'application/octet-stream'),
          ),
        ).rejects.toThrow(FILE_TYPE_NOT_ALLOWED_MESSAGE);
      });
      // Written with Claude Code (AI-assisted); transcript available on request
      it('tells the town to delete the file if nothing uses it', async () => {
        const town = TownsStore.getInstance().getTownByID(testingTown.townID);
        assert(town);
        const trackUpload = jest.spyOn(town, 'trackUpload');
        const file = await controller.uploadFile(
          testingTown.townID,
          uploaderToken,
          await uploadRequest(),
        );
        expect(trackUpload).toHaveBeenCalledWith(file.id);
        trackUpload.mockRestore();
      });
      describe('deletes the temporary upload file', () => {
        it('after storing the file', async () => {
          const request = await uploadRequest();
          await controller.uploadFile(testingTown.townID, uploaderToken, request);
          expect(await exists(request.file?.path as string)).toBe(false);
        });
        it('when the file is rejected', async () => {
          const request = await uploadRequest('virus.exe', 'application/octet-stream');
          await expect(
            controller.uploadFile(testingTown.townID, uploaderToken, request),
          ).rejects.toThrow(FILE_TYPE_NOT_ALLOWED_MESSAGE);
          expect(await exists(request.file?.path as string)).toBe(false);
        });
        it('when the session token is not valid', async () => {
          const request = await uploadRequest();
          await expect(
            controller.uploadFile(testingTown.townID, nanoid(), request),
          ).rejects.toThrow('Invalid values specified');
          expect(await exists(request.file?.path as string)).toBe(false);
        });
        it('when storing the file fails', async () => {
          const saveFile = jest
            .spyOn(FileStore.getInstance(), 'saveFile')
            .mockRejectedValue(new Error('S3 is down'));
          const request = await uploadRequest();
          await expect(
            controller.uploadFile(testingTown.townID, uploaderToken, request),
          ).rejects.toThrow('S3 is down');
          expect(await exists(request.file?.path as string)).toBe(false);
          saveFile.mockRestore();
        });
      });
    });

    describe('authenticated previews', () => {
      const pdf = Buffer.from('%PDF-1.4\npreview contents\n%%EOF');
      async function uploadPDF() {
        return controller.uploadFile(
          testingTown.townID,
          uploaderToken,
          await uploadRequest('handout.pdf', 'application/pdf', pdf),
        );
      }
      it('streams PDFs inline using the same authorization as downloads', async () => {
        const file = await uploadPDF();
        const stream = await controller.previewFile(testingTown.townID, file.id, uploaderToken);
        expect(await readAll(stream)).toEqual(pdf);
        expect(controller.getHeaders()).toMatchObject({
          'Content-Type': 'application/pdf',
          'Content-Disposition': "inline; filename*=UTF-8''handout.pdf",
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        });
      });
      it('rejects invalid sessions, unauthorized players, and cross-town previews', async () => {
        const file = await uploadPDF();
        await expect(
          controller.previewFile(testingTown.townID, file.id, 'invalid'),
        ).rejects.toThrow();
        await expect(
          controller.previewFile(testingTown.townID, file.id, otherPlayerToken),
        ).rejects.toThrow();
        const other = await createTownForTesting(undefined, true);
        const token = await joinAndGetSessionToken(other.townID);
        await expect(controller.previewFile(other.townID, file.id, token)).rejects.toThrow();
      });
      it('rejects unsupported inline formats while retaining normal downloads', async () => {
        const file = await controller.uploadFile(
          testingTown.townID,
          uploaderToken,
          await uploadRequest(),
        );
        await expect(
          controller.previewFile(testingTown.townID, file.id, uploaderToken),
        ).rejects.toThrow('images and PDFs');
        expect(
          await controller.getFileDownloadURL(
            testingTown.townID,
            file.id,
            uploaderToken,
            serviceRequest,
          ),
        ).toHaveProperty('url');
      });
      it('revokes preview access after attachment deletion', async () => {
        const file = await uploadPDF();
        await FileStore.getInstance().deleteFile(testingTown.townID, file.id);
        await expect(
          controller.previewFile(testingTown.townID, file.id, uploaderToken),
        ).rejects.toThrow();
      });
    });

    describe('getFileDownloadURL and downloadFileContent', () => {
      let fileID: string;
      beforeEach(async () => {
        fileID = (
          await controller.uploadFile(testingTown.townID, uploaderToken, await uploadRequest())
        ).id;
      });

      async function signedLink() {
        const { url } = await controller.getFileDownloadURL(
          testingTown.townID,
          fileID,
          uploaderToken,
          serviceRequest,
        );
        const parsed = new URL(url);
        return {
          parsed,
          expires: Number(parsed.searchParams.get('expires')),
          signature: parsed.searchParams.get('signature') as string,
        };
      }

      it('gives the uploader a full link to download the file from this server', async () => {
        const { parsed } = await signedLink();
        expect(parsed.origin).toBe('http://localhost:8081');
        expect(parsed.pathname).toBe(`/towns/${testingTown.townID}/files/${fileID}/content`);
      });
      it('does not give a link to a player who is not allowed to download the file', async () => {
        await expect(
          controller.getFileDownloadURL(
            testingTown.townID,
            fileID,
            otherPlayerToken,
            serviceRequest,
          ),
        ).rejects.toThrow('Invalid values specified');
      });
      it('Checks for a valid session token before giving a link', async () => {
        await expect(
          controller.getFileDownloadURL(testingTown.townID, fileID, nanoid(), serviceRequest),
        ).rejects.toThrow('Invalid values specified');
      });
      it('Returns an error message if there is no such file in the town', async () => {
        await expect(
          controller.getFileDownloadURL(
            testingTown.townID,
            nanoid(),
            uploaderToken,
            serviceRequest,
          ),
        ).rejects.toThrow(FILE_NO_LONGER_AVAILABLE_MESSAGE);
        const otherTown = await createTownForTesting(undefined, true);
        const otherTownToken = await joinAndGetSessionToken(otherTown.townID);
        await expect(
          controller.getFileDownloadURL(otherTown.townID, fileID, otherTownToken, serviceRequest),
        ).rejects.toThrow(FILE_NO_LONGER_AVAILABLE_MESSAGE);
      });
      // Written with Claude Code (AI-assisted); transcript available on request
      it('says a deleted file is no longer available, for links and previews', async () => {
        await FileStore.getInstance().deleteFile(testingTown.townID, fileID);
        await expect(
          controller.getFileDownloadURL(testingTown.townID, fileID, uploaderToken, serviceRequest),
        ).rejects.toThrow(FILE_NO_LONGER_AVAILABLE_MESSAGE);
        await expect(
          controller.previewFile(testingTown.townID, fileID, uploaderToken),
        ).rejects.toThrow(FILE_NO_LONGER_AVAILABLE_MESSAGE);
      });
      it('sends the file as an attachment through a valid link', async () => {
        const { expires, signature } = await signedLink();
        const contents = await controller.downloadFileContent(
          testingTown.townID,
          fileID,
          expires,
          signature,
        );
        expect(await readAll(contents)).toEqual(notes);
        expect(controller.getHeaders()).toEqual({
          'Content-Type': 'text/plain',
          'Content-Length': String(notes.length),
          'Content-Disposition': "attachment; filename*=UTF-8''notes.txt",
          'X-Content-Type-Options': 'nosniff',
        });
      });
      it('refuses a link with an altered signature', async () => {
        const { expires } = await signedLink();
        await expect(
          controller.downloadFileContent(testingTown.townID, fileID, expires, 'forged'),
        ).rejects.toThrow(INVALID_DOWNLOAD_LINK_MESSAGE);
      });
      it('deletes files in the town when the town is deleted', async () => {
        await controller.deleteTown(testingTown.townID, testingTown.townUpdatePassword);
        expect(FileStore.getInstance().getFile(testingTown.townID, fileID)).toBeUndefined();
      });
    });
  });
});
