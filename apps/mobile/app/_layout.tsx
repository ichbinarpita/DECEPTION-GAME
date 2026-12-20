import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StyleSheet, View } from 'react-native';
import { useFonts, BarlowCondensed_700Bold, BarlowCondensed_800ExtraBold } from '@expo-google-fonts/barlow-condensed';
import { JetBrainsMono_500Medium, JetBrainsMono_700Bold } from '@expo-google-fonts/jetbrains-mono';
import { AgreementGate } from '../src/components/AgreementGate';
import { useSettingsStore } from '../src/store/settingsStore';
import { COLORS } from '../src/theme';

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
  );
}

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    backgroundColor: '#050608',
    alignItems: 'center',
  },
  portraitShell: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    backgroundColor: COLORS.bg,
  },
});
