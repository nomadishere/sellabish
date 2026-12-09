import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import createNamedWakeGate from '../named-wake.js';
import { isUndoBatchIntent, isUndoPreviewMessage, readUndoPreviewOwner, undoBatchSource, undoPreviewReady, undoPreviewRequest } from './undo-intent.mjs';

const face = readFileSync(new URL('../simli-test/face.mjs', import.meta.url), 'utf8');
const ownerId = '00000000-0000-4000-8000-000000000001';
const origin = 'https://fixture.invalid';

test('only the exact undo phrase and an optional direct Tina wake route as a preview', () => {
  for (const message of ['Undo that batch.', 'Hey, Tina, undo that batch!', 'Hey Tina undo that batch']) {
    assert.equal(isUndoBatchIntent(message), true);
  }
  for (const message of ['“undo that batch”', 'Undo that batch and send it', 'Hey Codex, undo that batch',
    'I said undo that batch', 'Please undo that batch', 'undo that batch or save it']) {
    assert.equal(isUndoBatchIntent(message), false);
  }
});

test('same-origin workbench messages are scoped to the actual peer and an exact owner binding', () => {
  const source = {};
  const valid = { source, origin, data: { type: undoPreviewRequest, ownerId } };
  assert.equal(readUndoPreviewOwner(valid, source, origin), ownerId);
  assert.equal(readUndoPreviewOwner(valid, {}, origin), undefined);
  assert.equal(readUndoPreviewOwner(valid, source, 'https://elsewhere.invalid'), undefined);
  assert.equal(readUndoPreviewOwner({ ...valid, data: undoPreviewRequest }, source, origin), undefined);
  assert.equal(isUndoPreviewMessage({ ...valid, data: undoPreviewReady }, source, origin, undoPreviewReady), true);
  assert.equal(isUndoPreviewMessage(valid, source, origin, undoPreviewReady), false);
});

