// Screen on summary: adds to what Backtalk says when the screen turns on.
//
// Backtalk's own choices, such as the time, are in Verbosity > Screen on and
// off. This adds two things after them: the battery level, but only when it is
// low, and how many notifications arrived while the screen was off.

export const manifest = {
  id: "screen-on-summary",
  name: "Screen on summary",
  version: "1.0",
  author: "Quin Gillespie",
  description:
    "When the screen turns on, says the battery level if it's low and how many notifications " +
    "arrived while the screen was off.",
  minBuild: 588,
  permissions: ["speech", "notifications", "screenOff"],
  settings: [
    {
      key: "battery",
      type: "number",
      title: "Say the battery level at or below this percent",
      summary: "0 never says it, and 100 always does. It isn't said while charging.",
      default: 20,
    },
    {
      key: "notifications",
      type: "switch",
      title: "Say how many notifications arrived",
      default: true,
    },
    {
      key: "apps",
      type: "switch",
      title: "Say which apps they came from",
      default: true,
    },
  ],
};

// The most apps to name, so a busy night doesn't make a long announcement.
const MAX_APPS = 4;

const setting = (key, fallback) => {
  const value = backtalk.settings.get(key);
  return value === undefined || value === null ? fallback : value;
};

// App name to how many notifications it sent while the screen was off.
let missed = new Map();

backtalk.onNotificationPosted((info) => {
  if (info.toast || backtalk.device.screenOn()) return;
  const app = info.app || info.package || "";
  missed.set(app, (missed.get(app) || 0) + 1);
});

const batteryPart = () => {
  const limit = Number(setting("battery", 20));
  if (!(limit > 0)) return "";
  const { level, charging } = backtalk.device.battery();
  if (level === null || level === undefined || charging || level > limit) return "";
  return `Battery ${level} percent`;
};

const notificationsPart = () => {
  if (setting("notifications", true) === false || missed.size === 0) return "";
  const total = [...missed.values()].reduce((sum, count) => sum + count, 0);
  const summary = total === 1 ? "1 new notification" : `${total} new notifications`;
  if (setting("apps", true) === false) return summary;
  const apps = [...missed.entries()].filter(([app]) => app).sort((a, b) => b[1] - a[1]);
  if (apps.length === 0) return summary;
  const named = apps.slice(0, MAX_APPS).map(([app, count]) => `${count} from ${app}`);
  if (apps.length > MAX_APPS) named.push("and others");
  return `${summary}: ${named.join(", ")}`;
};

backtalk.onScreenOn((info, text) => {
  const parts = [batteryPart(), notificationsPart()].filter(Boolean);
  missed = new Map();
  if (parts.length === 0) return undefined;
  // What Backtalk says itself, such as the time, comes first, ending in a full stop so the two
  // don't run together.
  const said = (text || "").trim();
  if (said) parts.unshift(said.replace(/\.$/, ""));
  return `${parts.join(". ")}.`;
});
