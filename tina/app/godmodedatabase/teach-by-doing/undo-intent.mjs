export const undoPreviewRequest = 'tina-recipe-trial:preview-undo';
export const undoPreviewReady = 'tina-recipe-trial:ready';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const undoIntent = /^(hey[\s,]+tina[\s,.:!?—-]+)?undo[ \t]+that[ \t]+batch[.!?]*$/i;

export function isUndoBatchIntent(text) {
  return undoIntent.test(text.trim());
}

export function undoBatchSource(text, fromComposer, fromAmbient) {
  const match = undoIntent.exec(text.trim());
  if (!match) return;
  if (fromComposer) return 'typed';
  if (!fromAmbient) return 'push-to-talk';
  if (match[1]) return 'named-wake';
}

export function isUndoPreviewMessage(event, peer, origin, expected) {
  return Boolean(peer && event.source === peer && event.origin === origin && event.data === expected);
}

export function readUndoPreviewOwner(event, peer, origin) {
  if (peer && event.source === peer && event.origin === origin && event.data?.type === undoPreviewRequest &&
      typeof event.data.ownerId === 'string' && uuid.test(event.data.ownerId)) return event.data.ownerId;
}
