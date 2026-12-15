// AI disclosure: parts of this file (file drop panel) were written with the help of Claude
// (Anthropic). Claude transcripts can be provided if necessary.
import { Heading, StackDivider, VStack } from '@chakra-ui/react';
import React from 'react';
import InteractableAreasList from './InteractableAreasList';
import PlayersList from './PlayersList';
import FileSenderPanel from './FileSenderPanel';
import FileDropPanel from '../FileDrop/FileDropPanel';

export default function SocialSidebar(): JSX.Element {
  return (
    <VStack
      align='left'
      spacing={2}
      border='2px'
      padding={2}
      marginLeft={2}
      borderColor='gray.500'
      height='100%'
      divider={<StackDivider borderColor='gray.200' />}
      borderRadius='4px'>
      <Heading fontSize='xl' as='h1'>
        Players In This Town
      </Heading>
      <PlayersList />
      <FileSenderPanel />
      <FileDropPanel />
      <InteractableAreasList />
    </VStack>
  );
}
