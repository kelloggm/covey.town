// AI disclosure: this file was written with the help of Claude (Anthropic). Claude transcripts can
// be provided if necessary.
import {
  Box,
  Button,
  FormControl,
  FormErrorMessage,
  FormLabel,
  HStack,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Progress,
  Select,
  Text,
  useDisclosure,
  useToast,
  VStack,
} from '@chakra-ui/react';
import React, { useCallback, useEffect, useState } from 'react';
import { useDroppedFiles, useFileStorage } from '../../classes/TownController';
import useTownController from '../../hooks/useTownController';
import { DroppedItem, FileDropRemoval, SharedFile } from '../../types/CoveyTownSocket';
import { describeLink, fileTypeLabel, formatFileSize } from '../FileSharing/fileOfferFormat';
import FileTypeIcon from '../FileSharing/FileTypeIcon';
import {
  FILE_ACCEPT,
  fileValidationError,
  linkValidationError,
} from '../SocialSidebar/fileSenderValidation';
import { dropName, isWithinPickupRange, MAX_DROPS_PER_PLAYER } from './fileDropUtils';

/** Starts an attachment download while keeping the town tab open. */
function startDownload(url: string) {
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Pauses the town's keyboard controls while a modal is open, so typing does not move the player */
function usePauseWhileOpen(isOpen: boolean) {
  const town = useTownController();
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const wasPaused = town.paused;
    town.pause();
    return () => {
      if (!wasPaused) {
        town.unPause();
      }
    };
  }, [isOpen, town]);
}

/**
 * The file-dropping controls in the sidebar: drop a file on the ground where you stand, see the
 * files
 * lying on the ground and pick them up, and open "My files" to view and download what you picked
 * up.
 * It also tells you when someone picks up your file.
 */
