import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFonts, BarlowCondensed_700Bold, BarlowCondensed_800ExtraBold } from '@expo-google-fonts/barlow-condensed';
import { JetBrainsMono_500Medium, JetBrainsMono_700Bold } from '@expo-google-fonts/jetbrains-mono';
import { AgreementGate } from '../src/components/AgreementGate';
import { useSettingsStore } from '../src/store/settingsStore';
import { COLORS } from '../src/theme';

interface BoundaryState {
  errorMessage: string | null;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  BoundaryState
> {
  state: BoundaryState = { errorMessage: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { errorMessage: error?.message || 'Unexpected startup error' };
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <View style={styles.errorWrap}>
          <Text style={styles.errorTitle}>DECEPTION // RECOVERY</Text>
          <Text style={styles.errorBody}>{this.state.errorMessage}</Text>
          <Pressable
            style={styles.retryBtn}
            onPress={() => this.setState({ errorMessage: null })}
          >
            <Text style={styles.retryText}>RETRY LAUNCH</Text>
          </Pressable>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function RootLayout() {
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  React.useEffect(() => {
    void hydrateSettings();
  }, [hydrateSettings]);

  // Load tactical display & monospace fonts asynchronously (renders cleanly with fallback immediately)
  useFonts({
    BarlowCondensed_700Bold,
    BarlowCondensed_800ExtraBold,
    JetBrainsMono_500Medium,
    JetBrainsMono_700Bold,
  });

  return (
    <AppErrorBoundary>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <View style={styles.outer}>
          <View style={styles.portraitShell}>
            <AgreementGate>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: COLORS.bg },
                  animation: 'fade',
                }}
              />
            </AgreementGate>
          </View>
        </View>
      </SafeAreaProvider>
    </AppErrorBoundary>
  );
}

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#050608',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    ...(Platform.OS === 'web'
      ? ({ minHeight: '100vh', maxHeight: '100vh' } as object)
      : {}),
  },
  portraitShell: {
    flex: 1,
    width: '100%',
    height: '100%',
    maxWidth: 460,
    backgroundColor: COLORS.bg,
    overflow: 'hidden',
    ...(Platform.OS === 'web'
      ? ({
          boxShadow: '0 0 40px rgba(0,0,0,0.85)',
          borderLeft: '1px solid rgba(148,163,184,0.12)',
          borderRight: '1px solid rgba(148,163,184,0.12)',
        } as object)
      : {}),
  },
  errorWrap: {
    flex: 1,
    backgroundColor: '#0A0B0D',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 14,
  },
  errorTitle: {
    color: '#E63946',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  errorBody: {
    color: '#EDE9E0',
    fontSize: 13,
    textAlign: 'center',
  },
  retryBtn: {
    backgroundColor: '#2EC4B6',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 4,
  },
  retryText: {
    color: '#0A0B0D',
    fontWeight: '900',
    fontSize: 12,
    letterSpacing: 1,
  },
});
