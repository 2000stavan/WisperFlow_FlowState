'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { originOf, allowNavigation, allowPermission, blockedKey, isInvigilatorExit } = require('../policy.cjs');

const APP = originOf('https://lekhak.school.in/join');

test('the kiosk stays on the Lekhak server', () => {
  assert.equal(APP, 'https://lekhak.school.in');
  assert.ok(allowNavigation(APP, 'https://lekhak.school.in/exam'));
  assert.ok(!allowNavigation(APP, 'https://google.com/search?q=answer'));
  assert.ok(!allowNavigation(APP, 'https://lekhak.school.in.evil.com/'));
  assert.ok(!allowNavigation(APP, 'http://lekhak.school.in/exam')); // not a downgrade to http
  assert.ok(!allowNavigation(APP, 'file:///C:/Windows'));
  assert.ok(!allowNavigation(APP, 'not a url'));
  assert.ok(!allowNavigation(APP, 'https://lekhak.school.in/study'));
  assert.ok(!allowNavigation(APP, 'https://lekhak.school.in/Study/'));
  assert.throws(() => originOf('file:///C:/'), /http\(s\)/);
});

test('microphone for Lekhak only; camera and everything else refused', () => {
  assert.ok(allowPermission(APP, 'media', 'https://lekhak.school.in/exam', { mediaTypes: ['audio'] }));
  assert.ok(!allowPermission(APP, 'media', 'https://lekhak.school.in/exam', { mediaTypes: ['audio', 'video'] }));
  assert.ok(!allowPermission(APP, 'media', 'https://other.site/', { mediaTypes: ['audio'] }));
  assert.ok(allowPermission(APP, 'fullscreen', 'https://lekhak.school.in/exam'));
  for (const p of ['geolocation', 'notifications', 'display-capture', 'clipboard-read', 'openExternal']) {
    assert.ok(!allowPermission(APP, p, 'https://lekhak.school.in/exam'), p);
  }
});

test('keys that leave or inspect the window are swallowed; typing and Space are not', () => {
  assert.ok(blockedKey({ key: 'F4', alt: true }));
  assert.ok(blockedKey({ key: 'F12' }));
  assert.ok(blockedKey({ key: 'I', control: true, shift: true }));
  assert.ok(blockedKey({ key: 'w', control: true }));
  assert.ok(blockedKey({ key: 'p', control: true }));
  assert.ok(!blockedKey({ key: ' ' })); // Space: the command key
  assert.ok(!blockedKey({ key: 'F13' })); // the USB pedal
  assert.ok(!blockedKey({ key: 'a' }));
  assert.ok(!blockedKey({ key: 'Enter' }));
  assert.ok(isInvigilatorExit({ key: 'Q', control: true, alt: true, shift: true }));
  assert.ok(!isInvigilatorExit({ key: 'q', control: true }));
});
