import { mock } from 'jest-mock-extended';
import { nanoid } from 'nanoid';
import { JukeboxArea as JukeboxAreaModel } from '../../types/CoveyTownSocket';
import PlayerController from '../PlayerController';
import TownController from '../TownController';
import JukeboxAreaController, {
  computeProximityVolume,
  JUKEBOX_HEARING_RADIUS,
} from './JukeboxAreaController';

describe('computeProximityVolume', () => {
  const bounds = { x: 100, y: 100, width: 200, height: 100 };

  it('is full volume inside the area', () => {
    expect(computeProximityVolume(bounds, 200, 150)).toBe(1);
  });

  it('is full volume on the edge of the area', () => {
    expect(computeProximityVolume(bounds, 100, 150)).toBe(1);
    expect(computeProximityVolume(bounds, 300, 200)).toBe(1);
  });

  it('fades linearly with distance from the nearest edge', () => {
    const halfway = JUKEBOX_HEARING_RADIUS / 2;
    expect(computeProximityVolume(bounds, 300 + halfway, 150)).toBeCloseTo(0.5);
    expect(computeProximityVolume(bounds, 200, 100 - halfway)).toBeCloseTo(0.5);
  });

  it('is silent at or beyond the hearing radius', () => {
    expect(computeProximityVolume(bounds, 300 + JUKEBOX_HEARING_RADIUS, 150)).toBe(0);
    expect(computeProximityVolume(bounds, 300 + JUKEBOX_HEARING_RADIUS * 3, 150)).toBe(0);
  });

  it('uses straight-line distance from a corner', () => {
    // 60 right and 80 below the bottom-right corner is 100 pixels away
    expect(computeProximityVolume(bounds, 360, 280, 200)).toBeCloseTo(0.5);
  });
});

/** A stand-in for HTMLAudioElement that records what the controller does to it. */
type FakeAudio = {
  url: string;
  volume: number;
  currentTime: number;
  ended: boolean;
  play: jest.Mock;
  pause: jest.Mock;
};