function room({ failArchiveCount = 0 } = {}) {
  const opened = [], model = [], rendered = [], archives = [], logs = [];
  const wakeGate = createNamedWakeGate();
  const sandbox = {
    output: { type: 'portrait' }, turn: null, modeSession: 'fixture-session',
    handsFree: false, earMode: 'off', options: new URLSearchParams(), location: {search: ''},
    reducedMotion: {matches: true}, wakeGate, wakeRoute: 'Tina', quietStatus: 'Quiet',
    microphone: {cancel() {}}, codexRoom: null, history: [], queuedUndoPreview: null, undoArchiveTurn: undefined,
    pointWorkbench: { context() {} }, functions: origin, motion: 'head', isUndoBatchIntent, undoBatchSource,
    async openRecipeUndoPreview(target) { opened.push(target); },
    status() {}, clearWake() {}, interrupt() {}, updatePortraitListening() {}, resampleForSimli() {},
    addLine(speaker, text) { rendered.push([speaker, text]); return {}; },
    saveLine() {}, log(text) { logs.push(text); }, speechSettings: {}, AbortController, AbortSignal, performance, crypto, URLSearchParams,
    async signedHeaders() { return {Authorization: 'Bearer fixture'}; },
    readSession: () => ({a: 'fixture'}),
    workDraftSessionMatches: value => value === 'fixture',
    async fetch(url, options) {
      const input = JSON.parse(options.body);
      if (url.endsWith('op=recipe-undo-preview')) {
        archives.push(input);
        if (archives.length <= failArchiveCount) return {ok: false, status: 503};
        return {ok: true, json: async () => ({ok: true, request_id: input.request_id, input_id: '101', reply_id: '102', reply: 'Fixture Tina preview reply.'})};
      }
      model.push([url, input]);
      return {};
    },
    async *voiceEvents() { yield {t: 'done', reply: 'Fixture response'}; },
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(face.slice(face.indexOf('async function readUndoArchive('), face.indexOf('function interrupt()')), context);
  vm.runInContext(face.slice(face.indexOf('async function sendMessage('), face.indexOf("ui.prompt.addEventListener('submit'")), context);
  return { context, opened, model, rendered, archives, logs, wakeGate };
}

test('the room archives exact typed and directed spoken requests before opening their preview, and preserves normal typed archival', async () => {
  const {context, opened, model, rendered, archives, logs} = room();
  await context.sendMessage('undo that batch', {fromComposer: true});
  await context.sendMessage('Hey Tina, undo that batch.', {fromAmbient: true});
  await context.sendMessage('undo that batch', {fromAmbient: true});
  assert.deepEqual(opened, [context.output, context.output]);
  assert.equal(model.length, 0);
  assert.deepEqual(archives.map(archive => archive.source), ['typed', 'named-wake']);
  assert.equal(new Set(archives.map(archive => archive.request_id)).size, 2);
  assert.deepEqual(rendered.filter(line => line[0] === 'Tina').map(line => line[1]), ['Fixture Tina preview reply.', 'Fixture Tina preview reply.']);
  assert.deepEqual(logs, ['God Brain saved turns #101 and #102.', 'God Brain saved turns #101 and #102.']);
  await context.sendMessage('Can you explain the words undo that batch?', {fromComposer: true});
  assert.equal(model.length, 1);
  assert.equal(model[0][1].commit_room_turn, true);
  assert.equal(model[0][1].room_input, 'text');
  assert.match(model[0][0], /tina-voice\?op=chat$/);
  assert.equal(opened.length, 2);
});

test('push-to-talk retries a lost receipt with the same ID and renders one reply', async () => {
  const {context, opened, archives, model, rendered} = room({failArchiveCount: 1});
  await context.sendMessage('Undo that batch.');
  assert.equal(archives.length, 2);
  assert.deepEqual(archives[0], archives[1]);
  assert.equal(archives[0].source, 'push-to-talk');
  assert.equal(opened.length, 1);
  assert.equal(rendered.filter(line => line[0] === 'Tina').length, 1);
  assert.equal(model.length, 0);
});

test('an unsaved same-room retry preserves the first utterance and ID across punctuation changes', async () => {
  const {context, opened, archives, rendered} = room({failArchiveCount: 2});
  await context.sendMessage('Undo that batch.', {fromComposer: true});
  assert.equal(opened.length, 0);
  await context.sendMessage('Undo that batch!', {fromComposer: true});
  assert.equal(archives.length, 3);
  assert.deepEqual(archives[0], archives[2]);
  assert.equal(rendered[0][1], 'Undo that batch.');
  assert.equal(opened.length, 1);
});

test('quiet keeps a bare exact undo request silent until the real Tina wake', async () => {
  const {context, opened, model, wakeGate} = room();
  await context.sendMessage('be quiet', {fromComposer: true});
  await context.sendMessage('undo that batch', {fromComposer: true});
  await context.sendMessage('undo that batch', {fromAmbient: true});
  assert.equal(wakeGate.isQuiet('Tina'), true);
  assert.equal(opened.length, 0);
  assert.equal(model.length, 0);
  await context.sendMessage('Hey Tina, undo that batch.', {fromAmbient: true});
  assert.equal(wakeGate.isQuiet('Tina'), false);
  assert.equal(opened.length, 1);
  assert.equal(model.length, 0);
});

test('the room bridge waits for the current workbench document, preserves the iframe, and drops a quiet or stale request', async () => {
  let token = 'fixture-token', quiet = false, loads = 0;
  const posts = [], listeners = {};
  let source;
  const frame = {
    hasAttribute: name => name === 'src' && Boolean(source),
    set src(value) { source = value; loads++; },
    contentDocument: {},
    contentWindow: {postMessage(data, targetOrigin) {posts.push({data, targetOrigin});}},
  };
  const context = vm.createContext({
    output: {}, modeSession: 'fixture-session', conversationOwner: ownerId,
    readyTeachDocument: undefined, queuedUndoPreview: undefined,
    visibleTaskmasterResults: new Map(),
    teachFrame: frame, teachWorkbench: {addEventListener() {}, scrollIntoView() {}},
    workDrafts: {hidden: false}, status() {},
    window: {addEventListener(name, callback) {listeners[name] = callback;}},
    location: {origin}, readSession: () => ({a: token}),
    signedHeaders: async () => ({Authorization: 'Bearer ' + token}),
    workDraftSessionMatches: value => value === token, wakeGate: {isQuiet: () => quiet}, wakeRoute: 'Tina',
    isUndoPreviewMessage, undoPreviewReady, undoPreviewRequest,
  });
  vm.runInContext(face.slice(face.indexOf('function loadTeachWorkbench('), face.indexOf('function interrupt()')), context);
  await context.openRecipeUndoPreview(context.output);
  assert.equal(loads, 1);
  assert.equal(posts.length, 0);
  const ready = {source: frame.contentWindow, origin, data: undoPreviewReady};
  listeners.message({...ready, source: {}});
  listeners.message({...ready, origin: 'https://elsewhere.invalid'});
  assert.equal(posts.length, 0);
  listeners.message(ready);
  assert.deepEqual(JSON.parse(JSON.stringify(posts)), [{data: {type: undoPreviewRequest, ownerId}, targetOrigin: origin}]);
  await context.openRecipeUndoPreview(context.output);
  assert.equal(loads, 1);
  assert.equal(posts.length, 2);
  frame.contentDocument = {};
  await context.openRecipeUndoPreview(context.output);
  quiet = true;
  listeners.message(ready);
  assert.equal(posts.length, 2);
  quiet = false;
  frame.contentDocument = {};
  await context.openRecipeUndoPreview(context.output);
  token = 'new-token';
  listeners.message(ready);
  assert.equal(posts.length, 2);
});
