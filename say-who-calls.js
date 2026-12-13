// Say who's calling: says the caller's name while the phone rings, again and
// again if you like.
//
// The name comes from the call's notification, which has the contact's name, or
// the number if the caller isn't a contact. So the script needs no access to
// your contacts.

export const manifest = {
  id: "say-who-calls",
  name: "Say who's calling",
  version: "1.0",
  author: "Quin Gillespie",
  description:
    "Says the caller's name while the phone rings, or the number if the caller isn't in your contacts. " +
    "It repeats until you answer or decline, or as many times as you choose.",
  minBuild: 600,
  permissions: ["speech", "notifications", "screenOff"],
  settings: [
    {
      key: "times",
      type: "number",
      title: "How many times to say it",
      summary: "0 says it until you answer or decline.",
      default: 0,
    },
    {
      key: "pause",
      type: "number",
      title: "Seconds between repeats",
      default: 3,
    },
  ],
};

const CHECK_MS = 250;
// How long a call may take to start ringing after its notification.
const RING_WAIT_MS = 1000;

const setting = (key, fallback) => {
  const value = backtalk.settings.get(key);
  const number = value === undefined || value === null || value === "" ? fallback : Number(value);
  return number >= 0 ? number : fallback;
};

const callerOf = (info) => (!info.toast && info.category === "call" && (info.title || "").trim()) || "";

// The call that came in, or null: who calls, how often it was said, whether it has rung, and when
// Backtalk last spoke.
let call = null;
let timer = null;
// What Backtalk would have said for the call.
let announcement = "";

const stop = () => {
  clearInterval(timer);
  timer = null;
  call = null;
  announcement = "";
};

const check = () => {
  const now = Date.now();
  if (!backtalk.device.isRinging()) {
    if (call.rang) {
      stop();
    } else if (now - call.since >= RING_WAIT_MS) {
      // A call you make, or one from an app that rings in its own way.
      if (announcement) backtalk.speak(announcement);
      stop();
    }
    return;
  }
  call.rang = true;
  const times = setting("times", 0);
  if (times > 0 && call.said >= times) return;
  // The pause starts when Backtalk is quiet, so this doesn't talk over what you're reading.
  if (backtalk.isSpeaking()) {
    call.quietSince = now;
    if (call.said > 0) return;
  }
  if (call.said > 0 && now - call.quietSince < setting("pause", 3) * 1000) return;
  // The first time matters most. Backtalk's hint about the notification takes seconds, and
  // interrupting doesn't stop it.
  if (call.said === 0) backtalk.stopSpeech();
  backtalk.speak(call.name);
  call.said++;
  call.quietSince = now;
};

backtalk.onNotificationPosted((info) => {
  const name = callerOf(info);
  if (!name) return;
  if (call) {
    call.name = name;
    return;
  }
  const now = Date.now();
  call = { name, said: 0, rang: false, since: now, quietSince: now };
  timer = setInterval(check, CHECK_MS);
});

// Backtalk's own announcement would say the name a second time. Asking here whether the phone rings
// takes longer than Backtalk waits, so check() says the announcement if it doesn't.
backtalk.onNotification((info, text) => {
  if (!callerOf(info)) return undefined;
  announcement = text;
  return false;
});
