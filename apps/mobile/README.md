# @deception/mobile (Sprint 3 — Playable Expo Client)

React Native + Expo SDK 58 + Expo Router + Zustand + `react-native-svg` + `socket.io-client` client for **DECEPTION: The Last Facility**.

## Run Locally (4 Browser Tabs or Android Expo Go)

1. Start the authoritative server (binds `0.0.0.0:3001` for both Web and LAN Wi-Fi):
   ```powershell
   pnpm.cmd --filter @deception/server start
   ```
2. Start Expo Web or Expo Go:
   ```powershell
   # Browser (open 4 tabs to test a full match)
   pnpm.cmd --filter @deception/mobile web

   # Android Expo Go on same Wi-Fi (enter PC LAN IP under "Server URL" on Home screen)
   pnpm.cmd --filter @deception/mobile start
   ```
