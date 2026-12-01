/*
 * auth.js — Mandatory account authentication (login / register / logout) and cloud sync UI.
 */
"use strict";

let CLOUD = {
  configured: false,
  signedIn: false,
  uid: "",
  email: "",
  username: "",
  busy: false,
  lastSync: 0,
  mode: "login",
  /* set while signing out: the last changes are pushed first, the sign-out follows only once they are up */
  leaving: false,
  /* set while the notebook of the account just signed in is being fetched: nothing is pushed until it is here */
  claiming: false,
  /* a push is on its way (one at a time), another one is wanted after it, and the save the running one carries */
  pushing: false,
  again: false,
  pushSeq: 0,
};
let cloudSyncTimer = null;

/* The notebook on this phone is one (localStorage + the shell's copy), so it records which account it belongs to
   (LS + ":owner", a Firebase uid; "" for a notebook from before sign-in existed). It is pushed only to that account:
   another account's notebook is never uploaded over the signed-in one's. */
function localOwner() {
  try {
    return localStorage.getItem(LS + ":owner") || "";
  } catch (e) {
    return "";
  }
}
function setLocalOwner(uid) {
  try {
    if (uid) localStorage.setItem(LS + ":owner", uid);
    else localStorage.removeItem(LS + ":owner");
  } catch (e) {}
}
const notebookEmpty = s => !s.accounts.length && !s.txns.length && !s.loans.length && !s.assets.length;

/* puts a whole notebook in use (a pulled one, or a blank one) and redraws everything that shows it */
function useNotebook(s) {
  S = s;
  save();
  homePeriod();
  applyTheme();
  syncReminders();
  syncWidget();
}

/* Makes the notebook on this phone the signed-in account's. Already its own: push the latest changes. One from
   before sign-in existed with something in it: it becomes this account's (as it always did) and is pushed. Anything
   else (another account's, or empty): a blank notebook, then this account's own from the cloud. */
function cloudClaim() {
  if (!CLOUD.signedIn || !CLOUD.uid) return;
  clearTimeout(cloudSyncTimer);
  const owner = localOwner();
  if (owner === CLOUD.uid) {
    cloudPushNow(true);
    return;
  }
  if (!owner && !notebookEmpty(S)) {
    setLocalOwner(CLOUD.uid);
    cloudPushNow(true);
    return;
  }
  if (owner) useNotebook(blank()); // another account's: never shown to, nor pushed into, this one
  CLOUD.claiming = true;
  if (Android.cloudPull) Android.cloudPull();
}

function cloudRefresh() {
  if (!(window.Android && Android.cloudStatus)) return;
  try {
    const st = JSON.parse(Android.cloudStatus() || "{}");
    CLOUD.configured = !!st.configured;
    CLOUD.signedIn = !!st.signedIn;
    CLOUD.uid = st.uid || "";
    CLOUD.email = st.email || "";
    CLOUD.username = st.username || "";
  } catch (e) {}
}

function cloudHasShell() {
  return !!(window.Android && Android.cloudStatus);
}

function authRequired() {
  return cloudHasShell() && !CLOUD.signedIn;
}

