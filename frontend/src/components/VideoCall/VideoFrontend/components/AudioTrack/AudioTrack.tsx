import { useEffect } from 'react';
import { IRemoteAudioTrack } from 'agora-rtc-sdk-ng';
import { useAppState } from '../../state';

interface AudioTrackProps {
  track: IRemoteAudioTrack;
}

/*
 * Plays a remote participant's audio. Renders nothing visible.
 * Only use this for remote tracks: playing our own mic back would echo.
 */
export default function AudioTrack({ track }: AudioTrackProps) {
  const { activeSinkId } = useAppState();

  useEffect(() => {
    track.play();
    return () => {
      track.stop();
    };
  }, [track]);

  // Route the audio to the speaker chosen in the settings dialog
  useEffect(() => {
    if (activeSinkId) {
      track.setPlaybackDevice(activeSinkId).catch(() => {
        // Not every browser can choose an output device; the default speaker is used instead
      });
    }
  }, [track, activeSinkId]);

  return null;
}
