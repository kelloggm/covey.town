import React from 'react';
import ParticipantInfo from '../ParticipantInfo/ParticipantInfo';
import ParticipantTracks from '../ParticipantTracks/ParticipantTracks';
import { VideoParticipant } from '../../types';
import { UserProfile } from '../../../../../CoveyTypes';

interface ParticipantProps {
  participant: VideoParticipant;
  profile?: UserProfile;
  videoOnly?: boolean;
  onClick?: () => void;
  isSelected?: boolean;
  hideParticipant?: boolean;
  slot?: number;
  insideGrid: boolean;
}

export default function Participant({
  participant,
  profile,
  videoOnly,
  onClick,
  isSelected,
  hideParticipant,
  slot,
  insideGrid,
}: ParticipantProps) {
  return (
    <div className='participant-wrapper'>
      <ParticipantInfo
        participant={participant}
        profile={profile}
        onClick={onClick}
        isSelected={isSelected}
        hideParticipant={hideParticipant}
        slot={slot}
        insideGrid={insideGrid}>
        <ParticipantTracks participant={participant} videoOnly={videoOnly} />
      </ParticipantInfo>
    </div>
  );
}
