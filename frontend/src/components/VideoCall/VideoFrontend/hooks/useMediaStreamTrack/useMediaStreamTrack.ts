import { useState, useEffect } from 'react';
import { ILocalTrack } from 'agora-rtc-sdk-ng';
import { IAudioTrack, IVideoTrack } from '../../types';

/*
 * This hook allows components to reliably use the browser MediaStreamTrack behind an Agora track.
 * When a local track switches devices (track.setDevice(...)), Agora replaces the underlying
 * MediaStreamTrack but keeps the same track object, and emits 'track-updated'. This hook
 * re-renders components when that happens. Remote tracks never change their MediaStreamTrack.
 */
export default function useMediaStreamTrack(track?: IAudioTrack | IVideoTrack) {
  const [mediaStreamTrack, setMediaStreamTrack] = useState(track?.getMediaStreamTrack());

  useEffect(() => {
    setMediaStreamTrack(track?.getMediaStreamTrack());

    if (track) {
      const handleUpdated = (newTrack: MediaStreamTrack) => setMediaStreamTrack(newTrack);
      // Only local tracks emit 'track-updated'; on remote tracks this listener simply never fires
      const localTrack = track as ILocalTrack;
      localTrack.on('track-updated', handleUpdated);
      return () => {
        localTrack.off('track-updated', handleUpdated);
      };
    }
  }, [track]);

  return mediaStreamTrack;
}
