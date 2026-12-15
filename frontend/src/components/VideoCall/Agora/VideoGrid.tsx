// Written with Claude Code (AI-assisted); transcript available on request
import { Box } from '@chakra-ui/react';
import React from 'react';
import { usePlayersInVideoCall } from '../../../classes/TownController';
import useTownController from '../../../hooks/useTownController';
import ViewingAreaVideo from '../../Town/interactables/ViewingAreaVideo';
import { LOCAL_NETWORK_KEY, useAgoraVideo } from './AgoraVideoProvider';
import VideoTile from './VideoTile';

/**
 * The video strip at the top of the town: your own video, then the players near you. Everyone in
 * the town is in the same Agora channel, so players who aren't nearby are left out here, the same
 * way the Twilio version did it.
 */
export default function VideoGrid(): JSX.Element {
  const { localVideoTrack, localAudioTrack, remoteUsers, networkQuality, speakerID } =
    useAgoraVideo();
  const townController = useTownController();
  const nearbyPlayers = usePlayersInVideoCall();

  return (
    <Box className='videochat-container' aria-label='Video call'>
      <VideoTile
        label={`${townController.userName} (you)`}
        videoTrack={localVideoTrack}
        volumeSource={localAudioTrack}
        networkQuality={networkQuality[LOCAL_NETWORK_KEY]}
      />
      <ViewingAreaVideo />
      {nearbyPlayers.map(player => {
        // Players join with their player ID as their Agora user account
        const user = remoteUsers.find(each => String(each.uid) === player.id);
        if (!user) return null;
        return (
          <VideoTile
            key={player.id}
            label={player.userName}
            videoTrack={user.videoTrack}
            audioTrack={user.audioTrack}
            volumeSource={user.audioTrack}
            networkQuality={networkQuality[player.id]}
            speakerID={speakerID}
          />
        );
      })}
    </Box>
  );
}
