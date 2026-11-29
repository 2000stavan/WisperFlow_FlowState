'use strict';
/**
 * What the kiosk lets the exam window do (TASKS 9.3). Plain functions, so they are tested without Electron.
 *
 * The window shows only the Lekhak server it was pointed at: same origin, nothing else. It may use the
 * microphone (and play audio) for that origin only; every other permission, every new window and every
 * download is refused.
 */

/** The server's origin from a URL like "https://lekhak.school.in/join". Throws on anything but http(s). */
function originOf(url) {
  const u = new URL(url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(`Lekhak must be an http(s) address, not ${u.protocol}`);
  return u.origin;
}

/** May the window go to this address? Only pages of the same Lekhak server, and never study mode (A4):
 *  its AI tidying must not be one click away during an exam. */
function allowNavigation(appOrigin, target) {
  try {
    const url = new URL(target);
    return url.origin === appOrigin && !/^\/study(?:\/|$)/i.test(url.pathname);
  } catch {
    return false;
  }
}

const ALLOWED_PERMISSIONS = new Set(['media', 'speaker-selection', 'fullscreen', 'clipboard-sanitized-write']);

/** Electron permission requests: microphone, speakers, full screen (and writing to the clipboard) from Lekhak only. */
function allowPermission(appOrigin, permission, requestingUrl, details = {}) {
  if (!allowNavigation(appOrigin, requestingUrl)) return false;
  if (!ALLOWED_PERMISSIONS.has(permission)) return false;
  if (permission === 'media') {
    // Microphone only: a camera is never needed.
    const types = details.mediaTypes || [];
    return types.every((t) => t === 'audio');
  }
  return true;
}

/**
 * Keys a student could use to leave or inspect the exam window. The invigilator's exit, Ctrl+Alt+Shift+Q,
 * is handled separately. Returns true when the key press must be swallowed.
 */
function blockedKey(input) {
  const key = String(input.key || '').toLowerCase();
  const ctrl = Boolean(input.control || input.meta);
  if (input.alt && key === 'f4') return true; // close window
  if (key === 'f11' || key === 'f12') return true; // leave full screen, developer tools
  if (ctrl && input.shift && (key === 'i' || key === 'j' || key === 'c')) return true; // developer tools
  if (ctrl && ['w', 'n', 't', 'r', 'p', 'o', 's', 'u', 'l'].includes(key)) return true; // close, new, reload, print, open, save, source, address
  if (key === 'f5' || (ctrl && key === 'f5')) return true; // reload (a reload is safe, but not mid-command)
  return false;
}

function isInvigilatorExit(input) {
  return Boolean((input.control || input.meta) && input.alt && input.shift && String(input.key || '').toLowerCase() === 'q');
}

module.exports = { originOf, allowNavigation, allowPermission, blockedKey, isInvigilatorExit };
