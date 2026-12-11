# Android companion — status and plan

## Honest status

The Android companion is **not built** in this version.

The build environment had no Android SDK, no JDK and no `adb`. Without those tools an APK cannot be
compiled, and an Android app that has never been compiled cannot be called working. This project
does not ship untested code and call it done.

What works today on Android:

1. Open `http://<laptop-ip>:8787` in Chrome on the phone. The interface is responsive and works in
   portrait and landscape.
2. Use **Add to home screen**. The manifest is included, so it opens full screen like an app.
3. Sign in with the same owner account. Conversations, memory, routines and device status are shared.
4. Voice input works through Chrome's speech recognition, including the AELI wake word.

What is missing on Android right now:

- Reading phone notifications
- Launching and switching phone applications
- Battery and connectivity data sent to AELI
- Phone media controls
- Sending commands from the phone to the laptop from a native app, without the browser

## What the native app needs

These are Android platform facts, checked before writing this plan:

- **Launching an app** — `PackageManager.getLaunchIntentForPackage()` with an explicit user choice.
  Android 11 and later hides the full app list; declare `<queries>` in the manifest or request
  `QUERY_ALL_PACKAGES` only if the policy allows it.
- **Reading notifications** — `NotificationListenerService` plus the special permission in
  *Settings → Notification access*. The owner must grant it by hand. There is no runtime dialog.
- **Media controls** — `MediaSessionManager` with notification access, or `AudioManager` key dispatch
  while the app is in the foreground.
- **Battery and network** — `BatteryManager` and `ConnectivityManager`. No special permission.
- **Reminders** — `AlarmManager` with `SCHEDULE_EXACT_ALARM`, or WorkManager for approximate times.
- **Tapping or scrolling other apps** — `AccessibilityService`. Play Store policy limits this, so the
  app should stay out of the store, or use only documented intents.
- **Talking to the core** — an OkHttp WebSocket to `/ws?role=device`, the same protocol the Windows
  companion uses. Pairing uses `/api/pair` with the same six digit code.
- **Background work** — a foreground service with a persistent notification. Android stops plain
  background services.

## Design that matches the existing core

The core already accepts any device that pairs and speaks the device protocol. The Android app only
needs to implement the other end:

```
hello  -> { type: "hello", capabilities: {...} }
command <- { type: "command", callId, action, args }
result -> { type: "result", callId, action, args, ok, summary, data }
```

Actions to add on the phone: `open_app`, `switch_app`, `device_status`, `read_notifications`,
`media_control`, `create_reminder`.

The server work is small: add these to `TOOLS` in `server/tools.ts` with a `device: "android"` flag,
and route them to an online Android device the same way `onlineDesktop()` routes Windows.

## Suggested steps

1. Install the SDK: `winget install --id Google.AndroidStudio` and the command line tools.
2. Create a Kotlin project with one activity, a WebSocket client, and a pairing screen.
3. Implement `hello`, the three actions that need no special permission, and a foreground service.
4. Add the notification listener behind an explicit permission screen.
5. Build, install on a phone, and test pairing and one action before adding more.
