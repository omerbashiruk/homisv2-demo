import React from 'react';
import { StripeTerminalProvider } from '@stripe/stripe-terminal-react-native';
import { fetchConnectionToken } from './src/api';
import { CollectScreen } from './src/screens/CollectScreen';

/**
 * Root. StripeTerminalProvider owns the SDK lifecycle; `tokenProvider` is how the
 * SDK authenticates — it calls our engine's /terminal/connection_token endpoint.
 */
export default function App() {
  return (
    <StripeTerminalProvider logLevel="verbose" tokenProvider={fetchConnectionToken}>
      <CollectScreen />
    </StripeTerminalProvider>
  );
}
