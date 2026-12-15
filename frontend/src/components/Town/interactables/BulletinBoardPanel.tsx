// AI-assistance disclaimer: Developed with OpenAI Codex assistance.
// Written with Claude Code (AI-assisted); transcript available on request
import {
  Box,
  Button,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  Input,
  Progress,
  Select,
  Stack,
  Text,
  Textarea,
} from '@chakra-ui/react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import BulletinBoardAreaController from '../../../classes/interactable/BulletinBoardAreaController';
import { useInteractable } from '../../../classes/TownController';
import useTownController from '../../../hooks/useTownController';
import { BulletinPost } from '../../../types/CoveyTownSocket';
import BulletinBoard from './BulletinBoard';
import BulletinBoardPost from './BulletinBoardPost';
import {
  FILE_ACCEPT,
  fileValidationError,
  linkValidationError,
} from '../../SocialSidebar/fileSenderValidation';
import { BULLETIN_BOARD_FONT, bulletinBoardColors as colors } from './bulletinBoardTheme';

// These mirror the townService limits in BulletinBoardArea.ts, which enforces them again.
const MAX_BOARD_POSTS = 25;
const MAX_POST_TITLE_LENGTH = 80;
const MAX_POST_TEXT_LENGTH = 280;
const MAX_POST_LINK_LENGTH = 2048;
const BOARD_FULL_MESSAGE = 'This board is full. Delete an old post first.';

