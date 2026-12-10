import { ICameraVideoTrack } from 'agora-rtc-sdk-ng';
import { useCallback, useState } from 'react';
import useVideoContext from '../useVideoContext/useVideoContext';

/*
 * Turn our camera on or off. "Off" fully releases the camera (so its light turns off) rather
 * than just muting it; "on" creates a new camera track and publishes it.
 */
export default function useLocalVideoToggle() {
  const { room, localTracks, getLocalVideoTrack, removeLocalVideoTrack, isSharingScreen, onError } =
    useVideoContext();
  const videoTrack = localTracks.find(track => track.trackMediaType === 'video') as
    | ICameraVideoTrack
    | undefined;
  const [isPublishing, setIsPublishing] = useState(false);

  const toggleVideoEnabled = useCallback(async () => {
    if (isPublishing) {
      return;
    }
    if (videoTrack) {
      // While screen sharing, the camera is already unpublished (the screen took its place)
      if (room && !isSharingScreen) {
        await room.unpublish(videoTrack);
      }
      removeLocalVideoTrack();
    } else {
      setIsPublishing(true);
      try {
        const track = await getLocalVideoTrack();
        // Agora allows one published video track per client, so while screen sharing we only
        // create the camera track; useScreenShareToggle republishes it when sharing stops.
        if (room && !isSharingScreen) {
          await room.publish(track);
        }
      } catch (error) {
        onError(error as Error);
      } finally {
        setIsPublishing(false);
      }
    }
  }, [
    videoTrack,
    room,
    isSharingScreen,
    getLocalVideoTrack,
    isPublishing,
    onError,
    removeLocalVideoTrack,
  ]);

  return [!!videoTrack, toggleVideoEnabled] as const;
}
