import { useState, useCallback, useRef } from 'react';
import AgoraRTC, { IAgoraRTCClient } from 'agora-rtc-sdk-ng';
import { ErrorCallback } from '../../../types';

export default function useScreenShareToggle(room: IAgoraRTCClient | null, onError: ErrorCallback) {
  const [isSharing, setIsSharing] = useState(false);
  const stopScreenShareRef = useRef<() => void>(() => {});

  const shareScreen = useCallback(async () => {
    if (!room) return;
    try {
      const screenTrack = await AgoraRTC.createScreenVideoTrack(
        { encoderConfig: '1080p_1' },
        'disable',
      );
      const cameraTrack = room.localTracks.find(t => t.trackMediaType === 'video');

      if (cameraTrack) {
        await room.unpublish(cameraTrack);
      }
      await room.publish(screenTrack);

      stopScreenShareRef.current = async () => {
        await room.unpublish(screenTrack);
        screenTrack.close();
        if (cameraTrack) {
          await room.publish(cameraTrack);
        }
        setIsSharing(false);
      };

      screenTrack.on('track-ended', stopScreenShareRef.current);

      setIsSharing(true);
    } catch (error) {
      const err = error as { code?: string };
      if (err.code !== 'PERMISSION_DENIED') {
        onError(error as Error);
      }
    }
  }, [room, onError]);

  const toggleScreenShare = useCallback(() => {
    if (!isSharing) {
      shareScreen();
    } else {
      stopScreenShareRef.current();
    }
  }, [isSharing, shareScreen]);

  return [isSharing, toggleScreenShare] as const;
}
