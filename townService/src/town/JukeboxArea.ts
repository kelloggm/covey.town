import * as dotenv from 'dotenv';
import * as path from 'path';

import { sdk } from '@audius/sdk';
import type {
  SearchAutocompleteResponse,
  SearchAutocompleteRequest,
  SearchTrackFull,
} from '@audius/sdk/dist/sdk/api/generated/full';

import { ITiledMapObject } from '@jonbell/tiled-map-type-guard';
import InvalidParametersError, {
  JUKEBOX_HOST_ALREADY_SET_MESSAGE,
  JUKEBOX_NOT_OCCUPANT_MESSAGE,
  JUKEBOX_NOT_HOST_MESSAGE,
  JUKEBOX_SONG_ALREADY_VOTED_FOR,
} from '../lib/InvalidParametersError';
import InteractableArea from './InteractableArea';
import {
  BoundingBox,
  TownEmitter,
  InteractableCommand,
  InteractableCommandReturnType,
  InteractableID,
  JukeboxArea as JukeboxAreaModel,
  JukeboxSearchResponse,
  JukeboxSong,
  JukeboxVoteType,
  PlayerID,
} from '../types/CoveyTownSocket';

import Player from '../lib/Player';

// Load environment variables
// Run cmd 'npx tsx src/town/Jukebox_Service.ts' from /townService directory
// so that the envPath finds the correct variables
const ENV_PATH = path.resolve(process.cwd(), '.env');
dotenv.config({ path: ENV_PATH });

const API_KEY = String(process.env.AUDIUS_API_KEY) || '';

const audiusSdk = sdk({
  apiKey: API_KEY,
});

export default class JukeboxArea extends InteractableArea {
  private _songURL: string | undefined;

  private _elapsedTimeSec: number;

  private _queue: JukeboxSong[];

  private _votingInSession: boolean;

  private _voteTally: Record<string, number>;

  private _currentSongVotedFor: boolean;

  private _playerVotedList: PlayerID[]; // Check whether a player has voted for this current song, locks them from voting again

  private _hostID: PlayerID | undefined;

  private _votingEnabled: boolean;

  private _songEnded: boolean;

  // True while a song-ended report is advancing the queue, so duplicate reports are ignored
  private _advancingQueue = false;

  public get songURL() {
    return this._songURL;
  }

  public get elapsedTimeSec() {
    return this._elapsedTimeSec;
  }

  public get currentSongVotedFor() {
    return this._currentSongVotedFor;
  }

  public get queue() {
    return this._queue;
  }

  public get votingInSession() {
    return this._votingInSession;
  }

  public get voteTally() {
    return this._voteTally;
  }

  public get votedList() {
    return this._playerVotedList;
  }

  public get hostID() {
    return this._hostID;
  }

  public get votingEnabled() {
    return this._votingEnabled;
  }

  /**
   * Overrides the isActive state to be always true.
   * This is to fix a chicken or the egg problem where to be added there must be players but, it never gets players.
   */
  public get isActive(): boolean {
    return true;
  }

  /**
   * Creates a new JukeboxArea
   *
   * @param jukeboxArea model containing this area's starting state
   * @param coordinates the bounding box that defines this jukebox area
   * @param townEmitter a broadcast emitter that can be used to emit updates to players
   */

  public constructor(
    {
      id,
      currentSongVotedFor,
      elapsedTimeSec: progress,
      songURL,
      queue,
    }: Omit<JukeboxAreaModel, 'type'>,
    coordinates: BoundingBox,
    townEmitter: TownEmitter,
  ) {
    super(id, coordinates, townEmitter);

    this._songURL = songURL;
    this._elapsedTimeSec = progress;
    this._currentSongVotedFor = currentSongVotedFor;

    // Preserve the queue supplied by the initial model.
    this._queue = [...queue];

    this._votingInSession = false;

    this._voteTally = {
      Yes: 0,
      No: 0,
      Threshold: 0,
    };

    this._playerVotedList = [];

    this._hostID = undefined;
    this._votingEnabled = true;

    this._songEnded = false;
  }

