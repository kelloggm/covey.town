// Written with Claude Code (AI-assisted); transcript available on request
import {
  Box,
  Button,
  Flex,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Text,
  useToast,
} from '@chakra-ui/react';
import { motion, useReducedMotion } from 'framer-motion';
import React, { useCallback, useEffect, useState } from 'react';
import { useIncomingFileOffers, usePlayers } from '../../classes/TownController';
import useTownController from '../../hooks/useTownController';
import { FileOffer, PlayerID } from '../../types/CoveyTownSocket';
import { describeLink, fileTypeLabel, formatFileSize, isWebLink } from './fileOfferFormat';
import { FILE_SHARING_FONT, fileSharingColors as colors } from './fileSharingTheme';
import FileTypeIcon from './FileTypeIcon';

/** Below this many seconds, the countdown turns red to draw the player's attention */
const EXPIRY_WARNING_SECONDS = 10;

const CONFETTI_COLORS = [colors.primary, colors.success, colors.word, colors.image, '#F5B700'];

/**
 * Starts downloading a file without leaving the town. The townService sends files as attachments,
 * so following the link saves the file instead of navigating away from the page.
 */
function startDownload(url: string) {
  const link = document.createElement('a');
  document.body.appendChild(link);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.click();
  link.remove();
}

/** The offered file or link, laid out like the design's file card */
function OfferCard({ offer, animate }: { offer: FileOffer; animate: boolean }): JSX.Element {
  const title = offer.link && !offer.fileName ? offer.link : offer.fileName;
  const subtitle = offer.link
    ? describeLink(offer.link)
    : `${fileTypeLabel(offer.mimeType)} · ${formatFileSize(offer.size)}`;
  return (
    <motion.div
      initial={animate ? { opacity: 0, y: 12 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.08, type: 'spring', stiffness: 380, damping: 26 }}>
      <Flex
        align='center'
        gap={4}
        p={4}
        bg={colors.soft}
        border='1px solid'
        borderColor={colors.border}
        borderRadius='lg'>
        <motion.div
          // A small wiggle when an offer arrives makes the new item easy to spot
          initial={false}
          animate={animate ? { rotate: [0, -12, 10, -6, 4, 0] } : undefined}
          transition={{ delay: 0.3, duration: 0.6 }}>
          <FileTypeIcon mimeType={offer.mimeType} isLink={offer.link !== undefined} />
        </motion.div>
        <Box minW={0}>
          <Text fontWeight='600' color={colors.ink} noOfLines={1} title={title}>
            {title}
          </Text>
          <Text fontSize='sm' color={colors.muted}>
            {subtitle}
          </Text>
        </Box>
      </Flex>
    </motion.div>
  );
}

/** A bar that drains as the offer's time runs out, so the deadline can be read at a glance */
function CountdownBar({ offer, now }: { offer: FileOffer; now: number }): JSX.Element {
  const secondsLeft = Math.max(0, Math.ceil((offer.expiresAt - now) / 1000));
  const fraction = Math.min(
    1,
    Math.max(0, (offer.expiresAt - now) / (offer.expiresAt - offer.createdAt)),
  );
  const color = secondsLeft <= EXPIRY_WARNING_SECONDS ? colors.danger : colors.primary;
  return (
    <Box mt={5}>
      <Box h='6px' bg={colors.border} borderRadius='full' overflow='hidden' aria-hidden='true'>
        <motion.div
          style={{ height: '100%', background: color, transformOrigin: 'left' }}
          initial={false}
          animate={{ scaleX: fraction, background: color }}
          transition={{ duration: 1, ease: 'linear' }}
        />
      </Box>
      <Text
        mt={2}
        fontSize='sm'
        color={secondsLeft <= EXPIRY_WARNING_SECONDS ? color : colors.muted}>
        Expires in {secondsLeft}s
      </Text>
    </Box>
  );
}

/** A short burst of confetti behind the accepted screen, to celebrate a completed hand-off */
function ConfettiBurst(): JSX.Element {
  const pieces = Array.from({ length: 18 }, (_, index) => {
    const angle = (index / 18) * 2 * Math.PI;
    const distance = 90 + (index % 3) * 35;
    return {
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance - 40,
      rotate: (index % 2 === 0 ? 1 : -1) * (180 + index * 20),
      color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
    };
  });
  return (
    <Box position='absolute' top='72px' left='50%' pointerEvents='none' aria-hidden='true'>
      {pieces.map((piece, index) => (
        <motion.span
          key={index}
          style={{
            position: 'absolute',
            width: 8,
            height: index % 2 === 0 ? 8 : 4,
            borderRadius: 2,
            background: piece.color,
          }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }}
          animate={{ x: piece.x, y: piece.y + 60, opacity: 0, rotate: piece.rotate }}
          transition={{ duration: 1.1, ease: 'easeOut' }}
        />
      ))}
    </Box>
  );
}

