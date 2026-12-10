import React, { createContext, useContext, useState } from 'react';
import useActiveSinkId from './useActiveSinkId/useActiveSinkId';

/*
 * App-wide state for the video UI. The Twilio starter app also kept its token endpoint,
 * recording rules, connection settings and passcode login here; Covey.Town gets its video
 * token from the towns service instead, so those were removed in the move to Agora.
 */
export interface StateContextType {
  error: Error | null;
  setError(error: Error | null): void;
  /** Kept for the starter app's user menu; Covey.Town has no separate video login */
  user?: { displayName: undefined; photoURL: undefined; passcode?: string };
  signOut?(): Promise<void>;
  isFetching: boolean;
  activeSinkId: string;
  setActiveSinkId(sinkId: string): void;
}

export const stateContext = createContext<StateContextType | null>(null);

export default function AppStateProvider(props: React.PropsWithChildren<unknown>) {
  const [error, setError] = useState<Error | null>(null);
  const [activeSinkId, setActiveSinkId] = useActiveSinkId();

  const contextValue: StateContextType = {
    error,
    setError,
    isFetching: false,
    activeSinkId,
    setActiveSinkId,
  };

  return <stateContext.Provider value={contextValue}>{props.children}</stateContext.Provider>;
}

export function useAppState() {
  const context = useContext(stateContext);
  if (!context) {
    throw new Error('useAppState must be used within the AppStateProvider');
  }
  return context;
}