  public toModel(): JukeboxAreaModel {
    return {
      id: this.id,
      occupants: this.occupantsByID,
      type: 'JukeboxArea',
      songURL: this._songURL,
      currentSongVotedFor: this._currentSongVotedFor,
      elapsedTimeSec: this._elapsedTimeSec,
      queue: [...this._queue],
      hostID: this._hostID,
      votingEnabled: this._votingEnabled,
      voteTally: this._voteTally,
      songEnded: this._songEnded,
    };
  }

  /**
   * Updates the state of this JukeboxArea, setting the song, isPlaying and progress properties
   * Does not take hostID and votingEnabled. This is to make sure clients can't change this themselves. These will be updated with claim, release, and leave.
   * @param juekboxArea updated model
   */
  public async updateModel({
    currentSongVotedFor,
    elapsedTimeSec: progress,
    songURL,
    songEnded,
  }: JukeboxAreaModel) {
    // Ignore late or duplicate reports about a song that is no longer playing. Clients keep
    // reporting every second until they receive the next song, and every occupant reports.
    if (songURL !== this._songURL) {
      return;
    }
    this._currentSongVotedFor = currentSongVotedFor;
    this._elapsedTimeSec = progress;
    // The queue is changed only through the JukeboxQueue/JukeboxPopQueue commands; taking it
    // from a client report could bring back a song that was already popped.
    this._songEnded = songEnded;
    // Only the first "ended" report advances the queue. playSong waits on Audius, so other
    // reports for the same song can arrive before _songURL changes.
    if (this._songEnded && !this._advancingQueue) {
      this._advancingQueue = true;
      try {
        await this.popFromQueue();
      } finally {
        this._advancingQueue = false;
      }
    }
    // Broadcast the server's state, not the client's raw report
    this._emitAreaChanged();
  }

  /**
   * Creates a new JukeboxArea object that will represent a Jukebox Area object in the town map.
   * @param mapObject An ITiledMapObject that represents a rectangle in which this viewing area exists
   * @param townEmitter An emitter that can be used by this viewing area to broadcast updates to players in the town
   * @returns
   */
  public static fromMapObject(mapObject: ITiledMapObject, townEmitter: TownEmitter): JukeboxArea {
    const { name, width, height } = mapObject;

    if (!width || !height) {
      throw new Error(`Malformed jukebox area ${name}`);
    }

    const rect: BoundingBox = {
      x: mapObject.x,
      y: mapObject.y,
      width,
      height,
    };

    return new JukeboxArea(
      {
        id: name as InteractableID,
        currentSongVotedFor: false,
        elapsedTimeSec: 0,
        songURL: undefined,
        occupants: [],
        queue: [],
        hostID: undefined,
        votingEnabled: true,
        voteTally: {},
        songEnded: false,
      },
      rect,
      townEmitter,
    );
  }

  // Needed as an extension of InteractableArea but never used
  public handleCommand<CommandType extends InteractableCommand>(
    command: CommandType,
    player: Player,
  ): InteractableCommandReturnType<CommandType> {
    return {} as InteractableCommandReturnType<CommandType>;
  }

