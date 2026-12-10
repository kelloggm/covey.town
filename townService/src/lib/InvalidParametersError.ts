export const INVALID_MOVE_MESSAGE = 'Invalid move';
export const INVALID_COMMAND_MESSAGE = 'Invalid command';

export const GAME_FULL_MESSAGE = 'Game is full';
export const GAME_NOT_IN_PROGRESS_MESSAGE = 'Game is not in progress';
export const GAME_OVER_MESSAGE = 'Game is over';
export const GAME_ID_MISSMATCH_MESSAGE = 'Game ID mismatch';

export const GAME_NOT_STARTABLE_MESSAGE = 'Game is not startable';

export const BOARD_POSITION_NOT_EMPTY_MESSAGE = 'Board position is not empty';
export const MOVE_NOT_YOUR_TURN_MESSAGE = 'Not your turn';
export const BOARD_POSITION_NOT_VALID_MESSAGE = 'Board position is not valid';

export const PLAYER_NOT_IN_GAME_MESSAGE = 'Player is not in this game';
export const PLAYER_ALREADY_IN_GAME_MESSAGE = 'Player is already in this game';

export const JUKEBOX_HOST_ALREADY_SET_MESSAGE = 'Jukebox already has a host';
export const JUKEBOX_NOT_OCCUPANT_MESSAGE = 'Player not in Jukebox area';
export const JUKEBOX_NOT_HOST_MESSAGE = 'Player is not host of Jukebox';
export const JUKEBOX_SONG_ALREADY_VOTED_FOR =
  'This song has been voted for already and cannot be voted for again';
export default class InvalidParametersError extends Error {
  public message: string;

  public constructor(message: string) {
    super(message);
    this.message = message;
  }
}
