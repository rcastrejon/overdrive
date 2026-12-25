import assert from 'node:assert/strict';
import test from 'node:test';
import {installedDetail} from './chart-detail.js';

test('an installed game says so after its detail', () => {
  assert.equal(installedDetail('317.5K reviews', true, 'Installed'), '317.5K reviews · Installed');
  assert.equal(installedDetail('Metacritic', true, 'Installiert'), 'Metacritic · Installiert');
});

test('a game that is not installed keeps its detail as it is', () => {
  assert.equal(installedDetail('317.5K reviews', false, 'Installed'), '317.5K reviews');
});
