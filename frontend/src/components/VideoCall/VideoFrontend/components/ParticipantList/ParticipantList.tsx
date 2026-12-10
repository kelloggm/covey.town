import { createStyles, makeStyles, Theme } from '@material-ui/core/styles';
import React from 'react';
import { usePlayersInVideoCall } from '../../../../../classes/TownController';
import ViewingAreaVideo from '../../../../Town/interactables/ViewingAreaVideo';
import useLocalParticipant from '../../hooks/useLocalParticipant/useLocalParticipant';
import useParticipants, { ParticipantWithSlot } from '../../hooks/useParticipants/useParticipants';
import Participant from '../Participant/Participant';
import useSelectedParticipant from '../VideoProvider/useSelectedParticipant/useSelectedParticipant';

const useStyles = makeStyles((theme: Theme) =>
  createStyles({
    container: {
      overflowY: 'auto',
      background: 'rgb(79, 83, 85)',
      gridArea: '1 / 2 / 1 / 3',
      zIndex: 5,
      [theme.breakpoints.down('sm')]: {
        gridArea: '2 / 1 / 3 / 3',
        overflowY: 'initial',
        overflowX: 'auto',
        display: 'flex',
      },
    },
    transparentBackground: {
      background: 'transparent',
    },
    scrollContainer: {
      display: 'flex',
      justifyContent: 'center',
    },
    innerScrollContainer: {
      width: `calc(${theme.sidebarWidth}px - 3em)`,
      padding: '1.5em 0',
      [theme.breakpoints.down('sm')]: {
        width: 'auto',
        padding: `${theme.sidebarMobilePadding}px`,
        display: 'flex',
      },
    },
    gridContainer: {
      gridArea: '1 / 1 / 1 / 3',
      overflowX: 'hidden',
      overflowY: 'auto',
      [theme.breakpoints.down('sm')]: {
        gridArea: '1 / 1 / 3 / 1',
      },
    },
    gridInnerContainer: {
      // display: 'flex',
      // gridTemplateColumns: '1fr 1fr 1fr 1fr',
      // gridAutoRows: '1fr',
      // [theme.breakpoints.down('md')]: {
      //   gridTemplateColumns: '1fr 1fr 1fr',
      // },
      // [theme.breakpoints.down('sm')]: {
      //   gridTemplateColumns: '1fr 1fr',
      // },
      // [theme.breakpoints.down('xs')]: {
      //   gridTemplateColumns: '1fr',
      // },
      width: '100%',
      justifyContent: 'center',
      alignContent: 'center',
    },
  }),
);

function participantSorter(x: ParticipantWithSlot, y: ParticipantWithSlot): number {
  return x.slot - y.slot;
}

export default function ParticipantList() {
  const classes = useStyles();
  const localParticipant = useLocalParticipant();
  const participants = useParticipants();
  const [selectedParticipant, setSelectedParticipant] = useSelectedParticipant();
  const nearbyPlayers = usePlayersInVideoCall();

  return (
    <main>
      <div className={classes.gridInnerContainer}>
        <Participant participant={localParticipant} insideGrid={true} slot={0} />
        <ViewingAreaVideo />
        {participants
          // Only show players who are near us on the map (or in the same conversation area)
          .filter(p => nearbyPlayers.find(player => player.id === p.participant.identity))
          .sort(participantSorter)
          .map(({ participant, slot }) => {
            const player = nearbyPlayers.find(p => p.id === participant.identity);
            const remoteProfile = {
              displayName: player ? player.userName : 'unknown',
              id: participant.identity,
            };
            return (
              <Participant
                key={participant.identity}
                participant={participant}
                profile={remoteProfile}
                isSelected={participant.identity === selectedParticipant}
                onClick={() => setSelectedParticipant(participant.identity)}
                slot={slot}
                insideGrid={false}
              />
            );
          })}
      </div>
    </main>
  );
}
