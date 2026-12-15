// Written with Claude Code (AI-assisted); transcript available on request
import * as agoraTokenModule from 'agora-token';
import dotenv from 'dotenv';
import { logError } from '../Utils';
import IVideoClient from './IVideoClient';

dotenv.config();

// agora-token is a CommonJS package. Under Node's ES module loader (how the server runs), its
// exports are only on `default`; under Jest they are also available by name.
const agoraToken =
  (agoraTokenModule as { default?: typeof agoraTokenModule }).default ?? agoraTokenModule;

/** How long a video token lasts, in seconds. Players get a new one each time they join a town. */
export const VIDEO_TOKEN_TTL_SECONDS = 60 * 60;

/** Returned instead of a token when Agora isn't configured, so towns still work without video */
export const MISSING_VIDEO_TOKEN = 'missing';

/**
 * Issues Agora RTC tokens. Each town is one Agora channel named after the town's ID, and each
 * player joins it with their player ID as their Agora user account.
 */
export default class AgoraVideo implements IVideoClient {
  private static _instance: AgoraVideo;

  private _appID: string;

  private _appCertificate: string;

  private constructor(appID: string, appCertificate: string) {
    this._appID = appID;
    this._appCertificate = appCertificate;
  }

  /**
   * The video client for this server, set up from the AGORA_APP_ID and AGORA_APP_CERTIFICATE
   * environment variables
   */
  public static getInstance(): AgoraVideo {
    if (!AgoraVideo._instance) {
      AgoraVideo._instance = new AgoraVideo(
        process.env.AGORA_APP_ID ?? '',
        process.env.AGORA_APP_CERTIFICATE ?? '',
      );
    }
    return AgoraVideo._instance;
  }

  /**
   * Creates a token that lets one player publish and watch video in their town's channel
   *
   * @param coveyTownID The town, used as the Agora channel name
   * @param clientIdentity The player's ID, used as their Agora user account
   * @returns The token, or MISSING_VIDEO_TOKEN if Agora isn't configured
   */
  async getTokenForTown(coveyTownID: string, clientIdentity: string): Promise<string> {
    if (!this._appID || !this._appCertificate) {
      logError(
        'Agora credentials missing. Video chat will be disabled. Set AGORA_APP_ID and ' +
          'AGORA_APP_CERTIFICATE in the townService .env file (see docs/video-agora.md).',
      );
      return MISSING_VIDEO_TOKEN;
    }
    return agoraToken.RtcTokenBuilder.buildTokenWithUserAccount(
      this._appID,
      this._appCertificate,
      coveyTownID,
      clientIdentity,
      agoraToken.RtcRole.PUBLISHER,
      VIDEO_TOKEN_TTL_SECONDS,
      VIDEO_TOKEN_TTL_SECONDS,
    );
  }
}
