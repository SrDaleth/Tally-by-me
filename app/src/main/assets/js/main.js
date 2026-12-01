/*
 * main.js — Start-up. Runs last, after every other file has defined its part.
 */
"use strict";

loadState();
cloudRefresh();
homePeriod();
applyTextScale();
readSys();
applyTheme();
applyNativeActions();
render();
armMidnight();
syncReminders();
syncWidget();
syncBackup();
mirrorNow();
/* signed in, but the notebook on the phone isn't this account's yet (a fetch cut short): fetch it again */
if (CLOUD.signedIn && localOwner() !== CLOUD.uid) {
  cloudClaim();
  render();
} else if (cloudDirty()) cloudPushNow(true); // changes left over from last time (closed before they went up)
if (unreadable)
  askDialog(
    T("data.unreadable.title"),
    unreadableKept ? T("data.unreadable.kept") : T("data.unreadable.notKept"),
    T("common.saveFile"),
    () => saveOut("tally-unreadable-" + today() + ".json", "application/json", unreadable),
    { cancel: T("common.notNow") }
  );
else if (!authRequired() && !permsIntro()) backupNudge();
/* follow the phone's light/dark switch */
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  applyTheme();
  render();
});
/* hooks the Android shell (MainActivity.java) calls, installed last so they never run before the app is ready */
Object.assign(window, {
  tallyBack: goBack,
  tallyOpen: openFromNative,
  tallyResume: onAppResume,
  tallyTheme: onSystemTheme,
  tallySaved: onFileSaved,
  tallyFolder: onFolderPicked,
  tallyRestore: onRestorePicked,
  tallyAutoBackup: onAutoBackup,
  tallyBackedUp: onBackedUp,
  tallyPerms: onPerms,
  tallyPause: () => {
    flushMirror();
    cloudFlush();
  },
  tallyCloudAuth: onCloudAuth,
  tallyCloudSync: onCloudSync,
  tallyCloudPull: onCloudPull,
  tallyCloudBackup: onCloudBackup,
});
/* the page is drawn: the shell ends its launch screen (the logo). Called right away, not from requestAnimationFrame,
   which a still-hidden WebView may never run. */
try {
  if (window.Android && Android.ready) Android.ready();
} catch (e) {}
