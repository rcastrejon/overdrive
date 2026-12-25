import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const {configure} = await import('../i18n/core.js');
const {driveName} = await import('./drive-names.js');

// Issue #103: with several USB drives, the number is what tells them apart.
configure(() => ({}), JSON.parse(readFileSync(new URL('../i18n/locales/en.json', import.meta.url), 'utf8')));

test('the name of each drive keeps its number', () => {
  assert.equal(driveName('/mnt/ext1'), 'Extended storage 2');
  assert.equal(driveName('/mnt/usb0'), 'USB drive 1');
  assert.equal(driveName('/data'), 'Internal storage');
});
