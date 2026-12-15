// AI-assistance disclaimer: Bulletin-board additions developed with OpenAI Codex assistance.
// AI disclosure: parts of this file (file offer handling) were written with the help of Claude
// (Anthropic). Claude transcripts can be provided if necessary.
export type TownJoinResponse = {
  /** Unique ID that represents this player * */
  userID: string;
  /** Secret token that this player should use to authenticate
   * in future requests to this service * */
  sessionToken: string;
  /** Secret token that this player should use to authenticate
   * in future requests to the video service * */
  providerVideoToken: string;
  /** List of players currently in this town * */
  currentPlayers: Player[];
  /** Friendly name of this town * */
  friendlyName: string;
  /** Is this a private town? * */
  isPubliclyListed: boolean;
  /** Current state of interactables in this town */
  interactables: TypedInteractable[];
  /** Files currently lying on the ground in this town, so late joiners can see them */
  droppedFiles?: DroppedItem[];
}

export type InteractableType =
  | 'BulletinBoardArea'
  | 'ConversationArea'
  | 'ViewingArea'
  | 'TicTacToeArea'
  | 'ConnectFourArea';
export interface Interactable {
  type: InteractableType;
  id: InteractableID;
  occupants: PlayerID[];
}

export type TownSettingsUpdate = {
  friendlyName?: string;
  isPubliclyListed?: boolean;
}

export type Direction = 'front' | 'back' | 'left' | 'right';

export type PlayerID = string;
export interface Player {
  id: PlayerID;
  userName: string;
  location: PlayerLocation;
};

export type XY = { x: number, y: number };

export interface PlayerLocation {
  /* The CENTER x coordinate of this player's location */
  x: number;
  /* The CENTER y coordinate of this player's location */
  y: number;
  /** @enum {string} */
  rotation: Direction;
  moving: boolean;
  interactableID?: string;
};
export type ChatMessage = {
  author: string;
  sid: string;
  body: string;
  dateCreated: Date;
  interactableID?: string;
};

// Written with Claude Code (AI-assisted); transcript available on request
/** Identifies a file held by the town's FileStore. */
export type FileID = string;

/** A file that a player uploaded to share with others in the same town */
export interface SharedFile {
  /** Identifies the stored file within its town. */
  id: FileID;
  /** The uploader's file name, with path and control characters removed */
  fileName: string;
  /** The MIME type, after the server has checked it against the file's contents */
  mimeType: string;
  /** Size in bytes */
  size: number;
  /** Player who originally uploaded the file. */
  uploaderID: PlayerID;
  /** Epoch milliseconds */
  createdAt: number;
}

/** Content supplied when creating a post. File metadata comes from the server. */
export type BulletinPostContent =
  | { type: 'file'; fileID: FileID }
  | { type: 'link'; url: string };

export interface BulletinPost {
  /** Identifier used to remove the post from its board. */
  id: string;
  /** Title displayed at the top of the post. */
  title: string;
  /** Player authorized to delete the post. */
  authorID: PlayerID;
  /** Display name of the post author at creation. */
  authorName: string;
  /** Server-assigned epoch milliseconds */
  createdAt: number;
  /** Optional caption accompanying an attachment or link. */
  body?: string;
  /** File or HTTP(S) link attached to the published post. */
  content: { type: 'file'; file: SharedFile } | { type: 'link'; url: string };
}

export interface BulletinBoardArea extends Interactable {
  /** Discriminant identifying a bulletin board in the town model. */
  type: 'BulletinBoardArea';
  /** Newest first, including posts created before the player joined */
  posts: BulletinPost[];
}

export interface CreateBulletinPostCommand {
  /** Discriminant for the command that publishes a post. */
  type: 'CreateBulletinPost';
  /** Title to publish, subject to the board title limit. */
  title: string;
  /** Attachment or HTTP(S) link to publish. */
  content: BulletinPostContent;
  /** Optional caption shown below the post title. */
  body?: string;
}

