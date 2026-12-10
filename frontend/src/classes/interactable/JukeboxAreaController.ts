import {
  JukeboxArea as JukeboxAreaModel,
  InteractableID,
  JukeboxSearchResponse,
  JukeboxSong,
  PlayerID,
  JukeboxVoteType,
} from '../../types/CoveyTownSocket';
import InteractableAreaController, {
  BaseInteractableEventMap,
  JUKEBOX_AREA_TYPE,
} from './InteractableAreaController';
import TownController from '../TownController';
import { useState, useEffect } from 'react';

/**
 * The events that a JukeboxAreaController can emit
 */
export type JukeboxAreaEvents = BaseInteractableEventMap & {
  /**
   * A queueChange event indicates that the queue for the Jukebox area has changed.
   * Occupants are passed the new queue which is either a queue with an added song,
   * or song has been removed either from skipping or song completion.
   */
  queueChange: (queue: JukeboxSong[]) => void;
  /**
   * A hostChange event indicates that the host for the Jukebox area has changed.
   * Occupants are passed the new hostID which is either the player that is now host,
   * or undefined if it changes to public mode
   */
  hostChange: (hostID: PlayerID | undefined) => void;
  /**
   * A votingChange event indicates when the status of voting is changed in the Jukebox area.
   * This is a boolean value that is true when voting is on and false when its off.
   * When the host leaves value gets set to true by default.
   */
  votingChange: (votingEnabled: boolean) => void;
  /**
   * A voteTallyChange event indicates when the status of the vote tally changes.
   * This happens when users pass Yes or No votes on skipping the current song.
   */
  voteTallyChange: (voteTally: Record<string, number>) => void;
};

/**
 * How far (in pixels) past the edge of a jukebox area the music can still be heard.
 * Volume falls off linearly from 1 at the area's edge to 0 at this distance.
 */
export const JUKEBOX_HEARING_RADIUS = 200;

/**
 * A paused jukebox resumes only once its volume reaches this level, so a player standing
 * right at the edge of the hearing range doesn't toggle pause/play every frame.
 */
export const JUKEBOX_RESUME_VOLUME = 0.02;

/**
 * The rectangle a jukebox area covers on the map, in pixels. (x, y) is the top-left corner.
 */
export type JukeboxAreaBounds = { x: number; y: number; width: number; height: number };

/**
 * Computes how loud a jukebox should be for a player standing at (px, py).
 * Returns 1 anywhere inside the area, then fades linearly with the distance from the
 * nearest edge, reaching 0 at JUKEBOX_HEARING_RADIUS.
 */
export function computeProximityVolume(
  bounds: JukeboxAreaBounds,
  px: number,
  py: number,
  radius: number = JUKEBOX_HEARING_RADIUS,
): number {
  const dx = Math.max(bounds.x - px, 0, px - (bounds.x + bounds.width));
  const dy = Math.max(bounds.y - py, 0, py - (bounds.y + bounds.height));
  const distance = Math.hypot(dx, dy);
  if (distance === 0) {
    return 1;
  }
  return Math.max(0, 1 - distance / radius);
}

/**
 * A JukeboxAreaController manages the state for a JukeboxArea in the frontend app, serving as a bridge between the song
 * that is playing in the jukebox and the backend TownService, ensuring that all players listening to the same song
 * are synchronized in their playback.
 *
 * The JukeboxAreaController implements callbacks that handle events from the jukebox, and
 * emits updates when the state is updated, @see JukeboxAreaEvents
 */

export default class JukeboxAreaController extends InteractableAreaController<
  JukeboxAreaEvents,
  JukeboxAreaModel
