import { saveFaceInput, saveFaceReply } from './face-archive.ts';
import { checkVoiceQuiet } from './named-wake.ts';

const undoIntent = /^(hey[\s,]+tina[\s,.:!?—-]+)?undo[ \t]+that[ \t]+batch[.!?]*$/i;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const reply = 'I’ll check the saved practice card in Teach by doing. If a batch is available to undo, you can review the preview and confirm there.';

type UndoInput = { message?: unknown; source?: unknown; request_id?: unknown };

export async function archiveRecipeUndoPreview(
  url: string, req: Request, serviceHeaders: Record<string, string>, conversation: string,
) {
  const reject = (status: number, error: string) => ({ status, body: { ok: false, error } });
  if (req.method !== 'POST') return reject(405, 'Undo preview requires a room request.');
  const input: UndoInput | null = await req.json().catch(() => null);
  const message = typeof input?.message === 'string' ? input.message.trim() : '';
  const address = undoIntent.exec(message);
  if (!address || message.length > 120 || typeof input?.request_id !== 'string' || !uuid.test(input.request_id) ||
      (input.source !== 'typed' && input.source !== 'push-to-talk' &&
        (input.source !== 'named-wake' || !address[1]))) {
    return reject(400, 'An explicit undo preview request is required.');
  }
  const channel = input.source === 'typed' ? 'text' : 'voice';
  const directWake = /^hey(?:\s*,\s*|\s+)tina\s*[,.!?:—-]/i.test(message);
  const quiet = await checkVoiceQuiet(fetch, url, req, {
    conversation, context: 'face-preview', agent: 'Tina', message,
    ...(directWake && { commitNamedWake: true as const }),
  });
  if (quiet === 'quiet') return { status: 200, body: { ok: true, quiet: true } };
  if (quiet !== 'reply') return reject(403, 'The signed Tina room is required.');
  try {
    const turn = await saveFaceInput(url, req, conversation, input.request_id, message, channel);
    if (turn.replyId && turn.reply !== reply) return reject(409, 'This room request already has a different reply.');
    // A retry can finish an input-only receipt because the response is deterministic.
    const replyId = turn.replyId || await saveFaceReply(url, serviceHeaders, turn, reply);
    return { status: 200, body: { ok: true, request_id: turn.p_request_id, input_id: turn.p_input_id, reply_id: replyId, reply } };
  } catch {
    return reject(503, 'The undo preview exchange could not be confirmed.');
  }
}
