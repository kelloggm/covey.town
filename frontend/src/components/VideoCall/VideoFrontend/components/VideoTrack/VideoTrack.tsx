import React, { useRef, useEffect } from 'react';
import { styled } from '@material-ui/core/styles';
import { IVideoTrack } from '../../types';
import useMediaStreamTrack from '../../hooks/useMediaStreamTrack/useMediaStreamTrack';

// Styled components are used as JSX tags, which must be capitalized
// eslint-disable-next-line @typescript-eslint/naming-convention
const Video = styled('video')({
  width: '100%',
  height: '100%',
});

interface VideoTrackProps {
  track: IVideoTrack;
  isLocal?: boolean;
}

/*
 * Renders an Agora video track in our own <video> element, using the browser MediaStreamTrack
 * behind it. We don't use Agora's track.play(element): a track can only play in one place at a
 * time that way, but the local camera is shown in several places at once (the pre-join preview,
 * our tile in the grid, and the settings dialog).
 */
export default function VideoTrack({ track, isLocal }: VideoTrackProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const mediaStreamTrack = useMediaStreamTrack(track);

  useEffect(() => {
    const el = ref.current;
    if (!el || !mediaStreamTrack) {
      return;
    }
    el.muted = true;
    el.srcObject = new MediaStream([mediaStreamTrack]);
    el.play().catch(() => {
      // Autoplay can be refused until the user interacts with the page; the video starts
      // as soon as they do, so there is nothing to report here.
    });
    return () => {
      el.srcObject = null;
    };
  }, [mediaStreamTrack]);

  // The local camera is mirrored, like a mirror, unless it is facing away from the user
  const isFrontFacing = mediaStreamTrack?.getSettings().facingMode !== 'environment';
  const style = {
    transform: isLocal && isFrontFacing ? 'rotateY(180deg)' : '',
    objectFit: 'cover' as const,
  };

  return <Video ref={ref} style={style} playsInline />;
}
