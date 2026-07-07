import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { formatGBP, type Fund } from '@homis/core';
import { getFunds, recordTap, startSession } from '../api';
import { useTapToPay } from '../payments/useTapToPay';

type Phase = 'loading' | 'pickFund' | 'enterAmount' | 'charging' | 'done';

export function CollectScreen() {
  const { connect, charge, connected } = useTapToPay();
  const [funds, setFunds] = useState<Fund[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [fund, setFund] = useState<Fund | null>(null);
  const [amount, setAmount] = useState('');
  const [phase, setPhase] = useState<Phase>('loading');
  const [message, setMessage] = useState<string | null>(null);

  // Boot: load causes, open an invisible session, connect the Tap to Pay reader.
  useEffect(() => {
    (async () => {
      try {
        const [loadedFunds, session] = await Promise.all([getFunds(), startSession()]);
        setFunds(loadedFunds.filter((f) => !f.archived));
        setSessionId(session.id);
        await connect();
        setPhase('pickFund');
      } catch (err) {
        setMessage(err instanceof Error ? err.message : 'Failed to start');
        setPhase('pickFund');
      }
    })();
  }, [connect]);

  const pence = Math.round(Number(amount) * 100);
  const amountValid = Number.isInteger(pence) && pence > 0;

  async function onTap() {
    if (!sessionId || !fund || !amountValid) return;
    setPhase('charging');
    setMessage(null);
    try {
      const result = await charge(sessionId, fund.id, pence);
      if (result.outcome === 'success') {
        // Optimistic record so it lands in the ledger now; webhook is the backstop.
        if (result.providerTxnId) {
          try {
            await recordTap(sessionId, {
              fundId: fund.id,
              amountPence: pence,
              paymentIntentId: result.providerTxnId,
              paymentMethod: 'card_present',
            });
          } catch {
            /* webhook will reconcile durably */
          }
        }
        setMessage(`✓ ${formatGBP(pence)} to ${fund.name} received`);
      } else if (result.outcome === 'cancelled') {
        setMessage('Tap cancelled');
      } else {
        setMessage(`Declined: ${result.reason ?? 'card declined'}`);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setPhase('done');
    }
  }

  function reset() {
    setFund(null);
    setAmount('');
    setMessage(null);
    setPhase('pickFund');
  }

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.brand}>Homis</Text>
        <Text style={styles.reader}>{connected ? 'Tap to Pay ready' : 'Connecting…'}</Text>
      </View>

      {phase === 'loading' && (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
          <Text style={styles.muted}>Starting…</Text>
        </View>
      )}

      {phase === 'pickFund' && (
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.h1}>Choose a cause</Text>
          {funds.map((f) => (
            <Pressable
              key={f.id}
              style={styles.tile}
              onPress={() => {
                setFund(f);
                setPhase('enterAmount');
              }}
            >
              <Text style={styles.tileTitle}>{f.name}</Text>
              {f.restricted ? <Text style={styles.badge}>Ringfenced</Text> : null}
            </Pressable>
          ))}
          {message ? <Text style={styles.error}>{message}</Text> : null}
        </ScrollView>
      )}

      {phase === 'enterAmount' && fund && (
        <View style={styles.body}>
          <Text style={styles.h1}>{fund.name}</Text>
          <View style={styles.amountRow}>
            <Text style={styles.pound}>£</Text>
            <TextInput
              style={styles.amountInput}
              keyboardType="decimal-pad"
              placeholder="0.00"
              value={amount}
              onChangeText={setAmount}
              autoFocus
            />
          </View>
          <Pressable
            style={[styles.cta, !amountValid && styles.ctaDisabled]}
            disabled={!amountValid}
            onPress={onTap}
          >
            <Text style={styles.ctaText}>
              {amountValid ? `Tap to collect ${formatGBP(pence)}` : 'Enter an amount'}
            </Text>
          </Pressable>
          <Pressable onPress={reset}>
            <Text style={styles.link}>Back</Text>
          </Pressable>
        </View>
      )}

      {phase === 'charging' && (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
          <Text style={styles.h1}>Ask the donor to tap</Text>
          <Text style={styles.muted}>Card, phone, or watch on the back of the device</Text>
        </View>
      )}

      {phase === 'done' && (
        <View style={styles.center}>
          <Text style={styles.h1}>{message}</Text>
          <Pressable style={styles.cta} onPress={reset}>
            <Text style={styles.ctaText}>Collect another</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0f1c2e', paddingTop: 56 },
  header: { paddingHorizontal: 24, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { color: '#f4c95d', fontSize: 22, fontWeight: '700' },
  reader: { color: '#9fb3c8', fontSize: 13 },
  body: { padding: 24, gap: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  h1: { color: 'white', fontSize: 26, fontWeight: '700', textAlign: 'center' },
  muted: { color: '#9fb3c8', fontSize: 15, textAlign: 'center' },
  tile: { backgroundColor: '#1b2a41', borderRadius: 14, padding: 20 },
  tileTitle: { color: 'white', fontSize: 18, fontWeight: '600' },
  badge: { color: '#f4c95d', fontSize: 12, marginTop: 4 },
  amountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginVertical: 24 },
  pound: { color: 'white', fontSize: 48, fontWeight: '300' },
  amountInput: { color: 'white', fontSize: 64, fontWeight: '300', minWidth: 160, textAlign: 'center' },
  cta: { backgroundColor: '#f4c95d', borderRadius: 14, padding: 20, alignItems: 'center' },
  ctaDisabled: { opacity: 0.4 },
  ctaText: { color: '#0f1c2e', fontSize: 18, fontWeight: '700' },
  link: { color: '#9fb3c8', textAlign: 'center', marginTop: 16, fontSize: 15 },
  error: { color: '#ff8080', marginTop: 12 },
});
