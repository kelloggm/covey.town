import React, { createContext, ReactNode, useCallback, useEffect, useState } from 'react';
import {
  IAgoraRTCClient,
  IAgoraRTCRemoteUser,
  ICameraVideoTrack,
  IMicrophoneAudioTrack,
} from 'agora-rtc-sdk-ng';
import { Callback, ErrorCallback } from '../../types';
import { SelectedParticipantProvider } from './useSelectedParticipant/useSelectedParticipant';

import AttachVisibilityHandler from './AttachVisibilityHandler/AttachVisibilityHandler';
import useHandleRoomDisconnection from './useHandleRoomDisconnection/useHandleRoomDisconnection';
import useLocalTracks from './useLocalTracks/useLocalTracks';
import useRemoteUsers from './useRemoteUsers/useRemoteUsers';
import useRestartAudioTrackOnDeviceChange from './useRestartAudioTrackOnDeviceChange/useRestartAudioTrackOnDeviceChange';
import useRoom from './useRoom/useRoom';
import useScreenShareToggle from './useScreenShareToggle/useScreenShareToggle';

/*
 *  The hooks used by the VideoProvider component are different than the hooks found in the 'hooks/' directory. The hooks
 *  in the 'hooks/' directory can be used anywhere in a video application, and they can be used any number of times.
 *  the hooks in the 'VideoProvider/' directory are intended to be used by the VideoProvider component only. Using these hooks
 *  elsewhere in the application may cause problems as these hooks should not be used more than once in an application.
 */

export type LocalTrack = IMicrophoneAudioTrack | ICameraVideoTrack;

export interface IVideoContext {
  /** The Agora client once it has joined a channel (the town), otherwise null */
  room: IAgoraRTCClient | null;
  localTracks: LocalTrack[];
  isConnecting: boolean;
  /** Join the town's video channel. channel = town ID, uid = player ID (must match the token) */
  connect: (token: string, channel: string, uid: string) => Promise<void>;
  onError: ErrorCallback;
  onDisconnect: Callback;
  getLocalVideoTrack: () => Promise<ICameraVideoTrack>;
  getLocalAudioTrack: (deviceId?: string) => Promise<IMicrophoneAudioTrack>;
  isAcquiringLocalTracks: boolean;
  removeLocalVideoTrack: () => void;
  isSharingScreen: boolean;
  toggleScreenShare: () => void;
  getAudioAndVideoTracks: () => Promise<void>;
  /** Everyone else in the channel. Their tracks are only filled in once subscribed to. */
  remoteUsers: IAgoraRTCRemoteUser[];
  /** Re-read the remote users from the client. Call after client.subscribe()/unsubscribe(). */
  refreshRemoteUsers: () => void;
  /** Whether our microphone is unmuted. Lives here so every mute button/icon agrees. */
  isAudioEnabled: boolean;
  toggleAudioEnabled: () => void;
}

export const videoContext = createContext<IVideoContext | null>(null);

interface VideoProviderProps {
  onError: ErrorCallback;
  onDisconnect?: Callback;
  children: ReactNode;
}

export function VideoProvider({
  children,
  onError = () => {},
  onDisconnect = () => {},
}: VideoProviderProps) {
  const onErrorCallback: ErrorCallback = useCallback(
    error => {
      console.log(`ERROR: ${error.message}`, error);
      onError(error);
    },
    [onError],
  );

  const {
    localTracks,
    getLocalVideoTrack,
    getLocalAudioTrack,
    isAcquiringLocalTracks,
    removeLocalAudioTrack,
    removeLocalVideoTrack,
    getAudioAndVideoTracks,
  } = useLocalTracks();
  const { room, isConnecting, connect } = useRoom(localTracks, onErrorCallback);

  const [isSharingScreen, toggleScreenShare] = useScreenShareToggle(room, onError);

  // Register callback functions to be called on room disconnect.
  useHandleRoomDisconnection(
    room,
    onError,
    removeLocalAudioTrack,
    removeLocalVideoTrack,
    isSharingScreen,
    toggleScreenShare,
    onDisconnect,
  );
  useRestartAudioTrackOnDeviceChange(localTracks);

  const { remoteUsers, refreshRemoteUsers } = useRemoteUsers(room);

  // Mic mute state. Agora local tracks don't emit an event when muted, so we keep the state
  // here and apply it to whichever mic track currently exists (including a newly created one).
  const [isAudioEnabled, setIsAudioEnabled] = useState(true);
  const audioTrack = localTracks.find(track => track.trackMediaType === 'audio');
  useEffect(() => {
    audioTrack?.setMuted(!isAudioEnabled);
  }, [audioTrack, isAudioEnabled]);
  const toggleAudioEnabled = useCallback(() => setIsAudioEnabled(enabled => !enabled), []);

  return (
    <videoContext.Provider
      value={{
        room,
        localTracks,
        isConnecting,
        onError: onErrorCallback,
        onDisconnect,
        getLocalVideoTrack,
        getLocalAudioTrack,
        connect,
        isAcquiringLocalTracks,
        removeLocalVideoTrack,
        isSharingScreen,
        toggleScreenShare,
        getAudioAndVideoTracks,
        remoteUsers,
        refreshRemoteUsers,
        isAudioEnabled,
        toggleAudioEnabled,
      }}>
      <SelectedParticipantProvider remoteUsers={remoteUsers}>
        {children}
      </SelectedParticipantProvider>
      {/*
        The AttachVisibilityHandler component is using the useLocalVideoToggle hook
        which must be used within the VideoContext Provider.
      */}
      <AttachVisibilityHandler />
    </videoContext.Provider>
  );
}
