import { useMemo } from 'react';
import { VideoParticipant } from '../../types';
import useVideoContext from '../useVideoContext/useVideoContext';

/**
 * Ourselves, in the same shape as the remote participants, so the grid can render everyone
 * with the same components.
 */
export default function useLocalParticipant(): VideoParticipant {
  const { room, localTracks, isAudioEnabled } = useVideoContext();

  return useMemo(() => {
    const audioTrack = localTracks.find(track => track.trackMediaType === 'audio');
    const videoTrack = localTracks.find(track => track.trackMediaType === 'video');
    return {
      identity: room?.uid !== undefined ? String(room.uid) : 'local',
      isLocal: true,
      audioTrack: audioTrack as VideoParticipant['audioTrack'],
      videoTrack: videoTrack as VideoParticipant['videoTrack'],
      hasAudio: Boolean(audioTrack) && isAudioEnabled,
      hasVideo: Boolean(videoTrack),
    };
  }, [room, localTracks, isAudioEnabled]);
}
