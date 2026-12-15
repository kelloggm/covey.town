// Written with Claude Code (AI-assisted); transcript available on request
import { Button } from '@material-ui/core';
import MicIcon from '@material-ui/icons/Mic';
import MicOffIcon from '@material-ui/icons/MicOff';
import ScreenShareIcon from '@material-ui/icons/ScreenShare';
import StopScreenShareIcon from '@material-ui/icons/StopScreenShare';
import VideocamIcon from '@material-ui/icons/Videocam';
import VideocamOffIcon from '@material-ui/icons/VideocamOff';
import React from 'react';
import TownSettings from '../../Login/TownSettings';
import ToggleChatButton from '../VideoFrontend/components/Buttons/ToggleChatButton/ToggleChatButton';
import { useAgoraVideo } from './AgoraVideoProvider';
import DeviceMenu from './DeviceMenu';

/** Same as the theme's footerHeight, so the bar keeps the old Twilio bar's size */
const FOOTER_HEIGHT_PX = 72;

/** Screen sharing needs getDisplayMedia, which phones don't have */
function canShareScreen(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;
}

/**
 * The bar at the bottom of the town: chat, microphone, camera, screen sharing, town settings, and
 * Disconnect, which leaves the video call and the town
 */
export default function VideoControls(): JSX.Element {
  const {
    connectionState,
    isAudioEnabled,
    isVideoEnabled,
    isSharingScreen,
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    disconnect,
  } = useAgoraVideo();
  const inCall = connectionState === 'connected';

  return (
    <footer
      style={{
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        height: FOOTER_HEIGHT_PX,
        zIndex: 10,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '1em',
        padding: '0 1.5em',
        background: '#fff',
        boxShadow: '0 -1px 4px rgba(0, 0, 0, 0.15)',
      }}>
      {/* One row that scrolls sideways on narrow screens instead of wrapping */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5em',
          whiteSpace: 'nowrap',
          overflowX: 'auto',
        }}>
        <ToggleChatButton />
        <Button
          onClick={toggleAudio}
          disabled={!inCall}
          startIcon={isAudioEnabled ? <MicIcon /> : <MicOffIcon />}>
          {isAudioEnabled ? 'Mute' : 'Unmute'}
        </Button>
        <Button
          onClick={toggleVideo}
          disabled={!inCall || isSharingScreen}
          startIcon={isVideoEnabled ? <VideocamIcon /> : <VideocamOffIcon />}>
          {isVideoEnabled ? 'Stop Video' : 'Start Video'}
        </Button>
        {canShareScreen() && (
          <Button
            onClick={toggleScreenShare}
            disabled={!inCall}
            startIcon={isSharingScreen ? <StopScreenShareIcon /> : <ScreenShareIcon />}>
            {isSharingScreen ? 'Stop Sharing' : 'Share Screen'}
          </Button>
        )}
        <DeviceMenu disabled={!inCall} />
        <TownSettings />
      </div>
      <Button
        variant='contained'
        color='secondary'
        onClick={disconnect}
        style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
        Disconnect
      </Button>
    </footer>
  );
}