/** A check mark that draws itself, confirming the offer was accepted */
function AcceptedBadge({ animate }: { animate: boolean }): JSX.Element {
  return (
    <Flex
      display='inline-flex'
      align='center'
      gap={1.5}
      px={2.5}
      py={1}
      borderRadius='full'
      bg={colors.successSoft}
      color={colors.success}
      fontSize='sm'
      fontWeight='600'>
      <svg width='14' height='14' viewBox='0 0 14 14' aria-hidden='true'>
        <motion.path
          d='M2.5 7.5l3 3 6-7'
          fill='none'
          stroke='currentColor'
          strokeWidth='2'
          strokeLinecap='round'
          strokeLinejoin='round'
          initial={animate ? { pathLength: 0 } : false}
          animate={{ pathLength: 1 }}
          transition={{ delay: 0.15, duration: 0.4 }}
        />
      </svg>
      Accepted
    </Flex>
  );
}

const primaryButtonStyle = {
  bg: colors.primary,
  color: 'white',
  _hover: { bg: colors.primaryHover },
  _active: { bg: colors.primaryHover },
};

/**
 * Shows the file and link offers that other players send us, one at a time (oldest first), with
 * Accept and Decline buttons. Closing the popup only hides it: the offer stays pending until it is
 * answered or expires, and a button in the corner of the screen brings the popup back.
 *
 * Accepting starts the download (or opens the link) right away, then shows a confirmation with a
 * button to try again, in case the browser blocked it.
 *
 * Also tells the player when an offer sent to them expires or is canceled.
 */