  // Has the same functionality as handleCommand for any Interactable
  // but with async compatability for use of the Audius API
  public async handleJukeboxAsyncCommand<CommandType extends InteractableCommand>(
    command: CommandType,
    player: Player,
  ): Promise<InteractableCommandReturnType<CommandType>> {
    if (command.type === 'JukeboxPlay') {
      // TODO: This command possibly serves no purpose as of Audio Sync implementation
      this._assertCanControl(player);
      await this.playSong(command.trackID);
      return {} as InteractableCommandReturnType<CommandType>;
    }
    if (command.type === 'JukeboxSearch') {
      const response = await this.searchQuery(command.query);
      return { response } as InteractableCommandReturnType<CommandType>;
    }
    if (command.type === 'JukeboxClaimHost') {
      this.claimHost(player);
      return undefined as InteractableCommandReturnType<CommandType>;
    }
    if (command.type === 'JukeboxReleaseHost') {
      this.releaseHost(player);
      return undefined as InteractableCommandReturnType<CommandType>;
    }
    if (command.type === 'JukeboxSetVoting') {
      this.setVoting(player, command.enabled);
      return undefined as InteractableCommandReturnType<CommandType>;
    }
    if (command.type === 'JukeboxQueue') {
      await this.addToQueue(command.track);
      return {} as InteractableCommandReturnType<CommandType>;
    }
    if (command.type === 'JukeboxPopQueue') {
      this.popFromQueue();
      return {} as InteractableCommandReturnType<CommandType>;
    }
    if (command.type === 'JukeboxVote') {
      if (!this.currentSongVotedFor) {
        if (!this._votingInSession) {
          this._votingInSession = true;
          this.startAVote();
        }

        this.addVote(command.vote, command.playerID);
      } else {
        throw new InvalidParametersError(JUKEBOX_SONG_ALREADY_VOTED_FOR);
      }

      return {} as InteractableCommandReturnType<CommandType>;
    }

    throw new InvalidParametersError('Unknown command type');
  }

  public async playSong(trackID: string): Promise<void> {
    const streamURL = await audiusSdk.tracks.getTrackStreamUrl({ trackId: trackID });
    this._songURL = streamURL;
    this._elapsedTimeSec = 0; // A new song starts from the beginning
    this._songEnded = false;
    this._emitAreaChanged();
  }

  public async pauseSong(): Promise<void> {
    this._songURL = undefined;
    this._songEnded = false;
    this._emitAreaChanged();
  }

  public async searchQuery(query: string): Promise<JukeboxSearchResponse> {
    const queryRequest: SearchAutocompleteRequest = {
      limit: 10,
      query,
      kind: 'tracks',
      includePurchaseable: false,
      isVerified: false,
      isPurchaseable: false,
      sortMethod: 'relevant',
    };
    const searchResponse: SearchAutocompleteResponse =
      await audiusSdk.full.search.searchAutocomplete(queryRequest);
    const returnedTrackList: SearchTrackFull[] | undefined = searchResponse.data?.tracks;
    const ret: JukeboxSearchResponse = { tracklist: [] };
    if (returnedTrackList) {
      const filteredList = returnedTrackList.filter(
        track => track.isStreamable === true && track.isStreamGated === false,
      );
      filteredList.forEach(song => {
        const track: JukeboxSong = {
          artwork: song.artwork._150x150 ?? '',
          trackID: song.id,
          artistName: song.user.name,
          songTitle: song.title,
          duration: song.duration,
        };

        ret.tracklist.push(track);
      });
    }

    return ret;
  }

  /*
   * Queue operations
   */

  /*
    @addtoQueue and @popFromQueue use a push and shift array structure to implement a Queue
    This was easier and serves our purposes better than integrating a Queue library for typescript
  */
  public async addToQueue(track: JukeboxSong): Promise<void> {
    this._queue.push(track);

    // This was the first song put on the queue, autoplay it
    if (this._queue.length === 1) {
      await this.playSong(track.trackID);
    }

    // Broadcast the updated queue to clients in this town.
    this._emitAreaChanged();
  }

  public async popFromQueue(): Promise<void> {
    if (this._queue.length === 0) {
      return;
    }

    this._queue.shift();
    this._currentSongVotedFor = false; // New song is first on the list, can be voted on again.
    // Each song gets a fresh vote: clear the tally, any open vote, and who has voted
    this._resetVote();

    if (this.queue.length !== 0) {
      // Autoplay the next song in the queue
      await this.playSong(this.queue[0].trackID);
    }
    if (this._queue.length === 0) {
      await this.pauseSong();
    }
    // Broadcast the updated queue to clients in this town.
    this._emitAreaChanged();
  }

  /*
   * Voting
   */