export default function FileDropPanel(): JSX.Element {
  const town = useTownController();
  const toast = useToast();
  const drops = useDroppedFiles();
  const storage = useFileStorage();
  const dropModal = useDisclosure();
  const storageModal = useDisclosure();
  const [file, setFile] = useState<File>();
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState('file');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [pickingUp, setPickingUp] = useState<string>();
  const [deletingDrop, setDeletingDrop] = useState<string>();
  // Which drops we are close enough to pick up. Kept as a string so that re-renders happen only
  // when the answer changes, not every time any player takes a step.
  const [inRangeKey, setInRangeKey] = useState('');
  usePauseWhileOpen(dropModal.isOpen || storageModal.isOpen);

  const ourDropCount = drops.filter(drop => drop.ownerID === town.ourPlayer?.id).length;
  const atDropLimit = ourDropCount >= MAX_DROPS_PER_PLAYER;
  const inRange = new Set(inRangeKey.split(',').filter(Boolean));

  useEffect(() => {
    const update = () => {
      const location = town.ourPlayer?.location;
      const key = location
        ? town.droppedFiles
            .filter(drop => isWithinPickupRange(location, drop))
            .map(drop => drop.id)
            .sort()
            .join(',')
        : '';
      setInRangeKey(key);
    };
    update();
    town.addListener('playerMoved', update);
    town.addListener('fileDropsChanged', update);
    return () => {
      town.removeListener('playerMoved', update);
      town.removeListener('fileDropsChanged', update);
    };
  }, [town]);

  // Tell the player what happened to files they could not otherwise see change
  useEffect(() => {
    const removed = (removal: FileDropRemoval, drop: DroppedItem | undefined) => {
      if (!drop || removal.reason !== 'picked_up') {
        return;
      }
      if (removal.pickedUpByID === town.ourPlayer?.id) {
        toast({
          title: `Picked up ${dropName(drop)}`,
          description: 'It is in My files.',
          status: 'success',
          duration: 5000,
          isClosable: true,
        });
      } else if (drop.ownerID === town.ourPlayer?.id) {
        toast({
          title: `${removal.pickedUpByName ?? 'Someone'} picked up ${dropName(drop)}`,
          status: 'info',
          duration: 6000,
          isClosable: true,
        });
      }
    };
    town.addListener('fileDropRemoved', removed);
    return () => {
      town.removeListener('fileDropRemoved', removed);
    };
  }, [town, toast]);

  const openDropModal = () => {
    setFile(undefined);
    setLabel('');
    setKind('file');
    setLink('');
    setError('');
    setProgress(0);
    dropModal.onOpen();
  };

  const closeDropModal = () => {
    if (!busy) {
      dropModal.onClose();
    }
  };

  const drop = async () => {
    const problem = kind === 'file' ? fileValidationError(file) : linkValidationError(link);
    if (busy || problem || (kind === 'file' && !file)) {
      setError(problem ?? '');
      return;
    }
    setBusy(true);
    setError('');
    setProgress(0);
    try {
      let placed: DroppedItem;
      if (kind === 'link') {
        placed = await town.dropLink(link.trim(), label.trim());
      } else {
        if (!file) return;
        const uploaded = await town.uploadFile(file, fraction =>
          setProgress(Math.round(fraction * 100)),
        );
        placed = await town.dropFile(uploaded.id, label.trim());
      }
      toast({
        title: `Dropped ${dropName(placed)}`,
        description: 'It stays on the ground until someone picks it up.',
        status: 'success',
        duration: 5000,
        isClosable: true,
      });
      dropModal.onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const showPickupError = useCallback(
    (message: string) => {
      toast({
        title: 'Could not pick up file',
        description: message,
        status: 'error',
        duration: 5000,
        isClosable: true,
      });
    },
    [toast],
  );

  useEffect(() => {
    town.addListener('keyboardPickupFailed', showPickupError);
    return () => {
      town.removeListener('keyboardPickupFailed', showPickupError);
    };
  }, [town, showPickupError]);

  const pickUp = useCallback(
    async (target: DroppedItem) => {
      setPickingUp(target.id);
      try {
        await town.pickUpFile(target.id);
      } catch (err) {
        showPickupError(err instanceof Error ? err.message : String(err));
      } finally {
        setPickingUp(undefined);
      }
    },
    [town, showPickupError],
  );

  const deleteDrop = async (dropID: string) => {
    setDeletingDrop(dropID);
    try {
      await town.deleteDrop(dropID);
    } catch (err) {
      toast({
        title: 'Could not delete drop',
        description: err instanceof Error ? err.message : String(err),
        status: 'error',
        isClosable: true,
      });
    } finally {
      setDeletingDrop(undefined);
    }
  };

  const download = async (stored: SharedFile) => {
    try {
      startDownload(await town.getFileDownloadURL(stored.id));
    } catch (err) {
      toast({
        title: 'Could not download file',
        description: err instanceof Error ? err.message : String(err),
        status: 'error',
        isClosable: true,
      });
    }
  };

  const inputError =
    kind === 'file' ? file && fileValidationError(file) : link && linkValidationError(link);

  return (
    <VStack align='stretch' spacing={2} aria-label='File drops'>
      <HStack>
        <Button onClick={openDropModal} isDisabled={atDropLimit} flex={1}>
          Drop a file here
        </Button>
        <Button onClick={storageModal.onOpen} flex={1}>
          My files ({storage.length})
        </Button>
      </HStack>
      {ourDropCount > 0 && (
        <Text fontSize='sm'>
          You have {ourDropCount} of {MAX_DROPS_PER_PLAYER} files on the ground.
          {atDropLimit && ' Pick one up to drop another.'}
        </Text>
      )}
      {drops.length > 0 && (
        <Box>
          <Text fontWeight='bold' fontSize='sm'>
            On the ground
          </Text>
          <VStack align='stretch' spacing={1} as='ul' listStyleType='none' m={0}>
            {drops.map(each => (
              <HStack key={each.id} as='li' justify='space-between' fontSize='sm'>
                <Box minW={0}>
                  <Text noOfLines={1} title={dropName(each)}>
                    {dropName(each)}
                  </Text>
                  <Text color='gray.600'>
                    {each.ownerID === town.ourPlayer?.id ? 'You' : each.ownerName}
                  </Text>
                </Box>
                <Button
                  size='xs'
                  onClick={() => pickUp(each)}
                  isLoading={pickingUp === each.id}
                  isDisabled={
                    !inRange.has(each.id) || pickingUp !== undefined || deletingDrop === each.id
                  }
                  title={
                    inRange.has(each.id)
                      ? 'Pick up (or press Space)'
                      : 'Stand on the file to pick it up'
                  }>
                  {inRange.has(each.id) ? 'Pick up' : 'Too far'}
                </Button>
                {each.ownerID === town.ourPlayer?.id && (
                  <Button
                    size='xs'
                    onClick={() => deleteDrop(each.id)}
                    isDisabled={deletingDrop !== undefined || pickingUp === each.id}
                    isLoading={deletingDrop === each.id}>
                    Delete drop
                  </Button>
                )}
              </HStack>
            ))}
          </VStack>
        </Box>
      )}

      <Modal
        isOpen={dropModal.isOpen}
        onClose={closeDropModal}
        closeOnEsc={!busy}
        closeOnOverlayClick={!busy}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Drop a file or link</ModalHeader>
          <ModalCloseButton isDisabled={busy} />
          <ModalBody>
            <Text mb={3}>
              The item lands where you are standing. Anyone who stands on it and presses Space can
              pick it up, and so can you. It stays on the ground until someone picks it up, you
              delete it, or the town closes, and you can have up to {MAX_DROPS_PER_PLAYER} items on
              the ground at a time.
            </Text>
            <FormControl mb={3} isDisabled={busy}>
              <FormLabel htmlFor='file-drop-kind'>Drop type</FormLabel>
              <Select
                id='file-drop-kind'
                value={kind}
                onChange={event => {
                  setKind(event.target.value);
                  setError('');
                }}>
                <option value='file'>File</option>
                <option value='link'>Link</option>
              </Select>
            </FormControl>
            {kind === 'file' ? (
              <FormControl isInvalid={Boolean(inputError)} isDisabled={busy}>
                <FormLabel htmlFor='file-drop-file'>File</FormLabel>
                <Input
                  id='file-drop-file'
                  type='file'
                  accept={FILE_ACCEPT}
                  p={1}
                  onChange={event => {
                    setFile(event.target.files?.[0]);
                    setError('');
                  }}
                />
                <Text fontSize='sm' mt={2}>
                  PNG, JPEG, GIF, PDF, TXT, DOCX, XLSX. Maximum 10 MiB.
                </Text>
                {inputError && <FormErrorMessage>{inputError}</FormErrorMessage>}
              </FormControl>
            ) : (
              <FormControl isInvalid={Boolean(inputError)} isDisabled={busy}>
                <FormLabel htmlFor='file-drop-link'>Web link</FormLabel>
                <Input
                  id='file-drop-link'
                  value={link}
                  maxLength={2048}
                  onChange={event => {
                    setLink(event.target.value);
                    setError('');
                  }}
                />
                {inputError && <FormErrorMessage>{inputError}</FormErrorMessage>}
              </FormControl>
            )}
            <FormControl mt={3} isDisabled={busy}>
              <FormLabel htmlFor='file-drop-label'>Label (optional)</FormLabel>
              <Input
                id='file-drop-label'
                value={label}
                maxLength={40}
                onChange={event => setLabel(event.target.value)}
              />
            </FormControl>
            {busy && kind === 'file' && (
              <>
                <Progress mt={3} value={progress} aria-label='Upload progress' />
                <Text role='status'>{progress}% uploaded</Text>
              </>
            )}
            {error && (
              <Text mt={3} color='red.600' role='alert'>
                {error}
              </Text>
            )}
          </ModalBody>
          <ModalFooter>
            <Button onClick={closeDropModal} isDisabled={busy} mr={3}>
              Close
            </Button>
            <Button
              colorScheme='blue'
              onClick={drop}
              isLoading={busy}
              isDisabled={!(kind === 'file' ? file : link.trim()) || Boolean(inputError)}>
              {kind === 'file' ? 'Drop file' : 'Drop link'}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <Modal isOpen={storageModal.isOpen} onClose={storageModal.onClose} scrollBehavior='inside'>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>My files</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            {storage.length === 0 ? (
              <Text>
                Nothing here yet. Pick up a file or link, or accept a file from another player.
              </Text>
            ) : (
              <VStack align='stretch' spacing={3} as='ul' listStyleType='none' m={0}>
                {storage.map(stored =>
                  'link' in stored ? (
                    <HStack key={stored.id} as='li' justify='space-between'>
                      <HStack minW={0}>
                        <FileTypeIcon isLink />
                        <Box minW={0}>
                          <Text noOfLines={1} fontWeight='bold'>
                            {dropName(stored)}
                          </Text>
                          <Text fontSize='sm' color='gray.600'>
                            {describeLink(stored.link)}
                          </Text>
                        </Box>
                      </HStack>
                      <Button
                        as='a'
                        href={stored.link}
                        target='_blank'
                        rel='noopener noreferrer'
                        size='sm'>
                        Open link
                      </Button>
                    </HStack>
                  ) : (
                    <HStack key={stored.id} as='li' justify='space-between'>
                      <HStack minW={0}>
                        <FileTypeIcon mimeType={stored.mimeType} />
                        <Box minW={0}>
                          <Text noOfLines={1} fontWeight='bold' title={stored.fileName}>
                            {stored.fileName}
                          </Text>
                          <Text fontSize='sm' color='gray.600'>
                            {fileTypeLabel(stored.mimeType)} · {formatFileSize(stored.size)}
                          </Text>
                        </Box>
                      </HStack>
                      <Button size='sm' onClick={() => download(stored)}>
                        Download
                      </Button>
                    </HStack>
                  ),
                )}
              </VStack>
            )}
          </ModalBody>
          <ModalFooter>
            <Button onClick={storageModal.onClose}>Close</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </VStack>
  );
}
