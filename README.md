# Covey.Town

Covey.Town provides a virtual meeting space where different groups of people can have simultaneous video calls, allowing participants to drift between different conversations, just like in real life.
Covey.Town was built for Northeastern's [Spring 2021 software engineering course](https://neu-se.github.io/CS4530-CS5500-Spring-2021/), and is designed to be reused across semesters.
You can view our reference deployment of the app at [app.covey.town](https://app.covey.town/), and our project showcase ([Fall 2022](https://neu-se.github.io/CS4530-Fall-2022/assignments/project-showcase), [Spring 2022](https://neu-se.github.io/CS4530-Spring-2022/assignments/project-showcase), [Spring 2021](https://neu-se.github.io/CS4530-CS5500-Spring-2021/project-showcase)) highlight select student projects.

![Covey.Town Architecture](docs/covey-town-architecture.png)

The figure above depicts the high-level architecture of Covey.Town.
The frontend client (in the `frontend` directory of this repository) uses the [PhaserJS Game Library](https://phaser.io) to create a 2D game interface, using tilemaps and sprites.
The frontend implements video chat using [Agora's Video SDK for Web](https://docs.agora.io/en/video-calling/overview/product-overview) (`agora-rtc-sdk-ng`). The video interface was originally built on [Twilio's React Starter App](https://github.com/twilio/twilio-video-app-react), which is packaged and reused under the Apache License, 2.0; its media layer has since been rewritten to use Agora.

A backend service (in the `townService` directory) implements the application logic: tracking which "towns" are available to be joined, and the state of each of those towns.

## Running this app locally

Running the application locally entails running both the backend service and a frontend.

### Setting up the backend

To run the app, you will need an Agora account. Agora's free tier includes 10,000 minutes per month, which is more than enough for development.

1. Go to the [Agora Console](https://console.agora.io/) and create an account.
2. Create a new project. When asked for an authentication mode, choose **Secured mode: APP ID + Token**.
3. Open the project's configuration and copy its **App ID** and **Primary Certificate**.
4. To create an Audius API Key go to [Audius Plans](https://api.audius.co/plans) and create an account.
5. Afterwards click **Create API Key** and your API and Bearer token will be available.
4. Create a `.env` file in the `townService` directory (you can copy `townService/.env.example`), setting the values as follows:

| Config Value              | Description                                                 |
| ------------------------- | ----------------------------------------------------------- |
| `AGORA_APP_ID`            | Your Agora project's App ID.                                |
| `AGORA_APP_CERTIFICATE`   | Your Agora project's Primary Certificate. Keep this secret. |
| `AUDIUS_API_KEY`          | Audius API key, used by the Jukebox.                        |
| `AUDIUS_API_BEARER_TOKEN` | Audius API bearer token, used by the Jukebox.               |

The backend uses the certificate to create a short-lived token for each player who joins a town. If either Agora value is missing, towns still load but video will not connect.

### Starting the backend

Once your backend is configured, you can start it by running `npm start` in the `townService` directory (the first time you run it, you will also need to run `npm install`).
The backend will automatically restart if you change any of the files in the `townService/src` directory.

### Configuring the frontend

Create a `.env` file in the `frontend` directory with these lines (if you deploy the towns service somewhere else, use that location instead):

```
NEXT_PUBLIC_TOWNS_SERVICE_URL=http://localhost:8081
NEXT_PUBLIC_AGORA_APP_ID=<the same App ID as above>
```

The App ID is not secret, so it is safe for the browser to see it. Never put the certificate in the frontend.

For ease of debugging, you might also set the environmental variable `NEXT_PUBLIC_TOWN_DEV_MODE=true`. When set to `true`, the frontend will
automatically connect to the town with the friendly name "DEBUG_TOWN" (creating one if needed), and will *not* try to connect to Agora. This is useful if you want to quickly test changes to the frontend (reloading the page and re-acquiring video devices can be much slower than re-loading without video).

### Running the frontend

In the `frontend` directory, run `npm start` (again, you'll need to run `npm install` the very first time). After several moments (or minutes, depending on the speed of your machine), a browser will open with the frontend running locally.
The frontend will automatically re-compile and reload in your browser if you change any files in the `frontend/src` directory.