export interface DeleteBulletinPostCommand {
  /** Discriminant for the command that removes a post. */
  type: 'DeleteBulletinPost';
  /** Identifies the post to remove from this board. */
  postID: string;
}

export interface ConversationArea extends Interactable {
  topic?: string;
};
export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
};

export interface ViewingArea extends Interactable {
  video?: string;
  isPlaying: boolean;
  elapsedTimeSec: number;
}

export type GameStatus = 'IN_PROGRESS' | 'WAITING_TO_START' | 'OVER' | 'WAITING_FOR_PLAYERS';
/**
 * Base type for the state of a game
 */
export interface GameState {
  status: GameStatus;
} 

/**
 * Type for the state of a game that can be won
 */
export interface WinnableGameState extends GameState {
  winner?: PlayerID;
}
/**
 * Base type for a move in a game. Implementers should also extend MoveType
 * @see MoveType
 */
export interface GameMove<MoveType> {
  playerID: PlayerID;
  gameID: GameInstanceID;
  move: MoveType;
}

export type TicTacToeGridPosition = 0 | 1 | 2;

/**
 * Type for a move in TicTacToe
 */
export interface TicTacToeMove {
  gamePiece: 'X' | 'O';
  row: TicTacToeGridPosition;
  col: TicTacToeGridPosition;
}

/**
 * Type for the state of a TicTacToe game
 * The state of the game is represented as a list of moves, and the playerIDs of the players (x and o)
 * The first player to join the game is x, the second is o
 */
export interface TicTacToeGameState extends WinnableGameState {
  moves: ReadonlyArray<TicTacToeMove>;
  x?: PlayerID;
  o?: PlayerID;
}

/**
 * Type for the state of a ConnectFour game.
 * The state of the game is represented as a list of moves, and the playerIDs of the players (red and yellow)
 */
export interface ConnectFourGameState extends WinnableGameState {
  // The moves in this game
  moves: ReadonlyArray<ConnectFourMove>;
  // The playerID of the red player, if any
  red?: PlayerID;
  // The playerID of the yellow player, if any
  yellow?: PlayerID;
  // Whether the red player is ready to start the game
  redReady?: boolean;
  // Whether the yellow player is ready to start the game
  yellowReady?: boolean;
  // The color of the player who will make the first move
  firstPlayer: ConnectFourColor;
}

/**
 * Type for a move in ConnectFour
 * Columns are numbered 0-6, with 0 being the leftmost column
 * Rows are numbered 0-5, with 0 being the top row
 */
export interface ConnectFourMove {
  gamePiece: ConnectFourColor;
  col: ConnectFourColIndex;
  row: ConnectFourRowIndex;
}

/**
 * Row indices in ConnectFour start at the top of the board and go down
 */
export type ConnectFourRowIndex = 0 | 1 | 2 | 3 | 4 | 5;
/**
 * Column indices in ConnectFour start at the left of the board and go right
 */
export type ConnectFourColIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type ConnectFourColor = 'Red' | 'Yellow';

export type InteractableID = string;
export type GameInstanceID = string;

/**
 * Type for the result of a game
 */
export interface GameResult {
  gameID: GameInstanceID;
  scores: { [playerName: string]: number };
}

/**
 * Base type for an *instance* of a game. An instance of a game
 * consists of the present state of the game (which can change over time),
 * the players in the game, and the result of the game
 * @see GameState
 */
export interface GameInstance<T extends GameState> {
  state: T;
  id: GameInstanceID;
  players: PlayerID[];
  result?: GameResult;
}

/**
 * Base type for an area that can host a game
 * @see GameInstance
 */
export interface GameArea<T extends GameState> extends Interactable {
  game: GameInstance<T> | undefined;
  history: GameResult[];
}

export type CommandID = string;

/**
 * Base type for a command that can be sent to an interactable.
 * This type is used only by the client/server interface, which decorates
 * an @see InteractableCommand with a commandID and interactableID
 */
