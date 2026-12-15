import {
  Button,
  FormControl,
  FormLabel,
  FormErrorMessage,
  Input,
  Progress,
  useToast,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Select,
  Text,
  useDisclosure,
} from '@chakra-ui/react';
import React, { useEffect, useRef, useState } from 'react';
import PlayerController from '../../classes/PlayerController';
import useTownController from '../../hooks/useTownController';
import { FileOffer } from '../../types/CoveyTownSocket';
import { FILE_ACCEPT, fileValidationError, linkValidationError } from './fileSenderValidation';

// Match townService Town.ts: three tiles, each 32 pixels, inclusive Euclidean radius.
const SHARING_RADIUS_PX = 3 * 32;

export function eligibleRecipients(
  players: PlayerController[],
  sender: PlayerController,
): PlayerController[] {
  const distance = (player: PlayerController) =>
    Math.hypot(player.location.x - sender.location.x, player.location.y - sender.location.y);
  return players
    .filter(player => player.id !== sender.id && distance(player) <= SHARING_RADIUS_PX)
    .sort((a, b) => distance(a) - distance(b));
}

/** Sender workflow using the existing TownController file offer API. */
export default function FileSenderPanel(): JSX.Element {
  const town = useTownController();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [recipients, setRecipients] = useState<PlayerController[]>([]);
  const [recipientID, setRecipientID] = useState('');
  const [mode, setMode] = useState('file');
  const [file, setFile] = useState<File>();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [offer, setOffer] = useState<FileOffer>();
  const [error, setError] = useState('');
  const toast = useToast();
  const operation = useRef(false);
  const pending = useRef<FileOffer>();
  const creating = useRef(false);
  const earlyUpdates = useRef(new Map<string, FileOffer>());
  const pendingOffer = offer?.status === 'pending';
  const inputError = mode === 'file' ? fileValidationError(file) : linkValidationError(link);

  useEffect(() => {
    const updated = (next: FileOffer) => {
      if (next.senderID !== town.ourPlayer.id || next.status === 'pending') return;
      if (creating.current) earlyUpdates.current.set(next.id, next);
      if (pending.current?.id !== next.id) return;
      pending.current = undefined;
      setOffer(next);
      toast({ title: `Offer ${next.status}`, status: 'info', duration: 5000, isClosable: true });
    };
    town.addListener('fileOfferUpdated', updated);
    return () => {
      town.removeListener('fileOfferUpdated', updated);
    };
  }, [town, toast]);

  const send = async () => {
    if (operation.current || pending.current) return;
    if (inputError || !recipientID) {
      setError(inputError || 'Select a nearby player.');
      return;
    }
    const target = recipientID;
    operation.current = true;
    setBusy(true);
    setError('');
    setProgress(0);
    try {
      const request = { recipientID: target, fileName: link.trim(), link: link.trim() };
      let created: FileOffer;
      if (mode === 'file' && file) {
        const uploaded = await town.uploadFile(file, fraction =>
          setProgress(Math.round(fraction * 100)),
        );
        if (!eligibleRecipients(town.players, town.ourPlayer).some(p => p.id === target)) {
          throw new Error('Recipient left range during upload. Select a nearby player and retry.');
        }
        creating.current = true;
        created = await town.createFileOffer({
          recipientID: target,
          fileName: uploaded.fileName,
          fileID: uploaded.id,
          mimeType: uploaded.mimeType,
          size: uploaded.size,
        });
      } else {
        creating.current = true;
        created = await town.createFileOffer(request);
      }
      const latest = earlyUpdates.current.get(created.id) || created;
      pending.current = latest.status === 'pending' ? latest : undefined;
      setOffer(latest);
      toast({
        title: latest.status === 'pending' ? 'Offer sent' : `Offer ${latest.status}`,
        status: 'info',
        duration: 5000,
        isClosable: true,
      });
    } catch (err) {
      const message = String(err);
      setError(message);
      toast({
        title: 'Could not send offer',
        description: message,
        status: 'error',
        isClosable: true,
      });
    } finally {
      creating.current = false;
      earlyUpdates.current.clear();
      operation.current = false;
      setBusy(false);
    }
  };

  const cancel = async () => {
    const current = pending.current;
    if (!current || operation.current) return;
    operation.current = true;
    setBusy(true);
    setError('');
    try {
      const canceled = await town.cancelFileOffer(current.id);
      if (pending.current?.id === current.id) {
        pending.current = undefined;
        setOffer(canceled);
        toast({ title: `Offer ${canceled.status}`, status: 'info', isClosable: true });
      }
    } catch (err) {
      setError(String(err));
      toast({
        title: 'Could not cancel offer',
        description: String(err),
        status: 'error',
        isClosable: true,
      });
    } finally {
      operation.current = false;
      setBusy(false);
    }
  };

  const closePanel = () => {
    if (!operation.current) onClose();
  };

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const wasPaused = town.paused;
    town.pause();
    const update = () => {
      const nearby = eligibleRecipients(town.players, town.ourPlayer);
      setRecipients(nearby);
      setRecipientID(current => (nearby.some(player => player.id === current) ? current : ''));
    };
    update();
    town.addListener('playersChanged', update);
    town.addListener('playerMoved', update);
    return () => {
      town.removeListener('playersChanged', update);
      town.removeListener('playerMoved', update);
      if (!wasPaused) {
        town.unPause();
      }
    };
  }, [isOpen, town]);

  const openPanel = () => {
    if (!pending.current) {
      setRecipientID('');
      setFile(undefined);
      setLink('');
      setError('');
      setOffer(undefined);
    }
    onOpen();
  };

  return (
    <>
      <Button onClick={openPanel}>Send to nearby player</Button>
      <Modal isOpen={isOpen} onClose={closePanel} closeOnEsc={!busy} closeOnOverlayClick={!busy}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Send a file or link</ModalHeader>
          <ModalCloseButton isDisabled={busy} />
          <ModalBody>
            <FormControl>
              <FormLabel htmlFor='file-offer-recipient'>Recipient within 3 tiles</FormLabel>
              <Select
                id='file-offer-recipient'
                placeholder='Select a player'
                value={recipientID}
                onChange={event => setRecipientID(event.target.value)}
                isDisabled={recipients.length === 0 || busy || pendingOffer}>
                {recipients.map(player => (
                  <option key={player.id} value={player.id}>
                    {player.userName}
                  </option>
                ))}
              </Select>
            </FormControl>
            {recipients.length === 0 && <Text mt={3}>No players are within 3 tiles.</Text>}
            <FormControl mt={4} isDisabled={busy || pendingOffer}>
              <FormLabel htmlFor='file-offer-kind'>Share</FormLabel>
              <Select
                id='file-offer-kind'
                value={mode}
                onChange={event => {
                  setMode(event.target.value);
                  setError('');
                }}>
                <option value='file'>File</option>
                <option value='link'>Link</option>
              </Select>
            </FormControl>
            <FormControl mt={4} isInvalid={Boolean(inputError)} isDisabled={busy || pendingOffer}>
              {mode === 'file' ? (
                <>
                  <FormLabel htmlFor='file-offer-file'>File</FormLabel>
                  <Input
                    id='file-offer-file'
                    type='file'
                    accept={FILE_ACCEPT}
                    onChange={event => {
                      setFile(event.target.files?.[0]);
                      setError('');
                    }}
                    p={1}
                  />
                  <Text fontSize='sm' mt={2}>
                    PNG, JPEG, GIF, PDF, TXT, DOCX, XLSX. Maximum 10 MiB.
                  </Text>
                </>
              ) : (
                <>
                  <FormLabel htmlFor='file-offer-link'>Web link</FormLabel>
                  <Input
                    id='file-offer-link'
                    value={link}
                    placeholder='https://example.com'
                    onChange={event => {
                      setLink(event.target.value);
                      setError('');
                    }}
                  />
                </>
              )}
              {inputError && <FormErrorMessage>{inputError}</FormErrorMessage>}
            </FormControl>
            {busy && mode === 'file' && (
              <>
                <Progress mt={3} value={progress} aria-label='Upload progress' />
                <Text role='status'>{progress}% uploaded — preparing offer</Text>
              </>
            )}
            {offer && (
              <Text mt={3} role='status'>
                Offer {offer.status}: {offer.fileName}
              </Text>
            )}
            {pendingOffer && (
              <Text mt={2}>
                Closing this panel keeps the offer pending. Use Cancel offer to withdraw it.
              </Text>
            )}
            {error && (
              <Text mt={3} color='red.600' role='alert'>
                {error}
              </Text>
            )}
          </ModalBody>
          <ModalFooter>
            <Button onClick={closePanel} isDisabled={busy} mr={3}>
              Close
            </Button>
            {pendingOffer ? (
              <Button onClick={cancel} isLoading={busy}>
                Cancel offer
              </Button>
            ) : (
              <Button
                colorScheme='blue'
                onClick={send}
                isLoading={busy}
                isDisabled={!recipientID || Boolean(inputError)}>
                Send offer
              </Button>
            )}
          </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
}
