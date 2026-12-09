import assert from 'node:assert/strict';
import test from 'node:test';
import { browserCommand } from './room-browser.mjs';

test('routes explicit typed and transcribed browser commands to a registered page or navigation action', () => {
  assert.deepEqual(browserCommand('Hey, Tina, please open the privacy policy in your browser.'), { action: 'open', page: 'privacy' });
  assert.deepEqual(browserCommand('Open Tina’s browser.'), { action: 'open', page: 'home' });
  assert.deepEqual(browserCommand('Tina, follow the Terms link in your browser'), { action: 'follow', page: 'terms' });
  assert.deepEqual(browserCommand('Read your browser page.'), { action: 'read' });
  assert.deepEqual(browserCommand('Go back in your browser.'), { action: 'back' });
  assert.deepEqual(browserCommand('Find Effective November in your browser'), { action: 'find', query: 'effective november' });
  assert.deepEqual(browserCommand('Close your browser'), { action: 'close' });
});

test('ordinary conversation, similar wake names, and arbitrary navigation stay outside the browser', () => {
  for (const statement of ['Do you have a browser?', 'Use a browser to read a webpage', 'Hey Tinas open your browser.',
    'I said “open your browser”', 'Tina likes privacy policy in your browser.']) {
    assert.equal(browserCommand(statement), undefined);
  }
  assert.deepEqual(browserCommand('Open https://example.org in your browser'), { action: 'unknown' });
  assert.deepEqual(browserCommand('Click the sign-up link in your browser'), { action: 'unknown' });
});
