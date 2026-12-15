// Written with Claude Code (AI-assisted); transcript available on request
import React, { createContext, useContext, useState } from 'react';

/** App-wide state: an error to show in the error dialog, if there is one */
export interface StateContextType {
  /** Current application error shown in the dialog. */
  error: Error | null;
  /** Updates the displayed error, or clears it with null. */
  setError(error: Error | null): void;
}

export const StateContext = createContext<StateContextType>(null!);

export default function AppStateProvider(props: React.PropsWithChildren<{}>) {
  const [error, setError] = useState<Error | null>(null);
  return (
    <StateContext.Provider value={{ error, setError }}>{props.children}</StateContext.Provider>
  );
}

export function useAppState() {
  const context = useContext(StateContext);
  if (!context) {
    throw new Error('useAppState must be used within the AppStateProvider');
  }
  return context;
}
