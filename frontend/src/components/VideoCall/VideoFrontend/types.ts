import {
  ICameraVideoTrack,
  ILocalVideoTrack,
  IMicrophoneAudioTrack,
  IRemoteAudioTrack,
  IRemoteVideoTrack,
} from 'agora-rtc-sdk-ng';

declare global {
  interface MediaDevices {
    getDisplayMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  }

  interface HTMLMediaElement {
    setSinkId?(sinkId: string): Promise<undefined>;
  }
}

// A callback that accepts any arguments (used for onDisconnect-style handlers)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Callback = (...args: any[]) => void;

export type ErrorCallback = (error: Error) => void;

export type IAudioTrack = IMicrophoneAudioTrack | IRemoteAudioTrack;

export type IVideoTrack = ICameraVideoTrack | ILocalVideoTrack | IRemoteVideoTrack;

/**
 * One person in the video call, local or remote, in a single shape so that components
 * don't have to care which kind they are rendering.
 *
 * identity is the Covey.Town player ID: we join Agora with the player ID as the uid,
 * so a participant can be matched to a PlayerController by comparing IDs.
 */
export interface VideoParticipant {
  identity: string;
  isLocal: boolean;
  /** Present for the local mic, or for a remote user only once we have subscribed to their audio */
  audioTrack?: IAudioTrack;
  /** Present for the local camera, or for a remote user only once we have subscribed to their video */
  videoTrack?: IVideoTrack;
  /** Whether this participant is currently sending audio (not muted) */
  hasAudio: boolean;
  /** Whether this participant is currently sending video (camera or screen on) */
  hasVideo: boolean;
}
