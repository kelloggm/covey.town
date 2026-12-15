<!-- AI-assistance disclaimer: Developed with OpenAI Codex assistance. -->

This document covers the team's direct handoff, bulletin-board, and floor-drop
features. The original Covey.Town architecture is documented in
[architecture.md](architecture.md).

# Team File-Sharing Architecture

File contents travel through REST endpoints and the storage adapter. Socket.IO
carries offers, board commands, drops, and their updates. A successful upload
returns a `SharedFile` ID before the player creates an offer, board post, or drop.
Links in offers and board posts use HTTP(S) URLs and do not upload file contents.

### Components and ownership

| Component | Responsibility |
| --- | --- |
| `TownsController` | Authenticate file REST requests, accept multipart uploads, authorize downloads/previews, and stream preview responses. |
| `Town` | Bind socket commands to the authenticated player, own sharing managers and boards, and track unused uploads. |
| `FileOfferManager` | Validate nearby recipients and ownership, manage offer transitions, and record accepted-file access. |
| `BulletinBoardArea` | Own one board's posts, enforce proximity and author deletion, claim attachments, and emit board updates. |
| `FileDropManager` / `DropTileValidation` | Own floor drops and pickup permissions, enforce proximity and limits, and reject blocked map locations. |
| `FileStore` / `FileContents` | Validate file metadata/contents, reserve per-town storage during concurrent uploads, and track stored files. |
| `IFileStorage` | Define storage operations implemented by `S3FileStorage` and `LocalFileStorage`. |
| Frontend `TownController` | Upload files with progress, request downloads/previews, send sharing commands, and maintain offer/drop state from socket events. |
| `BulletinBoardAreaController` | Maintain a board's post snapshot and notify React through `postsChange`. |
| `BulletinBoard`, `BulletinBoardPanel`, `BulletinBoardPost` | Connect map proximity/Space interaction to post creation, previews, downloads, and deletion. |
| `IncomingFileOfferPopup` and SocialSidebar sharing UI | Present offers, responses, file sending, and stored-file controls. |
| `TownGameScene` | Render floor drops and handle nearby Space-key pickup. |

The contracts live in `shared/types/CoveyTownSocket.d.ts`, including `SharedFile`,
`FileOffer`, `DroppedFile`, `BulletinPost`, and their request/acknowledgement types.

### File REST API

All paths below are relative to `/towns`.

| Endpoint | Request and response |
| --- | --- |
| `POST /{townID}/files` | Multipart field `file` plus `X-Session-Token`. Returns verified `SharedFile` metadata. |
| `GET /{townID}/files/{fileID}` | Requires `X-Session-Token` and file access. Returns a download URL valid for five minutes. |
| `GET /{townID}/files/{fileID}/preview` | Requires the same authorization. Streams supported image/PDF bytes with an inline disposition and private, no-store caching. |
| `GET /{townID}/files/{fileID}/content` | Local-storage download target, validated using the expiry/signature in the URL. S3 downloads instead go directly to S3. |

Uploads are written to temporary disk files by multer and removed after request
handling, including failures. Server validation enforces the 10 MiB limit,
allowed extensions, reported MIME type, and actual format. `FileStore` reserves
bytes before asynchronous validation/storage to enforce its 100 MiB town budget.

### Sharing socket protocol

| Client request | Server response or broadcast |
| --- | --- |
| `createFileOffer` | Acknowledgement to sender; `fileOfferReceived` to recipient. |
| `respondToFileOffer` / `cancelFileOffer` | Acknowledgement and `fileOfferUpdated` to sender and recipient. |
| `interactableCommand` with `CreateBulletinPost` or `DeleteBulletinPost` | `commandResponse` plus town-wide `interactableUpdate` containing the board model. |
| `dropFile` | Acknowledgement and town-wide `fileDropped` for a file or link. |
| `pickUpFile` | Acknowledgement containing the collected file or link and town-wide `fileDropRemoved`. |
| `deleteDrop` | Owner-only removal, with an acknowledgement and town-wide `fileDropRemoved`. |

Request acknowledgements report success or an error. The server resolves the
player from the socket/session and checks permissions independently of UI controls.
New players receive board models and current dropped files in their initial
snapshot. The frontend converts wire events into controller events such as
`incomingFileOffersChanged`, `fileDropsChanged`, and `postsChange`.

### Direct handoff

