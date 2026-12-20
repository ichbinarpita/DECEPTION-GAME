import React from 'react';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SettingsHub } from '../src/components/SettingsHub';
import { useThemePalette } from '../src/store/settingsStore';

export default function SettingsScreen() {
  const router = useRouter();
  const palette = useThemePalette();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }}>
      <SettingsHub onClose={() => router.back()} />
    </SafeAreaView>
  );
}