interface InteractableCommandBase {
  /**
   * A unique ID for this command. This ID is used to match a command against a response
   */
  commandID: CommandID;
  /**
   * The ID of the interactable that this command is being sent to
   */
  interactableID: InteractableID;
  /**
   * The type of this command
   */
  type: string;
}

export type InteractableCommand =
  | CreateBulletinPostCommand
  | DeleteBulletinPostCommand
  | ViewingAreaUpdateCommand
  | JoinGameCommand
  | GameMoveCommand<TicTacToeMove>
  | GameMoveCommand<ConnectFourMove>
  | StartGameCommand
  | LeaveGameCommand;
export interface ViewingAreaUpdateCommand  {
  type: 'ViewingAreaUpdate';
  update: ViewingArea;
}
export interface JoinGameCommand {
  type: 'JoinGame';
}
export interface LeaveGameCommand {
  type: 'LeaveGame';
  gameID: GameInstanceID;
}
export interface StartGameCommand {
  type: 'StartGame';
  gameID: GameInstanceID;
}
export interface GameMoveCommand<MoveType> {
  type: 'GameMove';
  gameID: GameInstanceID;
  move: MoveType;
}
export type InteractableCommandReturnType<CommandType extends InteractableCommand> = 
  CommandType extends CreateBulletinPostCommand | DeleteBulletinPostCommand ? undefined :
  CommandType extends JoinGameCommand ? { gameID: string}:
  CommandType extends ViewingAreaUpdateCommand ? undefined :
  CommandType extends GameMoveCommand<TicTacToeMove> ? undefined :
  CommandType extends LeaveGameCommand ? undefined :
  never;

export type InteractableCommandResponse<MessageType> = {
  commandID: CommandID;
  interactableID: InteractableID;
  error?: string;
  payload?: InteractableCommandResponseMap[MessageType];
}

export type FileOfferID = string;

/** The lifecycle state of a file offer. Only `pending` can transition; all others are final. */
export type FileOfferStatus = 'pending' | 'accepted' | 'declined' | 'expired' | 'canceled';

export interface FileOffer {
  /** Identifier used to respond to or cancel this offer. */
  id: FileOfferID;
  /** Player who initiated the offer. */
  senderID: PlayerID;
  /** Player allowed to accept or decline the offer. */
  recipientID: PlayerID;
  /** Display name of the offered file or link. */
  fileName: string;
  /** Set when the offer shares a stored file; name, type and size then come from the FileStore */
  fileID?: FileID;
  /** Media type when the offer includes a stored file. */
  mimeType?: string;
  /** Size in bytes when the offer includes a stored file. */
  size?: number;
  /** Set when the offer shares a web link; always starts with http:// or https:// */
  link?: string;
  /** Most recent state of the offer. */
  status: FileOfferStatus;
  /** Epoch milliseconds */
  createdAt: number;
  /** Epoch milliseconds after which a still-pending offer becomes expired */
  expiresAt: number;
}

export type CreateFileOfferRequest = {
  recipientID: PlayerID;
  fileName: string;
  fileID?: FileID;
  mimeType?: string;
  size?: number;
  link?: string;
};
export type RespondToFileOfferRequest = { offerID: FileOfferID; response: 'accepted' | 'declined' };
export type CancelFileOfferRequest = { offerID: FileOfferID };

/** Acknowledgement sent back to the requesting client only */
export type FileOfferAck = { isOK: true; offer: FileOffer } | { isOK: false; error: string };

export type DroppedFileID = string;

/** Location and ownership of an item dropped on the town map. */
export interface DropLocation {
  /** Unique identifier for this drop. */
  id: DroppedFileID;
  /** Optional short label shown on the map and in the drop list. */
  label?: string;
  /** Player who placed the drop. */
  ownerID: PlayerID;
  /** Display name of the player who placed the drop. */
  ownerName: string;
  /** Horizontal world coordinate where the item was dropped. */
  x: number;
  /** Vertical world coordinate where the item was dropped. */
  y: number;
  /** Epoch milliseconds when the item was placed. */
  droppedAt: number;
}

