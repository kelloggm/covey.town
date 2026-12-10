import {
  Badge,
  Box,
  Button,
  FormControl,
  FormLabel,
  HStack,
  Switch,
  Text,
  useToast,
} from '@chakra-ui/react';
import React, { useState } from 'react';
import JukeboxAreaController, {
  useJukeboxHostID,
  useJukeboxHostName,
  useJukeboxVotingEnabled,
} from '../../../classes/interactable/JukeboxAreaController';
import useTownController from '../../../hooks/useTownController';

/**
 * Shows whether the jukebox is in public or hosted mode, lets an occupant claim host
 * when there is none, lets the host release it, and lets the host toggle skip voting.
 */
export default function JukeboxHostUI({
  controller,
}: {
  controller: JukeboxAreaController;
}): JSX.Element {
  const hostID = useJukeboxHostID(controller);
  const hostName = useJukeboxHostName(controller);
  const votingEnabled = useJukeboxVotingEnabled(controller);
  const ourID = useTownController().ourPlayer.id;
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const isPublic = hostID === undefined;
  const isUs = hostID === ourID;

  // Wraps a server command: shows a loading state and turns errors into a toast
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast({
        title: 'Jukebox error',
        description: e instanceof Error ? e.message : String(e),
        status: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  let status: string;
  if (isPublic) status = 'Public mode — anyone can control the jukebox';
  else if (isUs) status = 'You are the host';
  else status = `Hosted by ${hostName ?? 'another player'}`;

  return (
    <Box borderWidth='1px' borderRadius='md' p={3}>
      <HStack justify='space-between'>
        <HStack>
          <Badge colorScheme={isPublic ? 'green' : 'purple'}>
            {isPublic ? 'Public' : 'Hosted'}
          </Badge>
          <Text fontSize='md'>{status}</Text>
        </HStack>

        {isPublic && (
          <Button size='sm' isLoading={busy} onClick={() => run(() => controller.claimHost())}>
            Claim host
          </Button>
        )}
        {isUs && (
          <Button size='sm' isLoading={busy} onClick={() => run(() => controller.releaseHost())}>
            Release host
          </Button>
        )}
      </HStack>

      {isUs && (
        <FormControl display='flex' alignItems='center' mt={3}>
          <FormLabel htmlFor='jukebox-voting' mb='0' fontSize='md'>
            Allow Voting
          </FormLabel>
          <Switch
            id='jukebox-voting'
            isChecked={votingEnabled}
            isDisabled={busy}
            onChange={e => run(() => controller.setVoting(e.target.checked))}
          />
        </FormControl>
      )}
    </Box>
  );
}
