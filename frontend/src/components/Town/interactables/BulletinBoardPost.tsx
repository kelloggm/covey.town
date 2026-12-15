// AI-assistance disclaimer: Developed with OpenAI Codex assistance.
// Written with Claude Code (AI-assisted); transcript available on request
import { Box, Button, Heading, HStack, Image, Stack, Text } from '@chakra-ui/react';
import React, { useEffect, useState } from 'react';
import useTownController from '../../../hooks/useTownController';
import { BulletinPost, SharedFile } from '../../../types/CoveyTownSocket';
import { fileTypeLabel, formatFileSize } from '../../FileSharing/fileOfferFormat';
import { BULLETIN_BOARD_FONT, bulletinBoardColors as colors } from './bulletinBoardTheme';
import FileTypeIcon from '../../FileSharing/FileTypeIcon';

/** The authenticated stream supports PDF previews without depending on S3 bucket CORS. */
function Attachment({
  file,
  download,
}: {
  file: SharedFile;
  download: (id: string) => void;
}): JSX.Element {
  const town = useTownController();
  const isImage = file.mimeType.startsWith('image/');
  const isPDF = file.mimeType === 'application/pdf';
  const [open, setOpen] = useState(isImage);
  const [url, setURL] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    let objectURL: string | undefined;
    const abort = new AbortController();
    setURL(undefined);
    setFailed(false);
    async function load() {
      try {
        const result = isPDF
          ? await town.getFilePreview(file.id, abort.signal)
          : await town.getFileDownloadURL(file.id);
        if (!active) return;
        if (typeof result === 'string') setURL(result);
        else {
          objectURL = URL.createObjectURL(result);
          setURL(objectURL);
        }
      } catch {
        if (active) setFailed(true);
      }
    }
    load();
    return () => {
      active = false;
      abort.abort();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [file.id, isPDF, open, town, attempt]);
  return (
    <Stack spacing={2}>
      <HStack
        p={3}
        bg={colors.soft}
        borderWidth='1px'
        borderColor={colors.border}
        borderRadius='lg'>
        <FileTypeIcon mimeType={file.mimeType} size={32} />
        <Box flex={1} minW={0}>
          <Text fontWeight='600' fontSize='sm' overflowWrap='anywhere'>
            {file.fileName}
          </Text>
          <Text fontSize='xs' color={colors.muted}>
            {fileTypeLabel(file.mimeType)} · {formatFileSize(file.size)}
          </Text>
        </Box>
        <Button size='sm' variant='outline' onClick={() => download(file.id)}>
          Download
        </Button>
      </HStack>
      {isPDF && (
        <Button
          size='sm'
          alignSelf='flex-start'
          variant='outline'
          aria-expanded={open}
          onClick={() => setOpen(value => !value)}>
          {open ? 'Hide PDF preview' : 'Preview PDF'}
        </Button>
      )}
      {open && failed && (
        <Box role='status' p={3} bg={colors.soft} borderRadius='md'>
          <Text fontSize='sm' mb={2}>
            The preview could not load. You can retry or download the file.
          </Text>
          <Button size='sm' onClick={() => setAttempt(value => value + 1)}>
            Retry preview
          </Button>
        </Box>
      )}
      {open && !failed && !url && (
        <Text fontSize='sm' role='status' color={colors.muted}>
          Loading preview…
        </Text>
      )}
      {open && !failed && url && isImage && (
        <Image
          src={url}
          alt={file.fileName}
          loading='lazy'
          maxH='300px'
          width='100%'
          objectFit='contain'
          borderRadius='lg'
          bg={colors.soft}
          onError={() => setFailed(true)}
        />
      )}
      {open && !failed && url && isPDF && (
        <Box
          as='iframe'
          title={`Preview ${file.fileName}`}
          src={url}
          width='100%'
          height='360px'
          borderWidth='1px'
          borderColor={colors.border}
          borderRadius='lg'
        />
      )}
    </Stack>
  );
}

export default function BulletinBoardPost({
  post,
  busy,
  onDelete,
  onDownload,
}: {
  post: BulletinPost;
  busy: boolean;
  onDelete: (id: string) => void;
  onDownload: (id: string) => void;
}): JSX.Element {
  const town = useTownController();
  const body = post.body;
  // The plan asks for each post's type alongside its title, author and time
  const postType =
    post.content.type === 'link' ? 'Link' : fileTypeLabel(post.content.file.mimeType);
  return (
    <Box
      as='article'
      position='relative'
      bg={colors.surface}
      borderWidth='1px'
      borderColor={colors.border}
      borderRadius='0'
      p={4}
      pt={5}
      boxShadow='3px 3px 0 rgba(55, 34, 16, 0.25)'>
      <Box
        aria-hidden='true'
        position='absolute'
        top='-4px'
        left='50%'
        width='8px'
        height='8px'
        bg={colors.danger}
        boxShadow='2px 2px 0 rgba(55, 34, 16, 0.35)'
      />
      <Stack spacing={3}>
        <HStack justify='space-between' align='flex-start' spacing={3}>
          <Box minW={0}>
            <Heading as='h3' size='sm' fontFamily={BULLETIN_BOARD_FONT} overflowWrap='anywhere'>
              {post.title}
            </Heading>
            <Text mt={1} fontSize='xs' color={colors.muted} overflowWrap='anywhere'>
              {post.authorName}
              {' · '}
              <Box as='time' dateTime={new Date(post.createdAt).toISOString()}>
                {new Date(post.createdAt).toLocaleString()}
              </Box>
              {' · '}
              <Box as='span' data-testid='post-type' fontWeight='bold'>
                {postType}
              </Box>
            </Text>
          </Box>
          {post.authorID === town.userID && (
            <Button
              size='xs'
              variant='ghost'
              color={colors.danger}
              isDisabled={busy}
              onClick={() => onDelete(post.id)}>
              Delete post
            </Button>
          )}
        </HStack>
        {body && body !== post.title && (
          <Text whiteSpace='pre-wrap' overflowWrap='anywhere'>
            {body}
          </Text>
        )}
        {post.content.type === 'link' && (
          <HStack borderWidth='1px' borderColor={colors.border} borderRadius='lg' p={3}>
            <FileTypeIcon isLink size={32} />
            <Text
              as='a'
              href={post.content.url}
              target='_blank'
              rel='noopener noreferrer'
              color={colors.primary}
              overflowWrap='anywhere'
              fontSize='sm'>
              {post.content.url}
            </Text>
          </HStack>
        )}
        {post.content.type === 'file' && (
          <Attachment file={post.content.file} download={onDownload} />
        )}
      </Stack>
    </Box>
  );
}
