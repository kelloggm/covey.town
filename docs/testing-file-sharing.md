# File-sharing acceptance checks

## Setup

Follow the [local setup instructions](../README.md#running-this-app-locally).
Create a private town and join by Town ID from a second browser session with a
different name. Prepare a
small TXT file, PNG, PDF, and an HTTPS URL. Record the commit, OS, browser,
storage backend, and result for each test. On the deployed demo, repeat image
and PDF previews with S3 storage.

## Direct handoff

1. Stand two players within three tiles. Send a file using **Send to nearby
   player**. Only the intended recipient should get the popup. Accept it and
   compare the downloaded file with the original. The sender should see the
   acceptance.
2. Repeat with a link and confirm that it opens separately. Repeat with **Decline**,
   then wait 60 seconds on a fresh offer to check expiration.
3. Try simultaneous offers between the same pair, walk out of range with a
   pending offer, then repeat with a disconnect. Verify each rejection or
   cancellation reaches the appropriate players.

## Bulletin boards

1. Walk in front of a board and press **Space** in two sessions. Publish a titled
   PNG post. Confirm that the second player sees it, the image renders, and the
   download matches the original.
2. Repeat with a PDF. Click **Preview PDF** and verify that document content
   renders. Add a link post and check it opens separately. Visit another board
   to verify it maintains its own posts.
3. Verify a visitor cannot delete the author's post. Delete it from the author's
   session and confirm both views update. Check that the UI rejects unsupported
   links, empty titles, and unsupported files. Walk away and verify the board
   closes.

## Floor drops

1. On walkable floor outside an interactable area, drop a file with a custom
   label. Check the label and owner in a second session. Walk near the drop and
   check that **[Space] Pick up** appears alongside the owner.
2. Have the second player pick it up with **Space**. Check that the icon is gone
   for both players. Download from **My files** and verify the bytes and
   original town connection.
3. Drop an HTTPS link with a label. Have another player collect it using
   **Pick up**. Open it from **My files** and check that the destination opens in
   a different tab. Verify a `file:` URL is rejected.
4. Place another drop. Confirm **Delete drop** appears only for the owner. Delete
   it and verify that all clients remove the icon without adding a collected
   item. Repeat for a drop picked up before the owner's deletion can complete.
5. Try a fourth drop as the same player, a drop inside an interactable area,
   and pickup from outside one tile. Disconnect the owner and verify that an
   active drop remains available to a nearby player.
6. For the pickup race, use two pickers at the same drop. To reproduce it
   reliably in an automated browser, delay the removal notification to one
   picker while forwarding their request and server acknowledgement. After the
   first player collects the item, press **Space** in the delayed client. Expect
   “That file is no longer on the ground,” an empty inventory for that client,
   and removal of its stale icon when the delayed notification arrives.

## Automated checks

Start with the [README test commands](../README.md#running-the-automated-tests).
The suites below are the main entry points for reviewing team-added coverage.

| Area | Backend | Frontend |
| --- | --- | --- |
| Direct handoff | [Offer lifecycle](../townService/src/town/FileOfferManager.test.ts) | [Recipient popup](../frontend/src/components/FileSharing/IncomingFileOfferPopup.test.tsx), [sender controls](../frontend/src/components/SocialSidebar/FileSenderPanel.test.tsx) |
| Bulletin boards | [Posts and permissions](../townService/src/town/BulletinBoardArea.test.ts) | [Board state](../frontend/src/classes/interactable/BulletinBoardAreaController.test.ts), [board panel](../frontend/src/components/Town/interactables/BulletinBoardPanel.test.tsx) |
| Floor drops | [Placement, pickup, and deletion](../townService/src/town/FileDropManager.test.ts) | [Phaser interaction](../frontend/src/components/Town/TownGameScene.fileDrops.test.ts) |
| Shared file storage | [File validation](../townService/src/lib/FileValidation.test.ts), [storage](../townService/src/lib/FileStore.test.ts), [REST endpoints](../townService/src/town/TownsController.test.ts) | [Upload, download, and socket requests](../frontend/src/classes/TownController.test.ts) |
| Integration and video | [Town socket integration](../townService/src/town/Town.test.ts), [Agora tokens](../townService/src/lib/AgoraVideo.test.ts) | [Agora connection and device controls](../frontend/src/components/VideoCall/Agora/AgoraVideoProvider.test.tsx) |

Run `npm run lint` from the repo root after installing dependencies in all three
packages. To run the socket smoke and mixed-load checks, start the local backend
and run the following from the project root.

```sh
cd townService
node scripts/offerSmokeTest.mjs --with-expiry
node scripts/uploadLoadTest.mjs --mixed --clients 25 --per-town 25 --size-mb 1
```

The test scripts use private local towns. The manual browser checks exercise
real rendering, browser navigation, and downloads in addition to the Jest
assertions.

## Recorded live checks

These checks ran on [coveytownteam3.com](https://coveytownteam3.com/) on December 9,
2026 (Eastern time). Each manual EC2 rollout rebuilt the merged commit, restarted
both services, and passed the backend and frontend HTTP health checks.

| Commit | Check | Result |
| --- | --- | --- |
| `fa9e3b1` (PR #36) | Direct file handoff in Chrome | A second player accepted the offer and downloaded the original file. The sender saw the acceptance. |
| `fa9e3b1` | Floor-drop labels and owner deletion in Chrome | Both players saw the custom label. Only the owner saw **Delete drop**. Deletion removed the drop from both views. |
| `fa9e3b1` | Floor-drop file and link pickup in Chrome | The file download matched the upload and kept the town tab connected. The link opened in a separate tab. The form rejected a `file:` URL. |
| `fa9e3b1` | Competing floor-drop pickups in Chrome | With the removal notification delayed for one player, only the first pickup succeeded. The second player pressed **Space**, saw the server error, and received no item. The icon cleared when the notification arrived. |
| `fa9e3b1` | Bulletin-board image post in Chrome | The author created the post, verified that the image rendered and downloaded correctly, then deleted the post. |
| `e235a4b` (PR #37) | Public HTTPS response and offer smoke test on EC2 | The site returned HTTP 200. `node scripts/offerSmokeTest.mjs` passed 49 checks. The optional 60-second expiry case was skipped. |
| `e235a4b` | Bulletin-board PDF preview in live Chrome | The uploaded PDF rendered inline, the downloaded bytes matched, and the test post was deleted. |
| `e235a4b` | Direct-offer expiry on the live site | Manually confirmed that an unanswered file offer expires after 60 seconds. |
