import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { IAgoraRTCRemoteUser } from 'agora-rtc-sdk-ng';

/** The identity (player ID) of the participant the user clicked to pin, or null */
type SelectedParticipantContextType = [string | null, (identity: string) => void];

export const selectedParticipantContext = createContext<SelectedParticipantContextType>([
  null,
  () => {},
]);

export default function useSelectedParticipant() {
  const [selectedParticipant, setSelectedParticipant] = useContext(selectedParticipantContext);
  return [selectedParticipant, setSelectedParticipant] as const;
}

type SelectedParticipantProviderProps = {
  remoteUsers: IAgoraRTCRemoteUser[];
  children: React.ReactNode;
};

export function SelectedParticipantProvider({
  remoteUsers,
  children,
}: SelectedParticipantProviderProps) {
  const [selectedParticipant, setSelectedParticipantState] = useState<string | null>(null);

  // Clicking the selected participant again un-selects them
  const setSelectedParticipant = useCallback(
    (identity: string) =>
      setSelectedParticipantState(prevIdentity => (prevIdentity === identity ? null : identity)),
    [],
  );

  // If the selected participant leaves the call, clear the selection
  useEffect(() => {
    setSelectedParticipantState(prevIdentity =>
      prevIdentity && !remoteUsers.some(user => String(user.uid) === prevIdentity)
        ? null
        : prevIdentity,
    );
  }, [remoteUsers]);

  return (
    <selectedParticipantContext.Provider value={[selectedParticipant, setSelectedParticipant]}>
      {children}
    </selectedParticipantContext.Provider>
  );
}