> {
  private _model: JukeboxAreaModel;

  private _currentSong: HTMLAudioElement | undefined;

  private _bounds: JukeboxAreaBounds | undefined;

  private _listenerPosition: { x: number; y: number } | undefined;

  // Whether we've told the current song to play (vs. paused for being out of range / empty area)
  private _isSongPlaying = false;

  // Start time for a freshly loaded song, used until the server reports a time for it
  private _pendingStart: { startTimeSec: number; staleElapsedTimeSec: number } | undefined;

  protected _townController: TownController;

  // Option A: Arrow function inside setInterval
  private _intervalId = setInterval(() => this.updateElapsedTime(), 1000);

  /**
   * Constructs a new JukeboxAreaController, initialized with the state of the
   * provided JukeboxAreaModel.
   *
   * @param JukeboxAreaModel The Jukebox area model that this controller should represent
   */
  constructor(
    id: InteractableID,
    jukeboxAreaModel: JukeboxAreaModel,
    townController: TownController,
  ) {
    super(id);
    this._model = jukeboxAreaModel;
    this._townController = townController;
    this._currentSong = undefined;
  }

  /**
   * Updates where our player is, for proximity volume. Called every frame by the
   * JukeboxArea game object with our sprite's live position. (The townController's
   * playerMoved event only fires when we start, stop or turn, so it can't be used here.)
   */
  public updateListenerPosition(x: number, y: number): void {
    this._listenerPosition = { x, y };
    this._updateVolume();
  }

  /**
   * Sets the rectangle this jukebox area covers on the map, used for proximity volume.
   * Called by the JukeboxArea game object once it has been added to the scene.
   */
  public setBounds(bounds: JukeboxAreaBounds): void {
    this._bounds = bounds;
    this._updateVolume();
  }

  /**
   * Sets the volume of the current song based on how close our player is to this area,
   * and pauses or resumes it. The song plays only while someone is in the area and we
   * are within hearing range; otherwise it is paused.
   * Until the bounds are known, falls back to full volume for occupants and silence otherwise.
   */
  private _updateVolume(): void {
    const song = this._currentSong;
    if (!song) {
      return;
    }
    const ourPlayer = this._townController.ourPlayer;
    let volume: number;
    if (this._bounds) {
      // Before the first frame reports our position, use the last known location
      const { x, y } = this._listenerPosition ?? ourPlayer.location;
      volume = computeProximityVolume(this._bounds, x, y);
    } else {
      volume = this._model.occupants.includes(ourPlayer.id) ? 1 : 0;
    }
    song.volume = volume;

    // Keep playing until fully silent, but only resume once clearly audible, so standing
    // on the edge of the hearing range doesn't toggle pause/play every frame.
    const areaOccupied = this._model.occupants.length > 0;
    const inRange = this._isSongPlaying ? volume > 0 : volume >= JUKEBOX_RESUME_VOLUME;
    const shouldPlay = areaOccupied && inRange;

    if (shouldPlay && !this._isSongPlaying) {
      this._isSongPlaying = true;
      song.currentTime = this._resumeTimeSec();
      // play() rejects if the browser blocks autoplay; don't leave that unhandled
      song.play().catch(() => {});
    } else if (!shouldPlay && this._isSongPlaying) {
      this._isSongPlaying = false;
      song.pause();
    }
  }

  /**
   * Where to (re)start the current song: the shared time from the server. Right after a
   * song change the server still holds the previous song's time until an occupant reports
   * in, so until that value changes we use the start time the song was loaded with.
   */
  private _resumeTimeSec(): number {
    const pending = this._pendingStart;
    if (pending && this._model.elapsedTimeSec === pending.staleElapsedTimeSec) {
      return pending.startTimeSec;
    }
    this._pendingStart = undefined;
    return this._model.elapsedTimeSec;
  }

  /**
   * Replaces the current song with one for the given URL, to start at the given time.
   * It begins playing right away if we're in range and the area is occupied; otherwise it
   * waits, paused, until both are true. Passing undefined stops playback.
   */
  private _startSong(songURL: string | undefined, startTimeSec: number): void {
    this._currentSong?.pause();
    this._currentSong = undefined;
    this._isSongPlaying = false;
    this._pendingStart = undefined;
    if (!songURL) {
      return;
    }
    this._currentSong = new Audio(songURL);
    this._pendingStart = { startTimeSec, staleElapsedTimeSec: this._model.elapsedTimeSec };
    this._updateVolume();
  }

  //Permanent True until we figure out why we need to use this
  public isActive(): boolean {
    return true;
  }

  public get friendlyName(): string {
    return this.id;
  }

  public get type(): string {
    return JUKEBOX_AREA_TYPE;
  }

  public get queue(): JukeboxSong[] {
    return [...this._model.queue];
  }

  public get hostID(): PlayerID | undefined {
    return this._model.hostID;
  }

  public get votingEnabled(): boolean {
    return this._model.votingEnabled;
  }

  public get isOurPlayerHost(): boolean {
    return this._model.hostID === this._townController.ourPlayer.id;
  }

  public get voteTally(): Record<string, number> {
    return this._model.voteTally;
  }

  public get canOurPlayerControl(): boolean {
    if (this._model.hostID === undefined) {
      return true;
    }
    if (this.isOurPlayerHost) {
      return true;
    }
    return false;
  }

  public get hostName(): string | undefined {
    if (this._model.hostID === undefined) {
      return undefined;
    }
    const host = this._townController.players.find(
      eachPlayer => eachPlayer.id === this._model.hostID,
    );
    return host?.userName;
  }

  public updateElapsedTime() {
    // Only occupants report playback time, so players listening from outside the area
    // don't all push competing updates to the server
    if (this._currentSong && this._model.occupants.includes(this._townController.ourPlayer.id)) {
      this._model.elapsedTimeSec = this._currentSong.currentTime;
      if (this._currentSong.ended) {
        this._model.songEnded = true;
      }
      this._townController.emitJukeboxAreaUpdate(this);
    }
  }

  public async search(query: string): Promise<JukeboxSearchResponse> {
    const result = await this._townController.sendInteractableCommand(this.id, {
      type: 'JukeboxSearch',
      query: query,
    });
    return result?.response ?? { tracklist: [] };
  }

  public async sendVote(vote: JukeboxVoteType): Promise<void> {
    await this._townController.sendInteractableCommand(this.id, {
      type: 'JukeboxVote',
      vote: vote,
      playerID: this._townController.ourPlayer.id,
    });
  }

  public async claimHost(): Promise<void> {
    const instanceID = this.id;
    const response = await this._townController.sendInteractableCommand(instanceID, {
      type: 'JukeboxClaimHost',
    });
    return response;
  }

  public async releaseHost(): Promise<void> {
    const instanceID = this.id;
    const response = await this._townController.sendInteractableCommand(instanceID, {
      type: 'JukeboxReleaseHost',
    });
    return response;
  }

  public async setVoting(enabled: boolean): Promise<void> {
    const instanceID = this.id;
    await this._townController.sendInteractableCommand(instanceID, {
      type: 'JukeboxSetVoting',
      enabled,
    });
  }

  public async queueSong(song: JukeboxSong): Promise<void> {
    await this._townController.sendInteractableCommand(this.id, {
      type: 'JukeboxQueue',
      track: song,
    });
  }

  public async popQueue(): Promise<void> {
    await this._townController.sendInteractableCommand(this.id, {
      type: 'JukeboxPopQueue',
    });
  }

  /**
   * @returns JukeboxAreaModel that represents the current state of this JukeboxAreaController
   */
  public toInteractableAreaModel(): JukeboxAreaModel {
    return this._model;
  }

  /**
   * Applies updates to this Jukebox area controller's model, setting the fields
   * isPlaying, elapsedTimeSec, hostID and votingEnabled from the updatedModel
   *
   * @param updatedModel
   */
  protected _updateFrom(updatedModel: JukeboxAreaModel): void {
    const old = this._model;
    this._model = updatedModel;
    if (old.hostID !== updatedModel.hostID) {
      this.emit('hostChange', updatedModel.hostID);
    }
    if (old.votingEnabled !== updatedModel.votingEnabled) {
      this.emit('votingChange', updatedModel.votingEnabled);
    }
    if (old.voteTally !== updatedModel.voteTally) {
      this.emit('voteTallyChange', updatedModel.voteTally);
    }

    // Every player in town loads the song; proximity decides how loud it is for us,
    // and it is paused while we're out of range or nobody is in the area.
    if (old.songURL !== updatedModel.songURL) {
      // New song (or no song): a new song starts from the beginning
      this._startSong(updatedModel.songURL, 0);
    } else if (updatedModel.songURL && !this._currentSong) {
      // A song is already playing but we have no audio yet (e.g. we just joined the town)
      this._startSong(updatedModel.songURL, updatedModel.elapsedTimeSec);
    } else {
      // Occupancy may have changed: pause/resume and adjust volume to match
      this._updateVolume();
    }

    this.emit('queueChange', this.queue);
  }
}

