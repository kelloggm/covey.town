// Written with Claude Code (AI-assisted); transcript available on request
import { Box, HStack, Text } from '@chakra-ui/react';
import { IRemoteAudioTrack, IRemoteVideoTrack, ILocalVideoTrack } from 'agora-rtc-sdk-ng';
import React, { useEffect, useRef, useState } from 'react';

/** How often the audio-level meter reads the volume */
const VOLUME_POLL_MS = 200;

/** Bars shown for each of Agora's network quality values (0 is unknown, so nothing is shown) */
const networkBars: Record<number, number> = { 1: 4, 2: 3, 3: 2, 4: 1, 5: 1, 6: 0 };
const networkLabels: Record<number, string> = {
  1: 'excellent',
  2: 'good',
  3: 'poor',
  4: 'bad',
  5: 'very bad',
  6: 'disconnected',
};

interface VideoTileProps {
  /** The name shown on the tile */
  label: string;
  /** The video to show; without one, the tile shows the name only (camera off) */
  videoTrack?: ILocalVideoTrack | IRemoteVideoTrack;
  /** Another player's voice. Never set for your own tile, so you don't hear yourself. */
  audioTrack?: IRemoteAudioTrack;
  /** The audio whose level the meter shows: the player's microphone or their voice */
  volumeSource?: { getVolumeLevel(): number };
  /** The player's network quality on Agora's 0-6 scale */
  networkQuality?: number;
  /** The speaker to play audioTrack through, if the player chose one */
  speakerID?: string;
}

/** Network bars like a phone's signal icon: more filled bars is a better connection */
function NetworkBars({ quality }: { quality: number }): JSX.Element | null {
  if (!(quality in networkBars)) return null;
  const filled = networkBars[quality];
  return (
    <HStack
      position='absolute'
      top='1'
      right='2'
      spacing='2px'
      alignItems='flex-end'
      aria-label={`Network quality: ${networkLabels[quality]}`}>
      {[1, 2, 3, 4].map(bar => (
        <Box
          key={bar}
          width='3px'
          height={`${bar * 3}px`}
          background={bar <= filled ? 'green.300' : 'whiteAlpha.500'}
        />
      ))}
    </HStack>
  );
}

/** A thin bar along the bottom of the tile that grows with how loudly the player is speaking */
function AudioLevel({ source }: { source: { getVolumeLevel(): number } }): JSX.Element {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setLevel(source.getVolumeLevel()), VOLUME_POLL_MS);
    return () => clearInterval(timer);
  }, [source]);
  return (
    <Box
      position='absolute'
      bottom='0'
      left='0'
      height='3px'
      width={`${Math.round(Math.min(level, 1) * 100)}%`}
      background='green.300'
      transition='width 0.15s'
      role='meter'
      aria-label='Audio level'
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(Math.min(level, 1) * 100)}
    />
  );
}

/** One player's video in the call, with their name, audio level and network quality on it */
export default function VideoTile({
  label,
  videoTrack,
  audioTrack,
  volumeSource,
  networkQuality,
  speakerID,
}: VideoTileProps): JSX.Element {
  const videoElement = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = videoElement.current;
    if (!videoTrack || !element) return undefined;
    videoTrack.play(element);
    return () => videoTrack.stop();
  }, [videoTrack]);

  // Audio plays only while the tile is shown, so players who walk away can't be heard
  useEffect(() => {
    if (!audioTrack) return undefined;
    audioTrack.play();
    return () => audioTrack.stop();
  }, [audioTrack]);

  useEffect(() => {
    if (!audioTrack || !speakerID) return;
    // Browsers that can't choose a speaker keep using the default one
    audioTrack.setPlaybackDevice(speakerID).catch(() => {});
  }, [audioTrack, speakerID]);

  return (
    <Box
      display='inline-block'
      position='relative'
      width='240px'
      height='135px'
      margin='1'
      borderRadius='md'
      overflow='hidden'
      background='gray.800'
      aria-label={`Video of ${label}`}>
      <Box ref={videoElement} width='100%' height='100%' />
      {networkQuality !== undefined && <NetworkBars quality={networkQuality} />}
      <Text
        position='absolute'
        bottom='1'
        left='2'
        paddingX='1'
        borderRadius='sm'
        fontSize='sm'
        color='white'
        background='blackAlpha.600'>
        {label}
      </Text>
      {volumeSource && <AudioLevel source={volumeSource} />}
    </Box>
  );
}
