import React from 'react';
import IntroContainer from '../IntroContainer/IntroContainer';
import { Heading, Text } from '@chakra-ui/react';
import TownSelection from '../../../../Login/TownSelection';
import CameraPreview from '../../../Agora/CameraPreview';

export default function PreJoinScreens() {
  return (
    <IntroContainer>
      <Heading as="h2" size="xl">Welcome to Covey.Town!</Heading>
      <Text p="4">
        Covey.Town is a social platform that integrates a 2D game-like metaphor with video chat.
        To get started, setup your camera and microphone, choose a username, and then create a new town
        to hang out in, or join an existing one.
      </Text>
      <CameraPreview />
      <TownSelection />
    </IntroContainer>
  );
}
