import { defineBackground } from "wxt/utils/define-background";

export default defineBackground(() => {
  // Phase 0: nothing to do yet. This service worker will own vault
  // sessions (chrome.storage.session), signing requests, and
  // chrome.alarms-driven bridge-status polling.
  console.log("[afw] background service worker started");
});