export default function IncomingFileOfferPopup(): JSX.Element {
  const townController = useTownController();
  const offers = useIncomingFileOffers();
  const players = usePlayers();
  const toast = useToast();
  const prefersReducedMotion = useReducedMotion() ?? false;
  const animate = !prefersReducedMotion;
  const offer: FileOffer | undefined = offers[0];
  const [isHidden, setIsHidden] = useState(false);
  const [isResponding, setIsResponding] = useState(false);
  const [now, setNow] = useState(Date.now());
  // The accepted offer stays here after the townService drops it from our pending offers, so that
  // its
  // confirmation can still be shown
  const [acceptedOffer, setAcceptedOffer] = useState<FileOffer>();

  const isOfferOpen = offer !== undefined && !isHidden && acceptedOffer === undefined;
  const isOpen = isOfferOpen || acceptedOffer !== undefined;
  const offerID = offer?.id;

  // Show each new offer, even if the previous one was hidden
  useEffect(() => {
    setIsHidden(false);
  }, [offerID]);

  // Typing into the popup should not move our character
  useEffect(() => {
    if (isOpen) {
      townController.pause();
    } else {
      townController.unPause();
    }
  }, [townController, isOpen]);

  // Only tick while an offer is visible, so a hidden popup does not re-render every second
  useEffect(() => {
    if (!isOfferOpen) {
      return;
    }
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [isOfferOpen]);

  const senderName = useCallback(
    (senderID: PlayerID) =>
      players.find(eachPlayer => eachPlayer.id === senderID)?.userName ?? 'A player',
    [players],
  );

  useEffect(() => {
    const notifyIfEnded = (updatedOffer: FileOffer) => {
      if (updatedOffer.recipientID !== townController.userID) {
        return;
      }
      if (updatedOffer.status === 'expired') {
        toast({ title: `Offer from ${senderName(updatedOffer.senderID)} expired`, status: 'info' });
      } else if (updatedOffer.status === 'canceled') {
        toast({
          title: `Offer from ${senderName(updatedOffer.senderID)} was canceled`,
          status: 'info',
        });
      }
    };
    townController.addListener('fileOfferUpdated', notifyIfEnded);
    return () => {
      townController.removeListener('fileOfferUpdated', notifyIfEnded);
    };
  }, [townController, toast, senderName]);

  const showError = useCallback(
    (title: string, err: unknown) => {
      if (err instanceof Error) {
        toast({ title, description: err.toString(), status: 'error' });
      } else {
        console.trace(err);
        toast({ title: 'Unexpected Error', status: 'error' });
      }
    },
    [toast],
  );

  /** Downloads the accepted file or opens the accepted link */
  const openAccepted = useCallback(
    async (accepted: FileOffer) => {
      try {
        if (accepted.link) {
          window.open(accepted.link, '_blank', 'noopener,noreferrer');
        } else if (accepted.fileID) {
          startDownload(await townController.getFileDownloadURL(accepted.fileID));
          toast({
            title: 'Download started',
            description: `${accepted.fileName} · ${formatFileSize(accepted.size)}`,
            status: 'success',
          });
        }
      } catch (err) {
        showError('Unable to download file', err);
      }
    },
    [townController, toast, showError],
  );

  const accept = useCallback(async () => {
    if (!offer) {
      return;
    }
    // Checked before accepting, so that a link we refuse to open is not marked as accepted
    if (offer.link && !isWebLink(offer.link)) {
      toast({
        title: 'Unable to accept offer',
        description: 'Only http and https links can be opened',
        status: 'error',
      });
      return;
    }
    setIsResponding(true);
    try {
      await townController.respondToFileOffer(offer.id, 'accepted');
      setAcceptedOffer(offer);
      await openAccepted(offer);
    } catch (err) {
      showError('Unable to accept offer', err);
    } finally {
      setIsResponding(false);
    }
  }, [offer, townController, toast, showError, openAccepted]);

  const decline = useCallback(async () => {
    if (!offer) {
      return;
    }
    setIsResponding(true);
    try {
      await townController.respondToFileOffer(offer.id, 'declined');
    } catch (err) {
      showError('Unable to decline offer', err);
    } finally {
      setIsResponding(false);
    }
  }, [offer, townController, showError]);

  const close = useCallback(() => {
    if (acceptedOffer) {
      setAcceptedOffer(undefined);
    } else {
      setIsHidden(true);
    }
  }, [acceptedOffer]);

  const shownOffer = acceptedOffer ?? offer;
  const isLink = shownOffer?.link !== undefined;
  const sender = shownOffer ? senderName(shownOffer.senderID) : '';

  return (
    <>
      {offer && isHidden && !acceptedOffer && (
        <motion.div
          style={{ position: 'fixed', bottom: 16, right: 16, zIndex: 1000 }}
          initial={animate ? { opacity: 0, y: 24, scale: 0.9 } : false}
          // Pulses a few times so that a hidden offer is not forgotten
          animate={
            animate ? { opacity: 1, y: 0, scale: [1, 1.08, 1] } : { opacity: 1, y: 0, scale: 1 }
          }
          transition={{
            scale: { delay: 0.4, duration: 0.9, repeat: 2 },
            default: { duration: 0.3 },
          }}>
          <Button
            {...primaryButtonStyle}
            fontFamily={FILE_SHARING_FONT}
            size='lg'
            borderRadius='full'
            boxShadow='lg'
            onClick={() => setIsHidden(false)}>
            Incoming file ({offers.length})
          </Button>
        </motion.div>
      )}
      <Modal
        isOpen={isOpen}
        onClose={close}
        isCentered
        size='lg'
        motionPreset={animate ? 'scale' : 'none'}>
        <ModalOverlay bg='rgba(15, 23, 42, 0.45)' backdropFilter='blur(2px)' />
        <ModalContent
          fontFamily={FILE_SHARING_FONT}
          borderRadius='2xl'
          boxShadow='2xl'
          overflow='hidden'
          mx={4}>
          {shownOffer && (
            <motion.div
              // Re-keyed when the offer is accepted, so the confirmation springs in over the offer
              key={acceptedOffer ? `accepted-${shownOffer.id}` : shownOffer.id}
              initial={animate ? { opacity: 0, scale: 0.94, y: 8 } : false}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 22 }}>
              {acceptedOffer && animate && <ConfettiBurst />}
              <ModalHeader pt={7} px={8} pb={0}>
                <Text fontSize='2xl' fontWeight='700' color={colors.ink} lineHeight='short'>
                  {acceptedOffer
                    ? `${isLink ? 'Link' : 'File'} received`
                    : `${sender} is handing you ${isLink ? 'a link' : 'a file'}`}
                </Text>
                <Text mt={1} fontSize='md' fontWeight='400' color={colors.muted}>
                  {acceptedOffer
                    ? `${sender} has been notified that you accepted.`
                    : 'Only you can see this offer.'}
                </Text>
              </ModalHeader>
              <ModalCloseButton top={5} right={5} />
              <ModalBody px={8} pt={6} pb={2}>
                <OfferCard offer={shownOffer} animate={animate} />
                {acceptedOffer ? (
                  <Box mt={5}>
                    <AcceptedBadge animate={animate} />
                    <Text mt={2} fontSize='sm' color={colors.muted}>
                      {isLink
                        ? 'The link opened in a new tab. Use the button below if it did not.'
                        : 'Your download has started. Use the button below if it did not.'}
                    </Text>
                  </Box>
                ) : (
                  <>
                    <Text mt={5} fontSize='sm' color={colors.muted}>
                      {isLink
                        ? 'Opens in a new tab after you accept.'
                        : 'Accept to receive a download. Decline to discard the offer.'}
                    </Text>
                    <CountdownBar offer={shownOffer} now={now} />
                  </>
                )}
              </ModalBody>
              <ModalFooter px={8} pt={4} pb={7} gap={3}>
                {acceptedOffer ? (
                  <Button
                    {...primaryButtonStyle}
                    size='lg'
                    onClick={() => openAccepted(acceptedOffer)}>
                    {isLink ? '↗ Open link' : '↓ Download'}
                  </Button>
                ) : (
                  <>
                    <Button
                      variant='outline'
                      size='lg'
                      borderColor={colors.border}
                      color={colors.ink}
                      onClick={decline}
                      isDisabled={isResponding}>
                      Decline
                    </Button>
                    <Button
                      {...primaryButtonStyle}
                      size='lg'
                      onClick={accept}
                      isLoading={isResponding}>
                      {isLink ? 'Accept link' : 'Accept file'}
                    </Button>
                  </>
                )}
              </ModalFooter>
            </motion.div>
          )}
        </ModalContent>
      </Modal>
    </>
  );
}
