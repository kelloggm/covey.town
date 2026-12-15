// Written with Claude Code (AI-assisted); transcript available on request
import { Alert, AlertIcon, Box } from '@chakra-ui/react';
import React, { useEffect } from 'react';
import { Prompt } from 'react-router-dom';
import { useAgoraVideo } from '../Agora/AgoraVideoProvider';
import VideoControls from '../Agora/VideoControls';
import VideoGrid from '../Agora/VideoGrid';

/**
 * The video call shown over the town: nearby players' video along the top, and the call controls
 * along the bottom. Leaving the page, or the town, leaves the call.
 */
export default function VideoOverlay(): JSX.Element {
  const { connectionState, mediaError, leave } = useAgoraVideo();

  useEffect(() => {
    const onUnload = () => {
      leave();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      leave();
    };
  }, [leave]);

  const inCall = connectionState === 'connected' || connectionState === 'reconnecting';
  return (
    <>
      <Prompt when={inCall} message='Are you sure you want to leave the video room?' />
      {connectionState === 'connecting' && <Box padding='2'>Connecting...</Box>}
      {connectionState === 'reconnecting' && (
        <Alert status='warning' position='fixed' top='0' zIndex={30}>
          <AlertIcon />
          Reconnecting to video...
        </Alert>
      )}
      {connectionState === 'unavailable' && (
        <Alert status='info' position='fixed' top='0' width='auto' zIndex={30}>
          <AlertIcon />
          Video calls aren&apos;t set up for this town, but everything else works.
        </Alert>
      )}
      {mediaError && (
        <Alert status='warning' position='fixed' bottom='90px' width='auto' zIndex={30}>
          <AlertIcon />
          Couldn&apos;t use your camera or microphone: {mediaError.message}
        </Alert>
      )}
      <VideoGrid />
      <VideoControls />
    </>
  );
}