function cloudLastSyncText() {
  if (!CLOUD.lastSync) return T("cloud.never");
  return new Date(CLOUD.lastSync).toLocaleTimeString(LOC.fmt, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function authFormHtml() {
  const isReg = CLOUD.mode === "register";
  let h =
    '<div class="seg">' +
    [
      ["login", T("cloud.signIn")],
      ["register", T("cloud.register")],
    ]
      .map(
        ([k, label]) =>
          '<button data-act="cloud-mode" data-v="' +
          k +
          '" aria-pressed="' +
          (CLOUD.mode === k) +
          '">' +
          esc(label) +
          "</button>"
      )
      .join("") +
    "</div>";
  if (isReg) {
    h +=
      '<label class="field"><span>' +
      TH("cloud.username") +
      '</span><input id="c-user" type="text" maxlength="40" autocomplete="username" placeholder="' +
      TH("cloud.usernamePh") +
      '"></label>';
  }
  h +=
    '<label class="field"><span>' +
    TH("cloud.email") +
    '</span><input id="c-email" type="email" maxlength="120" autocomplete="email" placeholder="' +
    TH("cloud.emailPh") +
    '"></label>' +
    '<label class="field"><span>' +
    TH("cloud.password") +
    '</span><input id="c-pass" type="password" maxlength="128" autocomplete="' +
    (isReg ? "new-password" : "current-password") +
    '" placeholder="' +
    TH("cloud.passwordPh") +
    '"></label>' +
    '<div class="gap"></div><div class="gap"></div><button class="btn" data-act="cloud-submit"' +
    (CLOUD.busy ? " disabled" : "") +
    ">" +
    TH(isReg ? "cloud.register" : "cloud.signIn") +
    "</button>";
  return h;
}

function authScreenView() {
  cloudRefresh();
  return (
    '<div class="authwrap"><div class="authcard">' +
    '<div class="authbrand"><span class="authlogo" aria-hidden="true">' +
    ic("account") +
    "</span><div><h1>AppTrackerProgress</h1><p>" +
    TH("cloud.subtitle") +
    "</p></div></div>" +
    (!CLOUD.configured
      ? '<div class="card"><p class="muted small" style="margin:0">' + TH("cloud.notConfigured") + "</p></div>"
      : "") +
    authFormHtml() +
    "</div></div>"
  );
}

function cloudSettingsHtml() {
  cloudRefresh();
  if (!cloudHasShell()) return "";
  const status = CLOUD.signedIn ? T("cloud.signedInAs", { name: CLOUD.username || CLOUD.email }) : T("cloud.signIn");
  return (
    '<div class="ssec"><div class="sec">' +
    TH("cloud.title") +
    '</div><div class="card"><p class="muted small" style="margin:0 0 10px">' +
    esc(status) +
    (CLOUD.signedIn ? "<br>" + esc(T("cloud.lastSync", { when: cloudLastSyncText() })) : "") +
    '</p><button class="btn tonal" data-act="cloud-open">' +
    ic("account") +
    TH("cloud.title") +
    "</button></div></div>"
  );
}

function authSheet(mode) {
  cloudRefresh();
  if (mode) CLOUD.mode = mode;
  if (authRequired()) {
    closeSheet();
    render();
    return;
  }
  let h = "";
  if (!cloudHasShell()) {
    h = '<p class="muted small" style="margin:0">' + TH("cloud.noShell") + "</p>";
    openSheet(T("cloud.title"), h);
    return;
  }
  if (CLOUD.signedIn) {
    h +=
      '<div class="card"><h3>' +
      esc(CLOUD.username || CLOUD.email) +
      '</h3><p class="muted small" style="margin:0">' +
      esc(CLOUD.email) +
      "<br>" +
      esc(T("cloud.lastSync", { when: cloudLastSyncText() })) +
      "</p></div>" +
      '<div class="gap"></div><button class="btn" data-act="cloud-push"' +
      (CLOUD.busy ? " disabled" : "") +
      ">" +
      TH("cloud.syncNow") +
      "</button>" +
      '<div class="gap"></div><button class="btn tonal" data-act="cloud-pull"' +
      (CLOUD.busy ? " disabled" : "") +
      ">" +
      TH("cloud.pull") +
      "</button>" +
      '<div class="gap"></div><button class="btn tonal" data-act="cloud-backup"' +
      (CLOUD.busy ? " disabled" : "") +
      ">" +
      TH("cloud.backup") +
      "</button>" +
      '<div class="gap"></div><button class="btn danger" data-act="cloud-logout"' +
      (CLOUD.busy ? " disabled" : "") +
      ">" +
      TH("cloud.logout") +
      "</button>";
    openSheet(T("cloud.title"), h);
    return;
  }
  openSheet(T("cloud.title"), authFormHtml());
}

function submitAuth() {
  if (!cloudHasShell() || CLOUD.busy) return;
  const email = ($("#c-email") ? $("#c-email").value : "").trim(),
    pass = $("#c-pass") ? $("#c-pass").value : "",
    isReg = CLOUD.mode === "register",
    user = isReg && $("#c-user") ? $("#c-user").value.trim() : "";
  if (isReg && user.length < 2) {
    snack(T("cloud.badUsername"));
    return;
  }
  if (!email || !email.includes("@") || pass.length < 6) {
    snack(T("cloud.badInput"));
    return;
  }
  CLOUD.busy = true;
  if (authRequired()) render();
  else authSheet();
  if (isReg) Android.cloudRegister(user, email, pass);
  else Android.cloudLogin(email, pass);
}

/* Changes saved on the phone but not yet in the cloud (LS + ":cloudDirty"): kept across restarts, so a change made
   just before the app was closed still goes up at the next start. */
function cloudDirty() {
  try {
    return localStorage.getItem(LS + ":cloudDirty") === "1";
  } catch (e) {
    return false;
  }
}
function setCloudDirty(on) {
  try {
    if (on) localStorage.setItem(LS + ":cloudDirty", "1");
    else localStorage.removeItem(LS + ":cloudDirty");
  } catch (e) {}
}

/* One push at a time: a push asked for while one is running waits (`again`) and then sends the notebook as it is by
   then. `pushSeq` is the save the running push carries: once it is up, and nothing was saved since, nothing is pending. */
const canPush = () =>
  !!(window.Android && Android.cloudPush) &&
  CLOUD.configured &&
  CLOUD.signedIn &&
  !CLOUD.claiming &&
  localOwner() === CLOUD.uid;
function sendPush() {
  if (CLOUD.pushing) {
    CLOUD.again = true;
    return;
  }
  CLOUD.pushing = true;
  CLOUD.pushSeq = saveSeq;
  Android.cloudPush(JSON.stringify(S));
}

function cloudPushNow(quiet) {
  /* only the account's own notebook goes up, and not while its copy in the cloud is still being fetched */
  if (!canPush()) return;
  if (!quiet) {
    CLOUD.busy = true;
    if ($("#sheet").innerHTML && $("#sheet [data-act='cloud-push']")) authSheet();
  }
  sendPush();
}

function cloudPullNow() {
  if (!(window.Android && Android.cloudPull) || !CLOUD.configured || !CLOUD.signedIn || CLOUD.busy) return;
  CLOUD.busy = true;
  authSheet();
  Android.cloudPull();
}

function cloudBackupNow() {
  if (!(window.Android && Android.cloudBackup) || !CLOUD.configured || !CLOUD.signedIn || CLOUD.busy) return;
  CLOUD.busy = true;
  authSheet();
  const sum = {
    accounts: S.accounts.length,
    txns: S.txns.length,
    loans: S.loans.length,
    assets: S.assets.length,
  };
  Android.cloudBackup(JSON.stringify(S), JSON.stringify(sum));
}

/* how long a sign-out waits for the last changes to go up before asking (offline, each cloud write waits up to 30 s) */
const LEAVE_WAIT = 15000;
let leaveTimer = null;

function cloudLogoutNow() {
  if (!(window.Android && Android.cloudLogout) || CLOUD.busy) return;
  CLOUD.busy = true;
  authSheet();
  clearTimeout(cloudSyncTimer);
  /* the notebook is cleared from the phone on sign-out, so its last changes go up first (onCloudSync signs out) */
  if (canPush()) {
    CLOUD.leaving = true;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => {
      if (!CLOUD.leaving) return;
      CLOUD.leaving = false;
      leaveUnsynced(T("cloud.slow"));
    }, LEAVE_WAIT);
    sendPush(); // a push already running is followed by one with the notebook as it is now
  } else Android.cloudLogout();
}

function signOutNow() {
  CLOUD.busy = true;
  if ($("#sheet").innerHTML) authSheet();
  Android.cloudLogout();
}

/* the last changes didn't go up (an error, or no answer in time): the user decides. Signing out clears the notebook
   from the phone, so the changes not uploaded would be lost: a copy can be saved first. */
function leaveUnsynced(reason) {
  CLOUD.busy = false;
  if ($("#sheet").innerHTML) authSheet();
  askDialog(T("cloud.unsynced.title"), T("cloud.unsynced.text", { reason }), T("cloud.logoutAnyway"), signOutNow, {
    alt: [T("cloud.saveThenLogout"), () => saveBackup(signOutNow)],
  });
}

/* every save (save() in js/state.js): the notebook goes up 1.5 s after the last change, without asking */
const CLOUD_RETRY = 60000; // a failed automatic push is tried again after this long
function cloudAutoSync(delay) {
  if (!canPush()) return;
  setCloudDirty(true);
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(() => {
    cloudSyncTimer = null;
    cloudPushNow(true);
  }, delay || 1500);
}
/* the app goes to the background (window.tallyPause): a push still waiting goes now, before Android may stop the app */
function cloudFlush() {
  if (!cloudSyncTimer) return;
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer = null;
  cloudPushNow(true);
}

function onCloudAuth(raw) {
  CLOUD.busy = false;
  let res = {};
  try {
    res = JSON.parse(raw || "{}");
  } catch (e) {}
  cloudRefresh();
  if (!res.ok) {
    snack(res.message || T("cloud.badInput"));
    if (authRequired()) render();
    else if ($("#sheet").innerHTML) authSheet();
    return;
  }
  if (res.signedIn) {
    snack(T("cloud.authOk"));
    closeSheet();
    cloudClaim();
    if (!permsIntro()) backupNudge();
  } else {
    /* signed out (the last changes are already up): the notebook leaves the phone with the account */
    CLOUD.lastSync = 0;
    CLOUD.claiming = false;
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = null;
    setCloudDirty(false);
    setLocalOwner("");
    useNotebook(blank());
    snack(T("cloud.loggedOut"));
    closeSheet();
    V.screen = "home";
  }
  render();
}

function onCloudSync(raw) {
  let res = {};
  try {
    res = JSON.parse(raw || "{}");
  } catch (e) {}
  CLOUD.pushing = false;
  if (res.ok && saveSeq === CLOUD.pushSeq) setCloudDirty(false);
  if (CLOUD.again) {
    /* asked for while this one ran (a later change, Sync now, sign-out): send the notebook as it is now and answer
       once that one is back */
    CLOUD.again = false;
    sendPush();
    return;
  }
  const wasBusy = CLOUD.busy;
  CLOUD.busy = false;
  if (CLOUD.leaving) {
    CLOUD.leaving = false;
    clearTimeout(leaveTimer);
    if (res.ok) {
      CLOUD.busy = true;
      Android.cloudLogout();
      return;
    }
    /* the changes didn't go up: nothing is cleared unless the user says so */
    leaveUnsynced(res.message || "Error");
    return;
  }
  if (res.ok) {
    CLOUD.lastSync = res.syncedAt || Date.now();
    if (wasBusy) snack(T("cloud.syncOk"));
  } else {
    if (wasBusy) snack(res.message || "Error");
    if (cloudDirty()) cloudAutoSync(CLOUD_RETRY); // offline or a passing error: the changes go up later
  }
  if ($("#sheet").innerHTML && $("#sheet [data-act='cloud-push']")) authSheet();
  if (V.screen === "settings") render();
}

function onCloudPull(raw) {
  CLOUD.busy = false;
  let res = {};
  try {
    res = JSON.parse(raw || "{}");
  } catch (e) {}
  if (!res.ok || !res.state) {
    /* while claiming, pushes stay off (the owner is still not this account): the next start or sign-in tries again */
    snack(res.message || "Error");
    if ($("#sheet").innerHTML && $("#sheet [data-act='cloud-pull']")) authSheet();
    return;
  }
  const claimed = CLOUD.claiming,
    hasRemote =
      (res.state.accounts && res.state.accounts.length) ||
      (res.state.txns && res.state.txns.length) ||
      (res.state.loans && res.state.loans.length) ||
      (res.state.assets && res.state.assets.length);
  CLOUD.claiming = false;
  if (claimed) setLocalOwner(CLOUD.uid); // from here on the notebook on the phone is this account's
  if (hasRemote) {
    useNotebook(migrate(res.state));
    CLOUD.lastSync = Date.now();
    if (!claimed) snack(T("cloud.pullOk"));
  }
  closeSheet();
  render();
}

function onCloudBackup(raw) {
  CLOUD.busy = false;
  let res = {};
  try {
    res = JSON.parse(raw || "{}");
  } catch (e) {}
  snack(res.ok ? T("cloud.backupOk") : res.message || "Error");
  if ($("#sheet").innerHTML && $("#sheet [data-act='cloud-backup']")) authSheet();
}