describe('JukeboxAreaController proximity playback', () => {
  // The area spans x 100..300, y 100..200
  const bounds = { x: 100, y: 100, width: 200, height: 100 };
  const inside = { x: 200, y: 150 };
  const halfRange = { x: 300 + JUKEBOX_HEARING_RADIUS / 2, y: 150 };
  const outOfRange = { x: 300 + JUKEBOX_HEARING_RADIUS + 50, y: 150 };
  const edgeOfRange = { x: 300 + JUKEBOX_HEARING_RADIUS, y: 150 };

  const ourPlayer = new PlayerController(nanoid(), nanoid(), {
    x: 0,
    y: 0,
    moving: false,
    rotation: 'front',
  });
  const otherPlayerID = nanoid();
  const townController = mock<TownController>();
  Object.defineProperty(townController, 'ourPlayer', { get: () => ourPlayer });

  let audios: FakeAudio[];
  let controller: JukeboxAreaController;
  let model: JukeboxAreaModel;
  const originalAudio = global.Audio;

  const currentAudio = () => audios[audios.length - 1];

  /** Simulates an update from the server with the given changes to the model. */
  function serverUpdate(changes: Partial<JukeboxAreaModel>) {
    model = { ...model, ...changes };
    controller.updateFrom(model, []);
  }

  beforeAll(() => {
    jest.useFakeTimers(); // the controller's 1s elapsed-time interval
  });
  afterAll(() => {
    jest.useRealTimers();
    global.Audio = originalAudio;
  });

  beforeEach(() => {
    townController.emitJukeboxAreaUpdate.mockClear();
    audios = [];
    global.Audio = jest.fn().mockImplementation((url: string) => {
      const audio: FakeAudio = {
        url,
        volume: 1,
        currentTime: 0,
        ended: false,
        play: jest.fn().mockResolvedValue(undefined),
        pause: jest.fn(),
      };
      audios.push(audio);
      return audio;
    }) as unknown as typeof Audio;

    model = {
      id: nanoid(),
      type: 'JukeboxArea',
      occupants: [otherPlayerID],
      songURL: undefined,
      currentSongVotedFor: false,
      elapsedTimeSec: 0,
      queue: [],
      hostID: undefined,
      votingEnabled: true,
      voteTally: {},
      songEnded: false,
    };
    controller = new JukeboxAreaController(model.id, model, townController);
    controller.setBounds(bounds);
  });

  it('plays a new song from the start at full volume inside the area', () => {
    controller.updateListenerPosition(inside.x, inside.y);
    // The server still holds the previous song's time when the song changes
    serverUpdate({ songURL: 'song-a', elapsedTimeSec: 95 });

    expect(currentAudio().url).toBe('song-a');
    expect(currentAudio().currentTime).toBe(0);
    expect(currentAudio().volume).toBe(1);
    expect(currentAudio().play).toHaveBeenCalledTimes(1);
  });

  it('lowers the volume with distance while walking, without re-playing', () => {
    controller.updateListenerPosition(inside.x, inside.y);
    serverUpdate({ songURL: 'song-a' });

    controller.updateListenerPosition(halfRange.x, halfRange.y);

    expect(currentAudio().volume).toBeCloseTo(0.5);
    expect(currentAudio().play).toHaveBeenCalledTimes(1);
    expect(currentAudio().pause).not.toHaveBeenCalled();
  });

  it('pauses once out of range and resumes at the shared time when back in range', () => {
    controller.updateListenerPosition(inside.x, inside.y);
    serverUpdate({ songURL: 'song-a' });

    controller.updateListenerPosition(outOfRange.x, outOfRange.y);
    expect(currentAudio().pause).toHaveBeenCalledTimes(1);

    // An occupant reports the song has moved on while we were away
    serverUpdate({ elapsedTimeSec: 42 });
    controller.updateListenerPosition(halfRange.x, halfRange.y);

    expect(currentAudio().play).toHaveBeenCalledTimes(2);
    expect(currentAudio().currentTime).toBe(42);
  });

  it('does not toggle pause/play while standing at the edge of the range', () => {
    controller.updateListenerPosition(inside.x, inside.y);
    serverUpdate({ songURL: 'song-a' });
    controller.updateListenerPosition(outOfRange.x, outOfRange.y);
    const audio = currentAudio();
    audio.play.mockClear();
    audio.pause.mockClear();

    // Jitter around the exact edge, and one pixel inside it
    for (let i = 0; i < 10; i++) {
      controller.updateListenerPosition(edgeOfRange.x + (i % 2), edgeOfRange.y);
      controller.updateListenerPosition(edgeOfRange.x - 1, edgeOfRange.y);
    }

    expect(audio.play).not.toHaveBeenCalled();
    expect(audio.pause).not.toHaveBeenCalled();
  });

  it('pauses for nearby listeners when the last occupant leaves, and resumes when someone enters', () => {
    // We listen from just outside the area
    controller.updateListenerPosition(halfRange.x, halfRange.y);
    serverUpdate({ songURL: 'song-a' });
    expect(currentAudio().play).toHaveBeenCalledTimes(1);

    serverUpdate({ occupants: [], elapsedTimeSec: 30 });
    expect(currentAudio().pause).toHaveBeenCalledTimes(1);

    serverUpdate({ occupants: [otherPlayerID] });
    expect(currentAudio().play).toHaveBeenCalledTimes(2);
    expect(currentAudio().currentTime).toBe(30);
  });

  it('does not play a new song into an empty area until someone enters', () => {
    serverUpdate({ occupants: [] });
    controller.updateListenerPosition(halfRange.x, halfRange.y);
    serverUpdate({ songURL: 'song-a', elapsedTimeSec: 95 });
    expect(currentAudio().play).not.toHaveBeenCalled();

    serverUpdate({ occupants: [otherPlayerID] });
    expect(currentAudio().play).toHaveBeenCalledTimes(1);
    // Nobody has reported a time for the new song yet, so it starts from the beginning
    expect(currentAudio().currentTime).toBe(0);
  });

  it('stops the old song when the song changes, and when it is removed', () => {
    controller.updateListenerPosition(inside.x, inside.y);
    serverUpdate({ songURL: 'song-a' });
    const first = currentAudio();

    serverUpdate({ songURL: 'song-b' });
    expect(first.pause).toHaveBeenCalled();
    expect(currentAudio().url).toBe('song-b');
    expect(currentAudio().currentTime).toBe(0);

    const second = currentAudio();
    serverUpdate({ songURL: undefined });
    expect(second.pause).toHaveBeenCalled();
  });

  describe('reporting playback to the server (used for song-end detection)', () => {
    it('an occupant reports the time and that the song ended', () => {
      serverUpdate({ occupants: [ourPlayer.id] });
      controller.updateListenerPosition(inside.x, inside.y);
      serverUpdate({ songURL: 'song-a' });
      currentAudio().currentTime = 180;
      currentAudio().ended = true;

      controller.updateElapsedTime();

      expect(townController.emitJukeboxAreaUpdate).toHaveBeenCalledWith(controller);
      const reported = controller.toInteractableAreaModel();
      expect(reported.elapsedTimeSec).toBe(180);
      expect(reported.songEnded).toBe(true);
    });

    it('a listener outside the area does not report, so only occupants advance the queue', () => {
      controller.updateListenerPosition(halfRange.x, halfRange.y);
      serverUpdate({ songURL: 'song-a' });
      currentAudio().ended = true;

      controller.updateElapsedTime();

      expect(townController.emitJukeboxAreaUpdate).not.toHaveBeenCalled();
      expect(controller.toInteractableAreaModel().songEnded).toBe(false);
    });
  });
});