/** A stored file lying on the ground. */
export interface DroppedFile extends DropLocation {
  /** Identifies the stored file this drop holds. */
  fileID: FileID;
  /** Original file name used for downloads. */
  fileName: string;
  /** Media type of the stored file. */
  mimeType: string;
  /** File size in bytes. */
  size: number;
}

/** An HTTP(S) link lying on the ground. */
export interface DroppedLink extends DropLocation {
  /** Validated destination URL. */
  link: string;
}

export type DroppedItem = DroppedFile | DroppedLink;
export type DropFileRequest =
  | { fileID: FileID; label?: string }
  | { link: string; label?: string };
export type PickUpFileRequest = { dropID: DroppedFileID };
/** Identifies a drop the owner wants to remove. */
export type DeleteDropRequest = { dropID: DroppedFileID };
export type DeleteDropAck = { isOK: true } | { isOK: false; error: string };

/**
 * Why a file left the ground: someone picked it up, or its stored file no longer exists (for
 * example, the town's files were cleared)
 */
export type FileDropRemoval = {
  dropID: DroppedFileID;
  reason: 'picked_up' | 'deleted' | 'unavailable';
  /** Set when reason is `picked_up` */
  pickedUpByID?: PlayerID;
  pickedUpByName?: string;
};

export type DropFileAck = { isOK: true; drop: DroppedItem } | { isOK: false; error: string };
/** On success, `file` is the file that is now in the requesting player's file storage */
export type PickUpFileAck =
  | { isOK: true; drop: DroppedFile; file: SharedFile }
  | { isOK: true; drop: DroppedLink }
  | { isOK: false; error: string };

export interface ServerToClientEvents {
  playerMoved: (movedPlayer: Player) => void;
  playerDisconnect: (disconnectedPlayer: Player) => void;
  playerJoined: (newPlayer: Player) => void;
  initialize: (initialData: TownJoinResponse) => void;
  townSettingsUpdated: (update: TownSettingsUpdate) => void;
  townClosing: () => void;
  chatMessage: (message: ChatMessage) => void;
  interactableUpdate: (interactable: Interactable) => void;
  commandResponse: (response: InteractableCommandResponse) => void;
  /** Sent only to the recipient of a new offer */
  fileOfferReceived: (offer: FileOffer) => void;
  /** Sent to both the sender and the recipient whenever an offer leaves `pending` */
  fileOfferUpdated: (offer: FileOffer) => void;
  /** Sent to the whole town when a player drops a file */
  fileDropped: (drop: DroppedItem) => void;
  /** Sent to the whole town when a dropped file is picked up or can no longer be picked up */
  fileDropRemoved: (removal: FileDropRemoval) => void;
}

export interface ClientToServerEvents {
  chatMessage: (message: ChatMessage) => void;
  playerMovement: (movementData: PlayerLocation) => void;
  interactableUpdate: (update: Interactable) => void;
  interactableCommand: (command: InteractableCommand & InteractableCommandBase) => void;
  /** Creates an offer for a nearby recipient. */
  createFileOffer: (request: CreateFileOfferRequest, ack: (result: FileOfferAck) => void) => void;
  /** Accepts or declines a pending offer as its recipient. */
  respondToFileOffer: (
    request: RespondToFileOfferRequest,
    ack: (result: FileOfferAck) => void,
  ) => void;
  /** Cancels a pending offer as its sender. */
  cancelFileOffer: (request: CancelFileOfferRequest, ack: (result: FileOfferAck) => void) => void;
  /** Places a file or link at the player's current location. */
  dropFile: (request: DropFileRequest, ack: (result: DropFileAck) => void) => void;
  /** Collects an item when the player is within pickup range. */
  pickUpFile: (request: PickUpFileRequest, ack: (result: PickUpFileAck) => void) => void;
  /** Removes one of the requesting player's own drops. */
  deleteDrop: (request: DeleteDropRequest, ack: (result: DeleteDropAck) => void) => void;
}
