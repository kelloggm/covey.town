import { mock, mockClear } from 'jest-mock-extended';
import { nanoid } from 'nanoid';
import Player from '../lib/Player';
import { getLastEmittedEvent } from '../TestUtils';
import {
  JukeboxSong,
  JukeboxVote,
  PlayerID,
  TownEmitter,
  JukeboxArea as JukeboxAreaModel,
} from '../types/CoveyTownSocket';
import JukeboxArea from './JukeboxArea';
import {
  JUKEBOX_HOST_ALREADY_SET_MESSAGE,
  JUKEBOX_NOT_OCCUPANT_MESSAGE,
  JUKEBOX_NOT_HOST_MESSAGE,
  JUKEBOX_SONG_ALREADY_VOTED_FOR,
} from '../lib/InvalidParametersError';

/** Test-only access to JukeboxArea's private playback state, to stand in for Audius */
type PlaybackInternals = {
  _songURL: string | undefined;
  _elapsedTimeSec: number;
  _songEnded: boolean;
};
const internals = (area: JukeboxArea) => area as unknown as PlaybackInternals;

describe('JukeboxArea', () => {
  const testAreaBox = { x: 100, y: 100, width: 100, height: 100 };
  let testArea: JukeboxArea;
  const townEmitter = mock<TownEmitter>();
  let newPlayer: Player;
  const id = nanoid();
  const currentSongVotedFor = false;
  const elapsedTimeSec = 10;
  const songURL = undefined;
  const occupants: PlayerID[] = [];
  const queue: JukeboxSong[] = [];
  const hostID = undefined;
  const votingEnabled = true;
  const voteTally = {};
  const songEnded = false;
  const testTrack1: JukeboxSong = {
    trackID: 'AAAAA',
    artistName: 'Mr.TestMcGee',
    songTitle: 'I Love Testing (Ft. Jest)',
    duration: 100,
  };
  const testTrack2: JukeboxSong = {
    trackID: 'BBBBB',
    artistName: 'BumbleBee',
    songTitle: 'Transformers',
    duration: 100,
  };

  // Supress Audius RPC errors relating to Crypto Signatures
  // (replacing console methods on purpose, so no-console does not apply here)
  /* eslint-disable no-console */
  const originalConsoleError = console.error;
  const originalConsoleWarn = console.warn;
  beforeAll(() => {
    console.error = (...args: unknown[]) => {
      const message = args
        .map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
        .join(' ');

      if (message.includes('Local transport in use')) {
        return;
      }

      originalConsoleError(...args);
    };

    console.warn = (...args: unknown[]) => {
      const message = args
        .map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
        .join(' ');

      if (message.includes('Unable to add request signature')) {
        return;
      }

      originalConsoleWarn(...args);
    };
  });

  afterAll(() => {
    console.error = originalConsoleError;
    console.warn = originalConsoleWarn;
  });
  /* eslint-enable no-console */
  // End of Crypto Error handling

  beforeEach(() => {
    mockClear(townEmitter);
    testArea = new JukeboxArea(
      {
        id,
        currentSongVotedFor,
        elapsedTimeSec,
        songURL,
        occupants,
        queue,
        hostID,
        votingEnabled,
        voteTally,
        songEnded,
      },
      testAreaBox,
      townEmitter,
    );
    newPlayer = new Player(nanoid(), mock<TownEmitter>());
    testArea.add(newPlayer);
  });

  describe('search', () => {
    it('Queries Audius Backend with string, returns tracklist', async () => {
      const trackList: Array<JukeboxSong> = (await testArea.searchQuery('Jazz')).tracklist;
      expect(trackList).toBeDefined();
    });
  });
  describe('Queue', () => {
    it('Takes a JukeboxSong object and adds it to the Jukebox _queue', async () => {
      await testArea.addToQueue(testTrack1);
      await testArea.addToQueue(testTrack2);
      expect(testArea.queue.length > 1);
      expect(testArea.queue[0]).toBeDefined();
      expect(testArea.queue[0].trackID).toEqual('AAAAA');
      expect(testArea.queue[0].artistName).toEqual('Mr.TestMcGee');
      expect(testArea.queue[0].songTitle).toEqual('I Love Testing (Ft. Jest)');
      expect(testArea.queue[0].duration).toEqual(100);
    });
    it('Removes the first element of _queue / Pops the song out of _queue', async () => {
      await testArea.addToQueue(testTrack1);
      await testArea.addToQueue(testTrack2);
      expect(testArea.queue.length > 0);
      expect(testArea.queue[0]).toEqual(testTrack1);
      testArea.popFromQueue();
      expect(testArea.queue[0]).toBeDefined();
      expect(testArea.queue[0]).toEqual(testTrack2);
    });
  });
  describe('updateModel (playback reports from clients)', () => {
    let playSongSpy: jest.SpyInstance;

    /** A report from a client about the given song, as sent every second by occupants. */
    const report = (changes: Partial<JukeboxAreaModel>): JukeboxAreaModel => ({
      ...testArea.toModel(),
      ...changes,
    });

    beforeEach(async () => {
      // Stand in for the Audius request: give each track a predictable stream URL
      playSongSpy = jest.spyOn(testArea, 'playSong').mockImplementation(async trackID => {
        internals(testArea)._songURL = `stream-${trackID}`;
        internals(testArea)._elapsedTimeSec = 0;
        internals(testArea)._songEnded = false;
      });
      await testArea.addToQueue(testTrack1);
      await testArea.addToQueue(testTrack2);
      playSongSpy.mockClear();
      mockClear(townEmitter);
    });

    it('records the elapsed time reported for the current song and broadcasts it', async () => {
      await testArea.updateModel(report({ elapsedTimeSec: 42 }));

      expect(testArea.elapsedTimeSec).toBe(42);
      const lastUpdate = getLastEmittedEvent(townEmitter, 'interactableUpdate') as JukeboxAreaModel;
      expect(lastUpdate.elapsedTimeSec).toBe(42);
    });

    it('advances the queue when the current song ends', async () => {
      await testArea.updateModel(report({ songEnded: true }));

      expect(playSongSpy).toHaveBeenCalledWith(testTrack2.trackID);
      expect(testArea.queue).toEqual([testTrack2]);
      expect(testArea.songURL).toBe(`stream-${testTrack2.trackID}`);
    });

    it('pops only one song when several "ended" reports arrive for the same song', async () => {
      await testArea.addToQueue(testTrack1); // queue: [1, 2, 1]
      const ended = report({ songEnded: true, songURL: `stream-${testTrack1.trackID}` });

      // e.g. two occupants reporting, or one client reporting again a second later
      await testArea.updateModel(ended);
      await testArea.updateModel(ended);

      expect(playSongSpy).toHaveBeenCalledTimes(1);
      expect(testArea.queue).toEqual([testTrack2, testTrack1]);
    });

    it('pops only one song when reports arrive while the next song is still loading', async () => {
      let finishLoading: () => void = () => {};
      playSongSpy.mockImplementation(
        trackID =>
          new Promise<void>(resolve => {
            finishLoading = () => {
              internals(testArea)._songURL = `stream-${trackID}`;
              resolve();
            };
          }),
      );
      const ended = report({ songEnded: true });

      const first = testArea.updateModel(ended);
      const second = testArea.updateModel(ended); // arrives before the Audius request returns
      finishLoading();
      await Promise.all([first, second]);

      expect(playSongSpy).toHaveBeenCalledTimes(1);
      expect(testArea.queue).toEqual([testTrack2]);
    });

    it('ignores reports about a song that is no longer playing', async () => {
      const staleReport = report({ songEnded: true, elapsedTimeSec: 100 });
      await testArea.updateModel(staleReport); // song 1 ends; song 2 starts
      playSongSpy.mockClear();
      mockClear(townEmitter);

      await testArea.updateModel(staleReport);

      expect(playSongSpy).not.toHaveBeenCalled();
      expect(testArea.queue).toEqual([testTrack2]);
      expect(townEmitter.emit).not.toHaveBeenCalled();
    });

    it('does not take the queue from a client report', async () => {
      await testArea.updateModel(report({ queue: [testTrack2], elapsedTimeSec: 5 }));

      expect(testArea.queue).toEqual([testTrack1, testTrack2]);
      expect(testArea.elapsedTimeSec).toBe(5);
    });
  });

  describe('isActive', () => {
    it('Area should be active while having 0 occupants', () => {
      testArea.remove(newPlayer);
      expect(testArea.occupants.length).toBe(0);
      expect(testArea.isActive).toBe(true);
    });
  });
  describe('Voting', () => {
    it('Takes user votes to remove the current song', async () => {
      await testArea.addToQueue(testTrack1);
      await testArea.addToQueue(testTrack2);
      const extraPlayer1 = new Player(nanoid(), mock<TownEmitter>());
      const extraPlayer2 = new Player(nanoid(), mock<TownEmitter>());
      testArea.add(extraPlayer1);
      testArea.add(extraPlayer2);
      expect(testArea.occupants.length).toBe(3);

      const vote1 = <JukeboxVote>{ type: 'JukeboxVote', vote: 'Yes', playerID: newPlayer.id };
      const vote2 = <JukeboxVote>{ type: 'JukeboxVote', vote: 'No', playerID: extraPlayer1.id };
      const vote3 = <JukeboxVote>{ type: 'JukeboxVote', vote: 'Yes', playerID: extraPlayer2.id };

      expect(testArea.votingInSession).toBe(false);
      await testArea.handleJukeboxAsyncCommand(vote1, newPlayer);
      expect(testArea.votingInSession).toBe(true);
      expect(testArea.voteTally.Yes).toBe(1);
      expect(testArea.voteTally.No).toBe(0);
      expect(testArea.votedList[0]).toEqual(newPlayer.id);
      await testArea.handleJukeboxAsyncCommand(vote2, extraPlayer1);
      expect(testArea.voteTally.Yes).toBe(1);
      expect(testArea.voteTally.No).toBe(1);
      expect(testArea.votedList[1]).toEqual(extraPlayer1.id);
      await testArea.handleJukeboxAsyncCommand(vote3, extraPlayer2);
      // The vote passed, so the song switched and the vote was reset for the next song
      expect(testArea.voteTally.Yes).toBe(0);
      expect(testArea.voteTally.No).toBe(0);
      expect(testArea.votedList).toEqual([]);
      expect(testArea.votingInSession).toBe(false);
      expect(testArea.currentSongVotedFor).toBe(false);

      expect(testArea.queue.length).toBe(1);
      expect(testArea.queue[0]).toEqual(testTrack2);
    });
    it('Takes user votes to NOT remove the current song, AND the song CANNOT be voted on AGAIN', async () => {
      await testArea.addToQueue(testTrack1);
      await testArea.addToQueue(testTrack2);
      const extraPlayer1 = new Player(nanoid(), mock<TownEmitter>());
      const extraPlayer2 = new Player(nanoid(), mock<TownEmitter>());
      testArea.add(extraPlayer1);
      testArea.add(extraPlayer2);
      expect(testArea.occupants.length).toBe(3);

      const vote1 = <JukeboxVote>{ type: 'JukeboxVote', vote: 'Yes', playerID: newPlayer.id };
      const vote2 = <JukeboxVote>{ type: 'JukeboxVote', vote: 'No', playerID: extraPlayer1.id };
      const vote3 = <JukeboxVote>{ type: 'JukeboxVote', vote: 'No', playerID: extraPlayer2.id };

      expect(testArea.votingInSession).toBe(false);
      await testArea.handleJukeboxAsyncCommand(vote1, newPlayer);
      expect(testArea.votingInSession).toBe(true);
      expect(testArea.voteTally.Yes).toBe(1);
      expect(testArea.voteTally.No).toBe(0);
      await testArea.handleJukeboxAsyncCommand(vote2, extraPlayer1);
      expect(testArea.voteTally.Yes).toBe(1);
      expect(testArea.voteTally.No).toBe(1);
      await testArea.handleJukeboxAsyncCommand(vote3, extraPlayer2);
      expect(testArea.voteTally.Yes).toBe(1);
      expect(testArea.voteTally.No).toBe(2);
      expect(testArea.votingInSession).toBe(false);
      expect(testArea.currentSongVotedFor).toBe(true);

      expect(testArea.queue.length).toBe(2);
      expect(testArea.queue[0]).toEqual(testTrack1);

      expect(testArea.votingInSession).toBe(false);
      await expect(testArea.handleJukeboxAsyncCommand(vote1, newPlayer)).rejects.toThrow(
        JUKEBOX_SONG_ALREADY_VOTED_FOR,
      );
    });

    describe('when the song switches', () => {
      let extraPlayer1: Player;
      let extraPlayer2: Player;
      const voteFrom = (player: Player, vote: 'Yes' | 'No') =>
        <JukeboxVote>{ type: 'JukeboxVote', vote, playerID: player.id };

      beforeEach(async () => {
        // Stand in for the Audius request so switching songs doesn't hit the network
        jest.spyOn(testArea, 'playSong').mockImplementation(async trackID => {
          internals(testArea)._songURL = `stream-${trackID}`;
        });
        await testArea.addToQueue(testTrack1);
        await testArea.addToQueue(testTrack2);
        await testArea.addToQueue(testTrack1);
        extraPlayer1 = new Player(nanoid(), mock<TownEmitter>());
        extraPlayer2 = new Player(nanoid(), mock<TownEmitter>());
        testArea.add(extraPlayer1);
        testArea.add(extraPlayer2);
      });

      it('resets the tally to 0 and broadcasts it', async () => {
        await testArea.handleJukeboxAsyncCommand(voteFrom(newPlayer, 'Yes'), newPlayer);
        await testArea.handleJukeboxAsyncCommand(voteFrom(extraPlayer1, 'No'), extraPlayer1);
        mockClear(townEmitter);

        await testArea.popFromQueue(); // e.g. the song ended or the host skipped

        expect(testArea.voteTally).toEqual({ Yes: 0, No: 0, Threshold: 0 });
        expect(testArea.votingInSession).toBe(false);
        const lastUpdate = getLastEmittedEvent(
          townEmitter,
          'interactableUpdate',
        ) as JukeboxAreaModel;
        expect(lastUpdate.voteTally).toEqual({ Yes: 0, No: 0, Threshold: 0 });
      });

      it('does not carry an open vote over to the next song', async () => {
        // One Yes on song 1 (threshold is 2 of 3), then song 1 ends before the vote finishes
        await testArea.handleJukeboxAsyncCommand(voteFrom(newPlayer, 'Yes'), newPlayer);
        await testArea.popFromQueue();

        // A single Yes on song 2 must not combine with the leftover Yes and skip it
        await testArea.handleJukeboxAsyncCommand(voteFrom(extraPlayer1, 'Yes'), extraPlayer1);

        expect(testArea.queue[0]).toEqual(testTrack2);
        expect(testArea.voteTally.Yes).toBe(1);
        expect(testArea.voteTally.Threshold).toBe(2);
      });

      it('lets players who voted on the previous song vote on the new one', async () => {
        await testArea.handleJukeboxAsyncCommand(voteFrom(newPlayer, 'Yes'), newPlayer);
        await testArea.popFromQueue();

        await testArea.handleJukeboxAsyncCommand(voteFrom(newPlayer, 'No'), newPlayer);

        expect(testArea.voteTally.No).toBe(1);
        expect(testArea.votedList).toEqual([newPlayer.id]);
      });

      it('allows voting again on the next song after a song was voted to stay', async () => {
        await testArea.handleJukeboxAsyncCommand(voteFrom(newPlayer, 'No'), newPlayer);
        await testArea.handleJukeboxAsyncCommand(voteFrom(extraPlayer1, 'No'), extraPlayer1);
        expect(testArea.currentSongVotedFor).toBe(true);
        await testArea.popFromQueue();

        await testArea.handleJukeboxAsyncCommand(voteFrom(extraPlayer2, 'Yes'), extraPlayer2);

        expect(testArea.voteTally.Yes).toBe(1);
        expect(testArea.votingInSession).toBe(true);
      });
    });
  });
  describe('Host', () => {
    describe('Claim Host', () => {
      it('Lets players claim host', () => {
        testArea.claimHost(newPlayer);
        expect(testArea.hostID).toBe(newPlayer.id);
      });
      it('Stops other players from claiming host when host is set', () => {
        const newPlayer2 = new Player(nanoid(), mock<TownEmitter>());
        testArea.add(newPlayer2);
        testArea.claimHost(newPlayer);
        expect(() => testArea.claimHost(newPlayer2)).toThrow(JUKEBOX_HOST_ALREADY_SET_MESSAGE);
      });
      it('Stops players from grabbing host from outside area', () => {
        const newPlayer2 = new Player(nanoid(), mock<TownEmitter>());
        expect(() => testArea.claimHost(newPlayer2)).toThrow(JUKEBOX_NOT_OCCUPANT_MESSAGE);
      });
    });
    describe('ReleaseHost', () => {
      it('Stops non-host players from releasing hosts', () => {
        const newPlayer2 = new Player(nanoid(), mock<TownEmitter>());
        testArea.claimHost(newPlayer);
        expect(() => testArea.releaseHost(newPlayer2)).toThrow(JUKEBOX_NOT_HOST_MESSAGE);
      });
      it('Resets variables to default when released(hostID = undefined, votingEnabled = true', () => {
        testArea.claimHost(newPlayer);
        testArea.setVoting(newPlayer, false);
        testArea.releaseHost(newPlayer);
        expect(testArea.hostID).toBe(undefined);
        expect(testArea.votingEnabled).toBe(true);
      });
      it('Does not allow players to release host when there is not any', () => {
        expect(() => testArea.releaseHost(newPlayer)).toThrow(JUKEBOX_NOT_HOST_MESSAGE);
      });
    });
    describe('Remove', () => {
      it('When player leaves(area and disconnect) it releases host', () => {
        testArea.claimHost(newPlayer);
        testArea.setVoting(newPlayer, false);
        testArea.remove(newPlayer);
        expect(testArea.hostID).toBe(undefined);
        expect(testArea.votingEnabled).toBe(true);
      });
      it('Non-host player leaves and host stays the same', () => {
        testArea.claimHost(newPlayer);
        const newPlayer2 = new Player(nanoid(), mock<TownEmitter>());
        testArea.add(newPlayer2);
        testArea.remove(newPlayer2);
        expect(testArea.hostID).toBe(newPlayer.id);
      });
      it('Other clients will get show no host when host leaves', () => {
        testArea.claimHost(newPlayer);
        testArea.remove(newPlayer);
        const lastUpdate = getLastEmittedEvent(
          townEmitter,
          'interactableUpdate',
        ) as JukeboxAreaModel;
        expect(lastUpdate.hostID).toBe(undefined);
      });
    });
    describe('setVoting', () => {
      it('Lets host turn voting off', () => {
        testArea.claimHost(newPlayer);
        testArea.setVoting(newPlayer, false);
        expect(testArea.votingEnabled).toBe(false);
      });
      it('Does not let non-host players turn voting off', () => {
        testArea.claimHost(newPlayer);
        const newPlayer2 = new Player(nanoid(), mock<TownEmitter>());
        testArea.add(newPlayer2);
        expect(() => testArea.setVoting(newPlayer2, false)).toThrow(JUKEBOX_NOT_HOST_MESSAGE);
      });
      it('When jukebox is in public mode setting voting does not work', () => {
        expect(() => testArea.setVoting(newPlayer, false)).toThrow(JUKEBOX_NOT_HOST_MESSAGE);
      });
      it('Does not emit change when no change to variable was made', () => {
        testArea.claimHost(newPlayer);
        mockClear(townEmitter);
        testArea.setVoting(newPlayer, true);
        expect(townEmitter.emit).not.toHaveBeenCalled();
      });
    });
    describe('Control', () => {
      let playSongSpy: jest.SpyInstance;

      beforeEach(() => {
        // Replace the real Audius call so tests don't depend on the network
        // playSong() Now returns void, only changes streamURL
        playSongSpy = jest.spyOn(testArea, 'playSong').mockResolvedValue();
      });

      it('Lets any player play in public mode', async () => {
        await testArea.handleJukeboxAsyncCommand(
          { type: 'JukeboxPlay', trackID: 'temp' },
          newPlayer,
        );
        expect(playSongSpy).toHaveBeenCalled();
      });

      it('Lets the host play', async () => {
        testArea.claimHost(newPlayer);
        await testArea.handleJukeboxAsyncCommand(
          { type: 'JukeboxPlay', trackID: 'temp' },
          newPlayer,
        );
        expect(playSongSpy).toHaveBeenCalled();
      });

      it('Rejects non-hosts when a host is set, before calling playSong', async () => {
        const newPlayer2 = new Player(nanoid(), mock<TownEmitter>());
        testArea.add(newPlayer2);
        testArea.claimHost(newPlayer);
        await expect(
          testArea.handleJukeboxAsyncCommand({ type: 'JukeboxPlay', trackID: 'temp' }, newPlayer2),
        ).rejects.toThrow(JUKEBOX_NOT_HOST_MESSAGE);
        expect(playSongSpy).not.toHaveBeenCalled();
      });
    });
  });
});
