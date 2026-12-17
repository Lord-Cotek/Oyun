# Native push (installed iOS + Android apps)

The web app's VAPID web-push works in browsers and the installed PWA, but **not
inside the native WebView**. The installed Capacitor apps use **Firebase Cloud
Messaging (FCM)** instead — FCM delivers to Android directly and to iOS via
APNs, so the server has a single send path.

Everything is wired and **inert until you add credentials** — the web app and
both native apps build and run fine without any of this. Turn it on by doing the
steps below.

## How it flows

1. The installed app registers with FCM and gets a **device token**
   (`components/NativePush.tsx`, via the `FirebaseMessaging` Capacitor plugin).
2. It POSTs the token to **`/api/push/native/register`**, stored in the
   **`NativePushToken`** table.
3. Whenever the server calls `notify(...)`, it also sends via FCM
   (`lib/fcm.ts` → `sendNativeToUser`) to every token for that user, with the
   same title/body and the deep-link `href` in the data payload.
4. Tapping the notification opens that deep link (same anchors as the bell).

## One-time setup

### 1. Firebase project

- Create a Firebase project (or reuse one). Add an **Android app** with package
  `app.cotek.oyun` and an **iOS app** with bundle id `app.cotek.oyun`.
- **Android:** download `google-services.json`.
- **iOS:** download `GoogleService-Info.plist`, and in **Project settings →
  Cloud Messaging → Apple app configuration**, upload your **APNs auth key**
  (`.p8` from the Apple Developer portal) — this is what lets FCM reach iOS.

### 2. Server (Vercel) — one env var

Firebase console → **Project settings → Service accounts → Generate new private
key**. Set the whole JSON as one environment variable on the Oyun Vercel
project:

```
FIREBASE_SERVICE_ACCOUNT = { ...the service-account JSON... }
```

Then run the database migration (Neon SQL editor) — the delta is in
`mobile/NATIVE_PUSH.sql`. Additive and safe to run before deploy.

### 3. Firebase app files (in the repo)

Put `google-services.json` and `GoogleService-Info.plist` in `mobile/firebase/`.
They are not secrets (they only name the Firebase app), so they are committed,
and Codemagic copies them into place on every build. No Codemagic variables
are needed. (The old `GOOGLE_SERVICES_JSON` / `GOOGLE_SERVICE_INFO_PLIST`
base64 variables still work as a fallback.)

The iOS build **fails on purpose** if `GoogleService-Info.plist` is missing:
the push plugin starts Firebase when the app opens, and Firebase closes the
app without that file.

### 4. iOS push capability (automatic in CI)

The iOS project is generated fresh on every build, so
`mobile/scripts/ios_enable_push.py` switches push on each time: the
`aps-environment` entitlement, the remote-notification background mode, and
the AppDelegate hooks that hand the device token to Firebase. Nothing to do in
Xcode.

What Apple needs from you, once:

1. Apple Developer → Identifiers → the App ID → tick **Push Notifications** → Save.
2. Make a **new** App Store provisioning profile for the App ID (the old one
   doesn't include push) and upload it to Codemagic under the same reference
   name (`oyun_app_store`), replacing the old one.
3. Upload your APNs auth key (`.p8`) to Firebase → Project settings → Cloud
   Messaging → this iOS app. One key works for every app on your Apple team.

## Testing

1. Apply `NATIVE_PUSH.sql` in Neon and set `FIREBASE_SERVICE_ACCOUNT` on Vercel.
2. Build the app (Codemagic or Android Studio) with the Firebase config in place.
3. Install on a real device (push doesn't work on the iOS simulator), sign in,
   and accept the notification prompt.
4. From another account, do something that notifies you (send a word, pray,
   write a letter) — a notification should arrive on the lock screen and, when
   tapped, open the exact item.
