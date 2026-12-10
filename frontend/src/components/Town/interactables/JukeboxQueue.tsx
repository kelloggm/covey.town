import { Box, Button, HStack, Image, Text, VStack } from '@chakra-ui/react';
import React from 'react';
import { JukeboxSong } from '../../../types/CoveyTownSocket';

type JukeboxQueueProps = {
  queue: JukeboxSong[];
  onSkip: () => void;
  isBusy: boolean;
  /** False when our player can't control the jukebox (someone else is host). Defaults to true. */
  canSkip?: boolean;
};

function formatDuration(duration: number): string {
  const minutes = Math.floor(duration / 60);
  const seconds = Math.floor(duration % 60);
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function isValidArtworkUrl(artwork?: string): boolean {
  if (!artwork) return false;

  try {
    const url = new URL(artwork);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

export default function JukeboxQueue({
  queue,
  onSkip,
  isBusy,
  canSkip = true,
}: JukeboxQueueProps): JSX.Element {
  return (
    <Box>
      <HStack justify='space-between' mb={3}>
        <Text fontSize='lg' fontWeight='bold'>
          Next Up
        </Text>

        <Button
          size='sm'
          onClick={onSkip}
          isDisabled={queue.length === 0 || isBusy || !canSkip}
          isLoading={isBusy}>
          Skip next
        </Button>
      </HStack>

      {queue.length === 0 ? (
        <Text fontSize='sm' color='gray.600'>
          The queue is empty. Search for a song and add it!
        </Text>
      ) : (
        <VStack align='stretch' spacing={3} maxHeight='300px' overflowY='auto' pr={2}>
          {queue.map((song, index) => (
            <HStack key={`${song.trackID}-${index}`} spacing={3} align='center'>
              <Text width='20px' color='gray.600'>
                {index + 1}.
              </Text>

              {isValidArtworkUrl(song.artwork) ? (
                <Image
                  src={song.artwork}
                  alt={`${song.songTitle} artwork`}
                  boxSize='48px'
                  objectFit='cover'
                  borderRadius='md'
                />
              ) : (
                <Box
                  boxSize='48px'
                  bg='gray.200'
                  borderRadius='md'
                  display='flex'
                  alignItems='center'
                  justifyContent='center'>
                  <Text fontSize='xs'>♪</Text>
                </Box>
              )}

              <Box flex='1' minWidth={0}>
                <Text fontWeight='semibold' noOfLines={1}>
                  {song.songTitle}
                </Text>
                <Text fontSize='sm' color='gray.600' noOfLines={1}>
                  {song.artistName}
                </Text>
              </Box>

              <Text fontSize='sm' color='gray.600'>
                {formatDuration(song.duration)}
              </Text>
            </HStack>
          ))}
        </VStack>
      )}
    </Box>
  );
}