function BoardContents({ controller }: { controller: BulletinBoardAreaController }): JSX.Element {
  const town = useTownController();
  const [posts, setPosts] = useState<BulletinPost[]>(controller.posts);
  const [composing, setComposing] = useState(controller.posts.length === 0);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [kind, setKind] = useState('file');
  const [url, setURL] = useState('');
  const [file, setFile] = useState<File>();
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>();
  const submitting = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [error, setError] = useState('');
  useEffect(() => {
    setPosts(controller.posts);
    controller.addListener('postsChange', setPosts);
    return () => {
      controller.removeListener('postsChange', setPosts);
    };
  }, [controller]);

  const createPost = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setError('');
    setBusy(true);
    try {
      if (posts.length >= MAX_BOARD_POSTS) throw new Error(BOARD_FULL_MESSAGE);
      const body = text.trim();
      const heading = title.replace(/\s+/g, ' ').trim();
      if (!heading || heading.length > MAX_POST_TITLE_LENGTH)
        throw new Error(`Use a title between 1 and ${MAX_POST_TITLE_LENGTH} characters.`);
      if (kind === 'file' || kind === 'image') {
        if (!file) throw new Error('Choose a file.');
        const invalid = fileValidationError(file);
        if (invalid) throw new Error(invalid);
        if (kind === 'image' && !file.type.startsWith('image/'))
          throw new Error('Choose a PNG, JPEG, or GIF image.');
        setUploadProgress(0);
        const uploaded = await town.uploadFile(file, fraction => {
          if (mounted.current) setUploadProgress(Math.round(fraction * 100));
        });
        if (!mounted.current) return;
        await controller.createPost(heading, { type: 'file', fileID: uploaded.id }, body);
      } else {
        const link = url.trim();
        const invalid = linkValidationError(link);
        if (invalid) throw new Error(invalid);
        if (link.length > MAX_POST_LINK_LENGTH)
          throw new Error(`Links can be at most ${MAX_POST_LINK_LENGTH} characters.`);
        await controller.createPost(heading, { type: 'link', url: link }, body);
      }
      if (!mounted.current) return;
      setTitle('');
      setText('');
      setURL('');
      setFile(undefined);
      setKind('file');
      setComposing(false);
      if (fileInput.current) fileInput.current.value = '';
    } catch (err) {
      if (mounted.current) setError(String(err instanceof Error ? err.message : err));
    } finally {
      submitting.current = false;
      if (mounted.current) {
        setBusy(false);
        setUploadProgress(undefined);
      }
    }
  };
  const deletePost = async (postID: string) => {
    setBusy(true);
    setError('');
    try {
      await controller.deletePost(postID);
    } catch (err) {
      if (mounted.current) setError(String(err instanceof Error ? err.message : err));
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  const download = async (fileID: string) => {
    setError('');
    try {
      const link = document.createElement('a');
      link.href = await town.getFileDownloadURL(fileID);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      if (mounted.current) setError(String(err instanceof Error ? err.message : err));
    }
  };
  return (
    <Stack spacing={5}>
      <HStack justify='space-between'>
        <Text fontSize='sm' color={colors.surface} fontWeight='bold'>
          {posts.length}/{MAX_BOARD_POSTS} posts
        </Text>
        <Button
          size='sm'
          isDisabled={busy || (!composing && posts.length >= MAX_BOARD_POSTS)}
          onClick={() => setComposing(value => !value)}>
          {composing ? 'Cancel' : 'New post'}
        </Button>
      </HStack>
      {posts.length >= MAX_BOARD_POSTS && (
        <Text role='status' bg={colors.surface} p={3} fontSize='sm' color={colors.danger}>
          {BOARD_FULL_MESSAGE}
        </Text>
      )}
      {error && (
        <Text
          role='alert'
          color={colors.danger}
          bg={colors.surface}
          p={3}
          borderWidth='1px'
          borderColor={colors.danger}>
          {error}
        </Text>
      )}
      {composing && (
        <Box
          as='form'
          bg={colors.surface}
          borderWidth='2px'
          borderColor={colors.frame}
          p={4}
          boxShadow='3px 3px 0 rgba(55, 34, 16, 0.25)'
          borderBottomWidth='1px'
          pb={4}
          onSubmit={(event: React.FormEvent) => {
            event.preventDefault();
            createPost();
          }}>
          <fieldset disabled={busy}>
            <Stack spacing={3}>
              <FormControl>
                <FormLabel htmlFor='board-title' fontSize='sm'>
                  Title
                </FormLabel>
                <Input
                  id='board-title'
                  value={title}
                  maxLength={MAX_POST_TITLE_LENGTH}
                  onChange={event => setTitle(event.target.value)}
                />
              </FormControl>
              <FormControl>
                <FormLabel htmlFor='board-text'>Caption (optional)</FormLabel>
                <Textarea
                  id='board-text'
                  placeholder='Add context for your file or link…'
                  value={text}
                  maxLength={MAX_POST_TEXT_LENGTH}
                  resize='vertical'
                  minH='100px'
                  onChange={event => setText(event.target.value)}
                />
                <Text fontSize='xs' color={colors.muted} textAlign='right'>
                  {text.length}/{MAX_POST_TEXT_LENGTH}
                </Text>
              </FormControl>
              <FormControl>
                <FormLabel htmlFor='board-kind' fontSize='sm'>
                  Attachment
                </FormLabel>
                <Select
                  id='board-kind'
                  value={kind}
                  onChange={event => {
                    setKind(event.target.value);
                    setFile(undefined);
                  }}>
                  <option value='image'>Image</option>
                  <option value='file'>File</option>
                  <option value='link'>Link</option>
                </Select>
              </FormControl>
              {kind === 'link' && (
                <FormControl isRequired>
                  <FormLabel htmlFor='board-link'>Link</FormLabel>
                  <Input
                    id='board-link'
                    type='url'
                    value={url}
                    maxLength={MAX_POST_LINK_LENGTH}
                    onChange={event => setURL(event.target.value)}
                  />
                </FormControl>
              )}
              {(kind === 'file' || kind === 'image') && (
                <FormControl isRequired>
                  <FormLabel htmlFor='board-file'>{kind === 'image' ? 'Image' : 'File'}</FormLabel>
                  <Input
                    key={kind}
                    ref={fileInput}
                    id='board-file'
                    type='file'
                    accept={kind === 'image' ? '.png,.jpg,.jpeg,.gif' : FILE_ACCEPT}
                    onChange={event => setFile(event.target.files?.[0])}
                  />
                </FormControl>
              )}
              {uploadProgress !== undefined && (
                <Box role='status'>
                  <Progress
                    value={uploadProgress}
                    aria-label='Upload progress'
                    colorScheme='blue'
                    borderRadius='md'
                  />
                  <Text fontSize='sm' mt={1}>
                    Uploading… {uploadProgress}%
                  </Text>
                </Box>
              )}
              <Button
                type='submit'
                bg={colors.primary}
                color={colors.surface}
                _hover={{ bg: colors.primaryHover }}
                borderRadius='md'
                alignSelf='flex-end'
                isLoading={busy}
                isDisabled={posts.length >= MAX_BOARD_POSTS}>
                Create post
              </Button>
            </Stack>
          </fieldset>
        </Box>
      )}
      {posts.length === 0 && (
        <Text bg={colors.surface} p={4} color={colors.muted}>
          No posts yet. Pin the first one.
        </Text>
      )}
      {posts.map(post => (
        <BulletinBoardPost
          key={post.id}
          post={post}
          busy={busy}
          onDelete={deletePost}
          onDownload={download}
        />
      ))}
    </Stack>
  );
}

export default function BulletinBoardPanel(): JSX.Element {
  const board = useInteractable<BulletinBoard>('bulletinBoard');
  const town = useTownController();
  const ownsPause = useRef(false);
  const releasePause = useCallback(() => {
    if (ownsPause.current) {
      town.unPause();
      ownsPause.current = false;
    }
  }, [town]);
  const closeBoard = useCallback(() => {
    if (board) town.interactEnd(board);
    releasePause();
  }, [board, town, releasePause]);
  useEffect(() => {
    if (!board) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeBoard();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      releasePause();
    };
  }, [board, closeBoard, releasePause]);
  if (!board) return <></>;
  return (
    <Box
      role='dialog'
      aria-label={board.name}
      position='absolute'
      top='64px'
      right='16px'
      zIndex={1400}
      bg={colors.board}
      backgroundImage='radial-gradient(rgba(65, 36, 14, 0.16) 0.7px, transparent 0.7px)'
      backgroundSize='4px 4px'
      color={colors.ink}
      fontFamily={BULLETIN_BOARD_FONT}
      p={4}
      borderWidth='8px'
      borderColor={colors.frame}
      borderRadius='0'
      boxShadow='inset 0 0 0 2px #D3A56E, 5px 5px 0 rgba(40, 24, 12, 0.35)'
      width='500px'
      sx={{
        'button': {
          borderRadius: 0,
          fontFamily: BULLETIN_BOARD_FONT,
          borderWidth: '2px',
          borderColor: colors.frame,
          boxShadow: '2px 2px 0 rgba(55, 34, 16, 0.22)',
        },
        'input, textarea, select': {
          borderRadius: 0,
          borderColor: colors.border,
          bg: colors.surface,
        },
      }}
      maxWidth='calc(100vw - 32px)'
      maxHeight='80vh'
      overflowY='auto'
      onFocusCapture={event => {
        if (!ownsPause.current && !town.paused && event.target.matches('input, textarea, select')) {
          town.pause();
          ownsPause.current = true;
        }
      }}
      onBlurCapture={event => {
        if (
          !(event.relatedTarget instanceof HTMLElement) ||
          !event.currentTarget.contains(event.relatedTarget) ||
          !event.relatedTarget.matches('input, textarea, select')
        )
          releasePause();
      }}>
      <HStack
        justify='space-between'
        align='flex-start'
        mb={4}
        pb={3}
        borderBottom='3px double'
        borderColor={colors.frame}>
        <Heading
          as='h2'
          size='md'
          fontFamily={BULLETIN_BOARD_FONT}
          color={colors.surface}
          textShadow='2px 2px #533823'>
          {board.name}
        </Heading>
        <Button
          size='sm'
          bg={colors.surface}
          color={colors.ink}
          _hover={{ bg: colors.soft }}
          onClick={closeBoard}>
          Close board
        </Button>
      </HStack>
      <BoardContents key={board.id} controller={town.getBulletinBoardController(board.id)} />
    </Box>
  );
}
