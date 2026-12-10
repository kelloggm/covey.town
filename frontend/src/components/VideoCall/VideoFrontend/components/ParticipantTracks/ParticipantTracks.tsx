import React from 'react';
import { IRemoteAudioTrack } from 'agora-rtc-sdk-ng';
import AudioTrack from '../AudioTrack/AudioTrack';
import VideoTrack from '../VideoTrack/VideoTrack';
import { VideoParticipant } from '../../types';

interface ParticipantTracksProps {
  participant: VideoParticipant;
  videoOnly?: boolean;
}

/*
 * Renders a participant's video and (for remote participants) plays their audio.
 * Remote tracks only exist once we have subscribed to them, which happens when the
 * participant is nearby (see the proximity subscriptions).
 */
export default function ParticipantTracks({ participant, videoOnly }: ParticipantTracksProps) {
  const { videoTrack, audioTrack, hasVideo, isLocal } = participant;

  return (
    <>
      {videoTrack && hasVideo && <VideoTrack track={videoTrack} isLocal={isLocal} />}
      {!videoOnly && !isLocal && audioTrack && (
        <AudioTrack track={audioTrack as IRemoteAudioTrack} />
      )}
    </>
  );
}