  /*
    Dictate the threshold that votes need to surpass.
    Directly correlated with current occupants.
    Resets vote tallies to 0
  */
  /**
   * Clears all voting state back to how a new jukebox starts: no open vote, a zero tally,
   * and nobody recorded as having voted. Called whenever the song switches.
   */
  private _resetVote(): void {
    this._votingInSession = false;
    this._voteTally = {
      Yes: 0,
      No: 0,
      Threshold: 0,
    };
    this._playerVotedList = [];
  }

  public startAVote(): void {
    this._voteTally = {
      Yes: 0,
      No: 0,
      Threshold: Math.floor(this.occupants.length / 2) + 1,
    };
    this._playerVotedList = [];
    this._emitAreaChanged();
  }

  public addVote(vote: JukeboxVoteType, user: PlayerID): void {
    if (!this._playerVotedList.includes(user)) {
      if (vote === 'Yes') {
        this._voteTally.Yes += 1;
      } else if (vote === 'No') {
        this._voteTally.No += 1;
      }
      this._playerVotedList.push(user);
    }

    if (this._voteTally.Yes >= this._voteTally.Threshold) {
      this.popFromQueue();
      this._votingInSession = false; // End vote
    } else if (this._voteTally.No >= this._voteTally.Threshold) {
      this._votingInSession = false; // End vote
      this._currentSongVotedFor = true; // Don't vote on this song again
    }
    this._emitAreaChanged();
  }

  /**
   * Checks to see if player is eligible to be host and if so sets player as host
   * @param player player making the request
   * @throws InvalidParametersError if the command is not supported or is invalid.
   * Invalid commands:
   *  Player is not within bounds(JUKEBOX_NOT_OCCUPANT_MESSAGE)
   *  Player is not host(JUKEBOX_HOST_ALREADY_SET_MESSAGE)
   */
  public claimHost(player: Player): void {
    if (!this.occupantsByID.includes(player.id)) {
      throw new InvalidParametersError(JUKEBOX_NOT_OCCUPANT_MESSAGE);
    }
    if (this._hostID !== undefined) {
      throw new InvalidParametersError(JUKEBOX_HOST_ALREADY_SET_MESSAGE);
    }
    this._hostID = player.id;
    this._emitAreaChanged();
  }

  /**
   * makes sure player was the host and then calls helper function to reset values to before host was set
   * @param player player making the request
   * @throws InvalidParametersError if the command is not supported or is invalid.
   * Invalid commands:
   *  Player is not host(JUKEBOX_NOT_HOST_MESSAGE)
   */
  public releaseHost(player: Player): void {
    if (player.id !== this._hostID) {
      throw new InvalidParametersError(JUKEBOX_NOT_HOST_MESSAGE);
    }
    this._clearHost();
    this._emitAreaChanged();
  }

  // Overrides the remove function and removes host if player was host when leaving
  public remove(player: Player): void {
    if (player.id === this._hostID) {
      this._clearHost();
    }
    super.remove(player);
  }

  // resets the variables to default before host was set
  private _clearHost(): void {
    this._votingEnabled = true;
    this._hostID = undefined;
  }

  /**
   * Sets voting on or off depending if host wants. Blocks for non-host players
   * @param player player making request
   * @param voting boolean that sets voting on(true) or off(false)
   * @throws InvalidParametersError if the command is not supported or is invalid.
   * Invalid commands:
   *  Player is not host(JUKEBOX_NOT_HOST_MESSAGE)
   */
  public setVoting(player: Player, voting: boolean): void {
    if (player.id !== this._hostID) {
      throw new InvalidParametersError(JUKEBOX_NOT_HOST_MESSAGE);
    }
    if (voting !== this._votingEnabled) {
      this._votingEnabled = voting;
      this._emitAreaChanged();
    }
  }

  /**
   * See's if player making request should be able too
   * @param player player making request
   * @throws InvalidParametersError if the command is not supported or is invalid.
   * Invalid commands:
   *  Player is not host(JUKEBOX_NOT_HOST_MESSAGE)
   */
  private _assertCanControl(player: Player): void {
    if (this._hostID !== player.id && this._hostID !== undefined) {
      throw new InvalidParametersError(JUKEBOX_NOT_HOST_MESSAGE);
    }
  }
}
