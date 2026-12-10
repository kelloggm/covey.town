import { ConnectionDisconnectedReason, ConnectionState, IAgoraRTCClient } from 'agora-rtc-sdk-ng';
import { useEffect } from 'react';

import { Callback } from '../../../types';

export default function useHandleRoomDisconnection(
  room: IAgoraRTCClient | null,
  onError: Callback,
  removeLocalAudioTrack: () => void,
  removeLocalVideoTrack: () => void,
  isSharingScreen: boolean,
  toggleScreenShare: () => void,
  onDisconnect: () => void,
) {
  useEffect(() => {
    if (room) {
      const onDisconnected = (
        curState: ConnectionState,
        _prevState: ConnectionState,
        reason?: ConnectionDisconnectedReason,
      ) => {
        if (curState !== 'DISCONNECTED') {
          return;
        }
        if (reason && reason !== 'LEAVE') {
          onError(new Error(`Disconnected from video: ${reason}`));
        }

        removeLocalAudioTrack();
        removeLocalVideoTrack();
        if (isSharingScreen) {
          toggleScreenShare();
        }
        onDisconnect();
      };

      room.on('connection-state-change', onDisconnected);
      return () => {
        room.off('connection-state-change', onDisconnected);
      };
    }
  }, [
    room,
    onError,
    removeLocalAudioTrack,
    removeLocalVideoTrack,
    isSharingScreen,
    toggleScreenShare,
    onDisconnect,
  ]);
}
