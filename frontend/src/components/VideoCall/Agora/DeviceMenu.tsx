// Written with Claude Code (AI-assisted); transcript available on request
import { Button, ListSubheader, Menu, MenuItem } from '@material-ui/core';
import SettingsIcon from '@material-ui/icons/Settings';
import React, { useState } from 'react';
import { useAgoraVideo } from './AgoraVideoProvider';

/** Some browsers don't name a device until it has been used, so fall back to a numbered name */
function deviceName(device: MediaDeviceInfo, index: number, kind: string): string {
  return device.label || `${kind} ${index + 1}`;
}

/** The control bar's Devices button: switches camera, microphone and speaker mid-call */
export default function DeviceMenu({ disabled }: { disabled: boolean }): JSX.Element {
  const {
    cameras,
    microphones,
    speakers,
    cameraID,
    microphoneID,
    speakerID,
    selectCamera,
    selectMicrophone,
    selectSpeaker,
  } = useAgoraVideo();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = () => setAnchor(null);

  return (
    <>
      <Button
        onClick={event => setAnchor(event.currentTarget)}
        disabled={disabled}
        startIcon={<SettingsIcon />}
        aria-haspopup='menu'>
        Devices
      </Button>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={close}>
        <ListSubheader>Camera</ListSubheader>
        {cameras.length === 0 && <MenuItem disabled>No cameras found</MenuItem>}
        {cameras.map((device, index) => (
          <MenuItem
            key={device.deviceId}
            selected={device.deviceId === cameraID}
            onClick={() => {
              selectCamera(device.deviceId);
              close();
            }}>
            {deviceName(device, index, 'Camera')}
          </MenuItem>
        ))}
        <ListSubheader>Microphone</ListSubheader>
        {microphones.length === 0 && <MenuItem disabled>No microphones found</MenuItem>}
        {microphones.map((device, index) => (
          <MenuItem
            key={device.deviceId}
            selected={device.deviceId === microphoneID}
            onClick={() => {
              selectMicrophone(device.deviceId);
              close();
            }}>
            {deviceName(device, index, 'Microphone')}
          </MenuItem>
        ))}
        <ListSubheader>Speaker</ListSubheader>
        {speakers.length === 0 && (
          <MenuItem disabled>This browser uses your system&apos;s default speaker</MenuItem>
        )}
        {speakers.map((device, index) => (
          <MenuItem
            key={device.deviceId}
            selected={device.deviceId === speakerID}
            onClick={() => {
              selectSpeaker(device.deviceId);
              close();
            }}>
            {deviceName(device, index, 'Speaker')}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}