/**
 * A react hook to retrieve the host of a JukeboxAreaController.
 * If there is currently no host, it will return undefined.
 *
 * This hook will re-render any components that use it when the host changes.
 */
export function useJukeboxHostID(area: JukeboxAreaController): PlayerID | undefined {
  const [hostID, setHostID] = useState(area.hostID);
  useEffect(() => {
    area.addListener('hostChange', setHostID);
    return () => {
      area.removeListener('hostChange', setHostID);
    };
  }, [area]);
  return hostID;
}
/**
 * A react hook to retrieve the value of votingEnabled in JukeboxAreaController.
 * It will return True when voting is enabled and false when voting is turned off.
 *
 * This hook will re-render any components that use it when voting changes.
 */
export function useJukeboxVotingEnabled(area: JukeboxAreaController): boolean {
  const [votingEnabled, setVotingEnabled] = useState(area.votingEnabled);
  useEffect(() => {
    area.addListener('votingChange', setVotingEnabled);
    return () => {
      area.removeListener('votingChange', setVotingEnabled);
    };
  }, [area]);
  return votingEnabled;
}

/**
 * A react hook to retrieve the display name of the jukebox host.
 * Returns undefined when there is no host (public mode), or if the host's
 * player can't be found (e.g. they just disconnected).
 *
 * Re-renders when the host changes, via useJukeboxHostID.
 */
export function useJukeboxHostName(area: JukeboxAreaController): string | undefined {
  // Called for its re-render subscription: the component re-renders on hostChange,
  // which re-runs this hook and re-reads area.hostName with the new host.
  useJukeboxHostID(area);
  return area.hostName;
}
