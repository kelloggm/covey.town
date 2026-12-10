import {
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalHeader,
  ModalOverlay,
  Text,
  VStack,
} from '@chakra-ui/react';
import React, { useCallback, useEffect, useState } from 'react';

import { useInteractable, useInteractableAreaController } from '../../../classes/TownController';
import useTownController from '../../../hooks/useTownController';
import { InteractableID, JukeboxSong, JukeboxVoteType } from '../../../types/CoveyTownSocket';
import JukeboxAreaInteractable from './JukeboxArea';

import JukeboxAreaController, {
  useJukeboxHostID,
  useJukeboxVotingEnabled,
} from '../../../classes/interactable/JukeboxAreaController';
import JukeboxSearch from './JukeboxSearchUI';
import JukeboxVote from './JukeboxVoteUI';
import JukeboxQueue from './JukeboxQueue';
import JukeboxHostUI from './JukeboxHostUI';

function JukeboxArea({ interactableID }: { interactableID: InteractableID }): JSX.Element {
  const jukeboxAreaController =
    useInteractableAreaController<JukeboxAreaController>(interactableID);

  // Subscribe to host changes so canOurPlayerControl is re-read when the host changes
  useJukeboxHostID(jukeboxAreaController);
  const canControl = jukeboxAreaController.canOurPlayerControl;
  const votingEnabled = useJukeboxVotingEnabled(jukeboxAreaController);

  const [tally, setTally] = useState<Record<string, number>>(() => {
    return jukeboxAreaController.voteTally;
  });

  const [queue, setQueue] = useState<JukeboxSong[]>(() => [...jukeboxAreaController.queue]);
  const [isBusy, setIsBusy] = useState(false);
  const [queueError, setQueueError] = useState<string>();

  // Keep the displayed queue synchronized with the server's authoritative model.
  useEffect(() => {
    const updateTally = (updatedTally: Record<string, number>) => {
      setTally(updatedTally);
    };

    jukeboxAreaController.addListener('voteTallyChange', updateTally);

    // Read the latest model after subscribing to avoid missing an update.
    setTally(jukeboxAreaController.voteTally);

    return () => {
      jukeboxAreaController.removeListener('voteTallyChange', updateTally);
    };
  }, [jukeboxAreaController]);

  // Keep the displayed queue synchronized with the server's authoritative model.
  useEffect(() => {
    const updateQueue = (updatedQueue: JukeboxSong[]) => {
      setQueue([...updatedQueue]);
    };

    jukeboxAreaController.addListener('queueChange', updateQueue);

    // Read the latest model after subscribing to avoid missing an update.
    setQueue([...jukeboxAreaController.queue]);

    return () => {
      jukeboxAreaController.removeListener('queueChange', updateQueue);
    };
  }, [jukeboxAreaController]);

  const addToQueue = useCallback(
    async (song: JukeboxSong) => {
      if (isBusy) return;

      setIsBusy(true);
      setQueueError(undefined);

      try {
        await jukeboxAreaController.queueSong(song);
      } catch (error) {
        console.error('Unable to add song to jukebox queue:', error);
        setQueueError('Could not add that song. Please try again.');
      } finally {
        setIsBusy(false);
      }
    },
    [jukeboxAreaController, isBusy],
  );

  const skipNext = useCallback(async () => {
    if (isBusy || queue.length === 0) return;

    setIsBusy(true);
    setQueueError(undefined);

    try {
      await jukeboxAreaController.popQueue();
    } catch (error) {
      console.error('Unable to skip jukebox queue item:', error);
      setQueueError('Could not skip the next song. Please try again.');
    } finally {
      setIsBusy(false);
    }
  }, [jukeboxAreaController, isBusy, queue.length]);

  const searchSongs = useCallback(
    (query: string) => jukeboxAreaController.search(query),
    [jukeboxAreaController],
  );

  const sendVote = useCallback(
    (vote: JukeboxVoteType) => jukeboxAreaController.sendVote(vote),
    [jukeboxAreaController],
  );

  return (
    <VStack align='stretch' spacing={4}>
      <JukeboxHostUI controller={jukeboxAreaController} />

      <JukeboxSearch onSearch={searchSongs} onAdd={addToQueue} canAdd={canControl} />

      {queueError && (
        <Text color='red.600' fontSize='sm'>
          {queueError}
        </Text>
      )}

      <JukeboxQueue queue={queue} onSkip={skipNext} isBusy={isBusy} canSkip={canControl} />

      {votingEnabled && <JukeboxVote sendVote={sendVote} voteTally={tally} />}
    </VStack>
  );
}

export default function JukeboxAreaWrapper(): JSX.Element {
  const jukebox = useInteractable<JukeboxAreaInteractable>('jukeboxArea');
  const townController = useTownController();

  useEffect(() => {
    if (jukebox) {
      townController.pause();
    }

    return () => {
      townController.unPause();
    };
  }, [jukebox, townController]);

  const closeModal = useCallback(() => {
    if (jukebox) {
      townController.interactEnd(jukebox);
    }
  }, [jukebox, townController]);

  if (!jukebox) {
    return <></>;
  }

  return (
    <Modal isOpen={!!jukebox} onClose={closeModal} size='xl' isCentered>
      <ModalOverlay />
      <ModalContent>
        <ModalHeader>Jukebox</ModalHeader>
        <ModalCloseButton />
        <ModalBody pb={6}>
          <JukeboxArea interactableID={jukebox.id} />
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
