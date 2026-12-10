import dotenv from 'dotenv';
import agoraToken from 'agora-token';
import { logError } from '../Utils';
import IVideoClient from './IVideoClient';

// agora-token is CommonJS, so Node's ESM loader can't see its named exports; destructure the default instead
// eslint-disable-next-line @typescript-eslint/naming-convention
const { RtcTokenBuilder, RtcRole } = agoraToken;

dotenv.config();

// 1 hour: each client will time out after 1 hour of video and need to refresh
const MAX_ALLOWED_SESSION_DURATION = 3600;
declare global {
  interface Error {
    code: undefined;
  }
}

const MISSING_TOKEN_NAME = 'missing';

export default class AgoraVideo implements IVideoClient {
  private static _instance: AgoraVideo;

  private _agoraAppID: string;

  private _agoraAppCertificate: string;

  private constructor(agoraAppID: string, agoraAppCertificate: string) {
    this._agoraAppID = agoraAppID;
    this._agoraAppCertificate = agoraAppCertificate;
  }

  public static getInstance(): AgoraVideo {
    if (!AgoraVideo._instance) {
      AgoraVideo._instance = new AgoraVideo(
        process.env.AGORA_APP_ID || MISSING_TOKEN_NAME,
        process.env.AGORA_APP_CERTIFICATE || MISSING_TOKEN_NAME,
      );
    }
    return AgoraVideo._instance;
  }

  async getTokenForTown(coveyTownID: string, clientIdentity: string): Promise<string> {
    if (
      this._agoraAppID === MISSING_TOKEN_NAME ||
      this._agoraAppCertificate === MISSING_TOKEN_NAME
    ) {
      logError(
        'Agora tokens missing. Video chat will be disabled, and viewing areas will not work. Please be sure to configure the variables in the townService .env file as described in the README',
      );
      return MISSING_TOKEN_NAME;
    }
    const token = RtcTokenBuilder.buildTokenWithUserAccount(
      this._agoraAppID,
      this._agoraAppCertificate,
      coveyTownID,
      clientIdentity,
      RtcRole.PUBLISHER,
      MAX_ALLOWED_SESSION_DURATION,
      MAX_ALLOWED_SESSION_DURATION,
    );

    if (!token) {
      logError(
        'Agora failed to build a token. Check that AGORA_APP_ID and AGORA_APP_CERTIFICATE are 32-character hex strings.',
      );
      return MISSING_TOKEN_NAME;
    }

    return token;
  }
}
