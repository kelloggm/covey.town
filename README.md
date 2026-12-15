# Covey.Town

Covey.Town provides a virtual meeting space where different groups of people can have simultaneous video calls, allowing participants to drift between different conversations, just like in real life.
Covey.Town was built for Northeastern's [Spring 2021 software engineering course](https://neu-se.github.io/CS4530-CS5500-Spring-2021/), and is designed to be reused across semesters.
You can view our reference deployment of the app at [app.covey.town](https://app.covey.town/), and our project showcase ([Fall 2022](https://neu-se.github.io/CS4530-Fall-2022/assignments/project-showcase), [Spring 2022](https://neu-se.github.io/CS4530-Spring-2022/assignments/project-showcase), [Spring 2021](https://neu-se.github.io/CS4530-CS5500-Spring-2021/project-showcase)) highlight select student projects.

![Covey.Town Architecture](docs/covey-town-architecture.png)

The figure above depicts the high-level architecture of Covey.Town.
The frontend client (in the `frontend` directory of this repository) uses the [PhaserJS Game Library](https://phaser.io) to create a 2D game interface, using tilemaps and sprites.
The frontend implements video chat using [Agora's Video SDK for Web](https://docs.agora.io/en/realtime-media/rtc/reference/supported-platforms) (see `docs/video-agora.md`). Parts of the interface, such as chat, are adapted from [Twilio's React Starter App](https://github.com/twilio/twilio-video-app-react), which is packaged and reused under the Apache License, 2.0.

A backend service (in the `townService` directory) implements the application logic: tracking which "towns" are available to be joined, and the state of each of those towns.

## Running this app locally

Extract the ZIP and open a terminal in the project root. The app uses Node.js 18.18.2 and npm 9.x. If you use nvm, run `nvm install` and `nvm use` from the project root to select the Node version in `.nvmrc`.

### Running the backend

The backend works with its defaults for local file sharing. Create `townService/.env` if you want to change a setting below or enable video calls. [Agora setup](docs/video-agora.md)

| Variable | Description |
| --- | --- |
| `PORT` | Optional. Defaults to `8081`. |
| `S3_BUCKET` | Optional. Uploads use local storage by default. |
| `AGORA_APP_ID` | Required for video. App ID of your secured Agora project. |
| `AGORA_APP_CERTIFICATE` | Required for video. Primary Certificate of that project. |

To install dependencies and start the backend for the first time:

```bash
cd townService
npm ci && npm run serve
```

`npm ci` installs the locked backend dependencies. On later runs, use `npm run serve` by itself. `npm run serve` generates the API routes and spec, then starts the backend. Wait for `Listening on 8081` (or the port you configured) before starting the frontend.

### Running the frontend

Create `frontend/.env` with the backend URL. If you enabled video, also set the matching Agora App ID.

| Variable | Description |
| --- | --- |
| `NEXT_PUBLIC_TOWNS_SERVICE_URL` | Required. Set to `http://localhost:8081` or match your backend port. |
| `NEXT_PUBLIC_AGORA_APP_ID` | Required for video. Use the same App ID as the backend. |

Leave the backend running. Open a second terminal at the project root and select the same Node version.

To install dependencies and start the frontend for the first time:

```bash
cd frontend
npm ci && npm start
```

`npm ci` installs the locked frontend dependencies. On later runs, use `npm start` by itself. `npm start` generates the API client from the backend spec, then starts the frontend development server.

Once the frontend is ready, open the app in your browser. To try file sharing between players, create a town and join it from a second browser session. [http://localhost:3000](http://localhost:3000)

## Running the automated tests

After installing the backend and frontend dependencies, run these commands from
the project root. The commands generate the API files and run the same Jest
suites as GitHub CI. The servers can be stopped.

```bash
(cd townService && npm run prestart && npm test -- --runInBand --testMatch '**/src/**/*.test.ts') &&
(cd frontend && npm run prestart && npm test -- --runInBand)
```

[Find tests by feature and see the live verification results](docs/testing-file-sharing.md#automated-checks)

## Sharing in a town

- **Direct handoff.** Stand within three tiles of another player, select **Send to nearby player**, and choose a file or link. The recipient can accept or decline.
- **Bulletin boards.** Walk up to a board and press **Space**. Create a post with a title and a file or HTTP(S) link. Board visitors can preview supported images and PDFs, download files, and open links.
- **Floor drops.** Select **Drop a file here**, choose a file or link, and optionally add a short label. Nearby players can collect it with **Space** or **Pick up**, then use **My files** to download the file or open the link. The owner can remove a drop with **Delete drop**.

[Repeatable feature checks](docs/testing-file-sharing.md)
