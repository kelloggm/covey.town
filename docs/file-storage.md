<!-- Written with Claude Code (AI-assisted); transcript available on request -->

# File storage

How the town service stores the files players share through offers (US1), the bulletin board (US2)
and floor drops (US3), which endpoints handle them, and the limits that apply (T35).

## Where files are stored

`townService/src/Server.ts` picks the storage when the server starts:

| Setting | Storage | Used for |
| --- | --- | --- |
| `S3_BUCKET` is set | `S3FileStorage`: objects in that bucket, keyed `<townID>/<fileID>` | EC2 |
| `S3_BUCKET` is not set | `LocalFileStorage`: files in the system temp folder, under `covey-town-files/<townID>/<fileID>` | Local development and tests |

S3 reads its region and credentials from the standard AWS environment variables (`AWS_REGION`,
`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`). Keep them in `townService/.env` or on the server,
never in the repo. The bucket also has a rule that deletes any object older than 1 day, in case a
file is ever missed.

`FileStore` (`townService/src/lib/FileStore.ts`) sits in front of both. It keeps each file's name,
type, size and uploader in memory, checks uploads, and enforces the per-town limit. Like the rest of
a town, this record goes away when the town closes.

## Endpoints

All four are in `townService/src/town/TownsController.ts`. The first three need the player's
session token in the `X-Session-Token` header.

| Endpoint | What it does |
| --- | --- |
| `POST /towns/{townID}/files` | Uploads one file, sent as multipart form data in a field named `file`. Returns the file's ID, name, type and size. |
| `GET /towns/{townID}/files/{fileID}` | Returns a download link for a file the player is allowed to download. |
| `GET /towns/{townID}/files/{fileID}/preview` | Streams an image or PDF so the bulletin board can show it inline. Other types are refused. |
| `GET /towns/{townID}/files/{fileID}/content?expires=…&signature=…` | Sends a file for a download link when files are stored locally. The signed link replaces the session token. |

A player may download a file if they uploaded it, it's posted on a bulletin board, they picked it up
from the floor, or they accepted it in an offer (`Town.canPlayerDownloadFile`).

## How an upload is checked and stored

1. multer writes the upload to a temporary file in `covey-town-uploads` in the system temp folder,
   and stops as soon as it goes over the size limit. Uploads are never held whole in memory.
2. `FileStore.saveFile` refuses the upload if it would take the town over its storage limit, then
   checks the file (below) and streams it to S3 or the local folder.
3. The temporary file is deleted however the request ends: stored, rejected, or refused before it
   was checked.

Every upload is checked three ways, and any mismatch is rejected:

- The file extension must be an allowed type.
- The type the browser reports must match the extension.
- The contents must match the type: the file signature for images and PDFs, valid UTF-8 with no NUL
  bytes for TXT, and the expected Office package structure for DOCX and XLSX. Office files with
  macros, renamed ZIPs and corrupt archives are rejected.

File names are cleaned before they're stored: any folder part and control characters are removed,
and long names are shortened to 255 characters, keeping the extension. Downloads are sent as
attachments with `X-Content-Type-Options: nosniff`, so the browser saves a file instead of running
it.

## Limits and settings

| Setting | Value | Defined in |
| --- | --- | --- |
| Largest file | 10 MB | `MAX_FILE_SIZE_BYTES`, `lib/FileValidation.ts` |
| Longest file name | 255 characters | `MAX_FILE_NAME_LENGTH`, `lib/FileValidation.ts` |
| Storage per town | 100 MB | `MAX_TOWN_STORAGE_BYTES`, `lib/FileStore.ts` |
| Download link lifetime | 5 minutes | `DOWNLOAD_URL_TTL_SECONDS`, `lib/IFileStorage.ts` |
| Unused upload deleted after | 5 minutes | `UNUSED_UPLOAD_TTL_MS`, `town/Town.ts` |
| Shared file deleted after handoff | 30 minutes | `HANDED_OFF_FILE_TTL_MS`, `town/Town.ts` |
| Allowed types | PNG, JPEG, GIF, PDF, TXT, DOCX, XLSX | `allowedFileTypes`, `lib/FileValidation.ts` |

The 10 MB and 100 MB limits were kept after the load test (T28e). See `docs/upload-load-test.md`.

## When files are deleted

- **Unused uploads:** each upload starts a 5-minute timer (`Town.trackUpload`). Creating an offer,
  a drop or a post with the file cancels it (`Town.claimUpload`), and from then on that feature
  decides when the file is deleted.
- **Offers** delete their file when declined, expired or canceled.
- **Handed-off files:** once an offer is accepted or a drop is picked up, the file is kept for 30
  minutes so the recipient can download it, then deleted. Accepting or picking up the same file
  again restarts the countdown, and a file another offer is still waiting on is kept. Asking for it
  afterwards says "This file is no longer available".
- **Posts** delete their file when the author deletes the post. Drops still on the ground keep
  their file. Deleting a drop removes it immediately from the map and schedules
  file cleanup with the same 30-minute window used after pickup.
- **Freeing space:** deleting a file gives its space back to the town's 100 MB.
- **Town closes:** `TownsStore.deleteTown` deletes all of the town's files
  (`FileStore.deleteTownFiles`).
