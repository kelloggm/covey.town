<!-- Written with Claude Code (AI-assisted); transcript available on request -->

# Video calls with Agora

Covey.Town's video calls move from Twilio Video to Agora before the Twilio contract ends on Dec 7
(T42, T43). This page lists what the old Twilio video did, what replaces each part, and what was
dropped.

## How video fits into a town

- Each town is one Agora channel, named after the town's ID.
- Each player joins it with their player ID as their Agora user account.
- The town service creates each player's token when they join the town, through `IVideoClient`
  (`townService/src/lib/IVideoClient.ts`), and sends it to the browser as `providerVideoToken`.
- The browser only shows video from nearby players (`usePlayersInVideoCall` in
  `frontend/src/classes/TownController.ts`), the same as before.

## Twilio features and their replacements

| Twilio feature | With Agora |
| --- | --- |
| Access token per player (`TwilioVideo.ts`) | Kept: Agora RTC token per player (`AgoraVideo.ts`) |
| One room per town, joined on entering the town | Kept: one channel per town |
| Camera and microphone | Kept |
| Mute and camera on/off buttons | Kept |
| Screen sharing | Kept |
| Only nearby players' video shown | Kept |
| Viewing-area video in the grid | Kept (not part of Twilio) |
| Disconnect button, and leaving when the town closes | Kept |
| "Reconnecting" notice | Kept, from Agora's connection state |
| Chat, town settings | Kept (they never used Twilio) |
| Camera preview before joining | Kept, simplified |
| Choosing the camera, microphone and speaker | Kept: the Devices button in the call controls (speaker choice needs a browser that supports it, such as Chrome or Edge) |
| Flip camera (mobile) | Kept: front and back cameras are listed in the Devices menu |
| Network-quality bars | Kept: bars on each tile, from Agora's network-quality reports |
| Audio-level meter on each tile | Kept: a meter along the bottom of each tile |
| Virtual backgrounds and blur | Dropped |
| Pinning a participant as the main tile | Dropped |
| Recording start/stop notices | Dropped (the app doesn't record calls) |

Agora's Web SDK supports virtual backgrounds and other layouts too; they weren't carried over in
this migration. Our instructor approved dropping them on Dec 3.

## Setting it up

1. In the [Agora Console](https://console.agora.io/), create a project with authentication set to
   "Secured mode: APP ID + Token". Copy its App ID and Primary Certificate.
2. Add them to the `.env` files. Both files are gitignored; never commit the certificate.

   | File | Setting |
   | --- | --- |
   | `townService/.env` | `AGORA_APP_ID`, `AGORA_APP_CERTIFICATE` |
   | `frontend/.env` | `NEXT_PUBLIC_AGORA_APP_ID` (the same App ID; it isn't secret) |

3. On EC2, add the same lines to the `.env` files in the app's `townService` and `frontend`
   folders, then re-run the "Deploy to EC2" job. The deploy keeps those files, and the frontend
   build reads the App ID, so it has to be set before the build.

Without these settings, towns still work, but video is off and the town shows a notice saying so.

The browser needs a secure page (https, or localhost) to use the camera and microphone.

## Checking it works

Open the town in two browser windows as two players:

- Walk the players next to each other: each sees and hears the other.
- Mute, stop video and share the screen from the bar at the bottom.
- Walk them apart: the other player's tile disappears and they can't be heard.