```mermaid
sequenceDiagram
    participant S as Sender TownController
    participant API as TownsController
    participant Store as FileStore and storage
    participant T as Town and FileOfferManager
    participant R as Recipient UI
    S->>API: POST file with session token
    API->>Store: Validate and store file
    API-->>S: SharedFile
    S->>T: createFileOffer with fileID
    T->>T: Validate ownership and proximity, claim upload
    T-->>S: Acknowledge offer
    T-->>R: fileOfferReceived
    R->>T: respondToFileOffer
    T-->>S: fileOfferUpdated
    T-->>R: fileOfferUpdated
    opt Recipient accepts file
        R->>API: Request authorized download URL
        API-->>R: Signed URL
        R->>Store: Download contents
    end
```

A link offer supplies a URL and skips the upload. Offers expire after 60 seconds
and can be declined or canceled, including when proximity or connection is lost.
The manager removes an unaccepted file once no pending or accepted offer needs it.
An accepted file remains available for authorized download.

### Bulletin boards

```mermaid
sequenceDiagram
    participant P as Board panel
    participant API as TownsController
    participant Store as FileStore and storage
    participant B as Town and BulletinBoardArea
    participant V as Other viewers
    P->>API: Upload attachment
    API->>Store: Validate and store
    API-->>P: SharedFile
    P->>B: interactableCommand CreateBulletinPost
    B->>B: Check proximity, title, capacity, attachment ownership
    B->>B: Claim attachment and save post
    B-->>P: commandResponse and interactableUpdate
    B-->>V: interactableUpdate
    P->>API: Authorized preview or download request
    API->>Store: Read preview or sign download
    API-->>P: Inline preview stream or download URL
    P->>B: interactableCommand DeleteBulletinPost
    B->>Store: Delete attachment
    B-->>P: commandResponse and interactableUpdate
    B-->>V: interactableUpdate
```

Each named Tiled board has an independent controller and post list. A player
opens it with Space while overlapping its map interaction area. Leaving the area
ends the interaction. The server enforces a title of 1–80 characters, a 25-post
limit, file or HTTP(S) link content, and author-only deletion. Links skip upload.
The UI also supports an optional caption. Image/PDF preview requests are
authorized through the town service, even when the bytes are stored in S3.

### Floor drops

```mermaid
sequenceDiagram
    participant O as Owner TownController
    participant API as TownsController
    participant Store as FileStore and storage
    participant D as Town and FileDropManager
    participant P as Nearby player
    O->>API: Upload file
    API->>Store: Validate and store
    API-->>O: SharedFile
    O->>D: dropFile with fileID
    D->>D: Validate ownership, location, and drop limits
    D->>D: Claim upload and create drop
    D-->>O: Acknowledge and fileDropped
    D-->>P: fileDropped
    P->>D: pickUpFile with dropID
    D->>D: Check distance, remove drop, record pickup access
    D-->>P: Acknowledge pickup and fileDropRemoved
    D-->>O: fileDropRemoved
    P->>API: Request authorized download URL
    API-->>P: Signed URL
    P->>Store: Download contents
```

A drop request carries a stored file ID or an HTTP(S) URL, plus an optional
40-character label. Links use the same location and count limits as files and skip
the storage adapter. The server validates walkable map positions and excludes
interactable areas. A player must be within one 32-pixel tile to pick up a drop.
There may be at most three active drops per player and 50 per town.

The server removes a drop synchronously before broadcasting the result. A racing
pickup or deletion then sees the missing drop. Space-key failures use the same
error toast as sidebar pickup. The drop owner can delete their own drop from the
sidebar. Collected links open in a separate tab from **My files**. File pickup
records the recipient's download access. Active drops survive owner disconnect.

### Storage and cleanup boundaries

`S3_BUCKET` selects S3 at startup; otherwise the server uses local storage.
S3 object keys are `<townID>/<fileID>`. File metadata, towns, posts, offers, drop
records, and upload timers are held in memory. Restarting the process loses those
records without automatically removing existing S3 objects.

Every upload starts a five-minute unused-upload timer. Creating a valid offer,
post, or drop calls `Town.claimUpload` to cancel that timer. Board deletion
removes its attachment. Explicit town deletion calls `FileStore.deleteTownFiles`;
closing a browser or leaving a town is a player disconnect, not town deletion.
Deletion failures are logged by the callers. Collected files expire after 30 minutes.
Deleting a floor drop schedules the same cleanup window to preserve prior recipients’ access.

The planned one-day fallback expiration is an S3 bucket lifecycle configuration.
The application does not create that rule. Its presence must be verified in AWS.
Download-link expiry is separate from object deletion. See
[file-storage.md](file-storage.md) for storage setup and
[upload-load-test.md](upload-load-test.md) for scaling checks.
