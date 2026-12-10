import { Box, Button } from '@chakra-ui/react';
import React from 'react';
import { JukeboxVoteType } from '../../../types/CoveyTownSocket';

export type JukeboxVoteProps = {
  sendVote: (vote: JukeboxVoteType) => void;
  voteTally: Record<string, number>;
};

export default function JukeboxVote({ sendVote, voteTally }: JukeboxVoteProps): JSX.Element {
  const voteButtonYes = (
    <Button
      onClick={async () => {
        await sendVote('Yes');
      }}>
      Yes
    </Button>
  );
  const voteButtonNo = (
    <Button
      onClick={async () => {
        await sendVote('No');
      }}>
      No
    </Button>
  );
  return (
    <Box>
      Skip the current song?
      <Box>
        Yes: {voteTally.Yes} No: {voteTally.No}
      </Box>
      <Box>
        {voteButtonNo}
        {voteButtonYes}
      </Box>
    </Box>
  );
}
