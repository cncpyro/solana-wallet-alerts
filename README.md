# Solana Wallet Alerts

Set a dollar goal for the SOL in your wallet. The app combines the confirmed mainnet balance with the live SOL/USD price and sends an Android notification when the value falls below the goal.

## Install and try it

[Download the Android APK](https://github.com/cncpyro/solana-wallet-alerts/releases/download/v1.0.0/solana-wallet-alerts.apk) from the [verified release](https://github.com/cncpyro/solana-wallet-alerts/releases/tag/v1.0.0). The installer supports `arm64-v8a` phones and `x86_64` Android emulators.

1. Use an Android phone with a Mobile Wallet Adapter wallet, or install the official [Solana Mobile Fake Wallet APK](https://github.com/solana-mobile/mobile-wallet-adapter/releases/tag/v2.2.0) in a fresh emulator.
2. Open Solana Wallet Alerts, select **Connect wallet**, and approve the wallet request.
3. Enter a dollar goal. In a fresh Fake Wallet with a zero SOL balance, enter **50.00** to see a live shortfall.
4. Select **Sign alert settings**, approve the message in the wallet, and allow Android notifications. Open the notification shade to see the result.
5. Use **Check now** for an immediate refresh. Android schedules background checks based on device and battery conditions.

## How CoinGecko API is used

The server endpoint requests the CoinGecko SOL/USD quote and its source timestamp. The app uses that price to calculate the wallet's USD value, the SOL needed for a goal, and whether to send an alert. The quote service rejects stale data. The app credits CoinGecko next to the displayed price and links to the source.

The quote service sends no wallet information to CoinGecko. The CoinGecko credential is stored in the server environment. The public Android configuration contains the price service URL.

## How Solana Mobile is used

This project started with Solana Mobile's official `expo-kit-wallet` template during the Long Tail build window. It uses Mobile Wallet Adapter to connect to an Android wallet and sign the specific alert settings. The app verifies that signature against the connected address before saving the settings on the device. It reads the confirmed SOL balance directly from Solana mainnet. The signing request approves a local setting and requires no deposit or transaction fee.

The new work includes the balance-goal screen, CoinGecko service, signed local alert settings, Android notifications, and the clean-install emulator test.

## Build from source

Prerequisites are Node.js 24, npm, JDK 17, and the Android SDK with `ANDROID_HOME` set. Use the Android Studio SDK Manager to install the platform and build tools requested by the Expo prebuild.

```sh
npm ci
node --experimental-strip-types --test test/wallet-goal.test.mjs price-api/worker.test.mjs
npx tsc --noEmit
npx expo prebuild --platform android --no-install
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
```

On Windows, run `gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64` from the generated `android` folder. The release APK is at `android/app/build/outputs/apk/release/app-release.apk`.

The app uses the hosted price service by default. See [`.env.example`](.env.example) for the optional development override and the name of the server-side environment variable. Deploy `price-api/worker.mjs` as a Worker and configure `COINGECKO_PRO_API_KEY` on the server when hosting your own service.

## Screens from the emulator test

| Live Solana balance and CoinGecko price | Wallet-approved goal | Android notification |
| --- | --- | --- |
| <img src="https://github.com/cncpyro/solana-wallet-alerts/releases/download/v1.0.0/01-live-balance.png" alt="Live Solana balance and attributed CoinGecko quote" width="220"> | <img src="https://github.com/cncpyro/solana-wallet-alerts/releases/download/v1.0.0/02-signed-goal.png" alt="Signed fifty-dollar wallet goal" width="220"> | <img src="https://github.com/cncpyro/solana-wallet-alerts/releases/download/v1.0.0/03-android-notification.png" alt="Native Android wallet balance notification" width="220"> |
