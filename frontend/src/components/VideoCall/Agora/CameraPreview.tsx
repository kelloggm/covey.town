// Written with Claude Code (AI-assisted); transcript available on request
import { Box, Text } from '@chakra-ui/react';
import AgoraRTC, { ICameraVideoTrack } from 'agora-rtc-sdk-ng';
import React, { useEffect, useRef, useState } from 'react';

/**
 * Shows the player's camera before they join a town, so they can check it and the browser asks for
 * camera and microphone permission up front. Both are released when the preview goes away; joining
 * a town opens them again for the call.
 */
export default function CameraPreview(): JSX.Element {
  const videoElement = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let tracks: { close(): void }[] = [];
    let unmounted = false;
    const show = (camera: ICameraVideoTrack, others: { close(): void }[] = []) => {
      tracks = [camera, ...others];
      if (unmounted) {
        tracks.forEach(track => track.close());
      } else if (videoElement.current) {
        camera.play(videoElement.current);
      }
    };
    // Asking for both at once gives one permission prompt, so joining a town doesn't ask again
    AgoraRTC.createMicrophoneAndCameraTracks()
      .then(([microphone, camera]) => show(camera, [microphone]))
      .catch(() =>
        // The microphone may be the one that was refused; still show the camera if allowed
        AgoraRTC.createCameraVideoTrack().then(camera => show(camera)),
      )
      .catch((err: Error) => {
        if (!unmounted) setError(err.message);
      });
    return () => {
      unmounted = true;
      tracks.forEach(track => track.close());
    };
  }, []);

  return (
    <Box
      width='320px'
      height='180px'
      marginX='auto'
      marginBottom='4'
      borderRadius='md'
      overflow='hidden'
      background='gray.800'
      position='relative'
      aria-label='Camera preview'>
      <Box ref={videoElement} width='100%' height='100%' />
      {error && (
        <Text position='absolute' top='40%' width='100%' paddingX='2' color='white' fontSize='sm'>
          Couldn&apos;t open your camera: {error}
        </Text>
      )}
    </Box>
  );
}
