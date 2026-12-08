export type WorkRequest = { kind: 'taskmaster' | 'self_edit'; text: string };
type WorkReceipt = { id: string; state: 'draft' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readWorkRequest(message: string): WorkRequest | undefined {
  const text = message.replace(/^hey[ ,]+tina[\s,.!?:—-]+/i, '');
  const task = /^(?:please\s+)?(?:ask\s+|tell\s+)?taskmaster(?:\s+to\s+|\s*:\s*)([\s\S]+)$/i.exec(text);
  if (task && task[1].trim()) return { kind: 'taskmaster', text: task[1].trim() };
  const edit = /^(?:please\s+)?draft\s+a\s+rule\s+change\s+for\s+yourself(?:\s*:\s*|\s+to\s+)([\s\S]+)$/i.exec(text);
  if (edit && edit[1].trim()) return { kind: 'self_edit', text: edit[1].trim() };
}

export async function saveWorkRequest(
  baseUrl: string,
  caller: Request,
  conversation: string,
  requestId: unknown,
  request: WorkRequest,
): Promise<WorkReceipt | undefined> {
  if (typeof requestId !== 'string' || !uuid.test(requestId) || !uuid.test(conversation) || request.text.length > 2000) return;
  const authorization = caller.headers.get('authorization');
  const apikey = caller.headers.get('apikey');
  if (!authorization || !apikey) return;
  try {
    const response = await fetch(`${baseUrl}/rest/v1/rpc/gm_tina_voice_save_work_draft`, {
      method: 'POST', headers: { authorization, apikey, 'Content-Type': 'application/json' },
      signal: AbortSignal.any([caller.signal, AbortSignal.timeout(4000)]),
      body: JSON.stringify({ p_conversation_id: conversation, p_request_id: requestId, p_kind: request.kind, p_task: request.text }),
    });
    if (!response.ok) return;
    const result = await response.json();
    if (result?.state === 'draft' && typeof result.id === 'string' && uuid.test(result.id)) {
      return { id: result.id, state: result.state };
    }
  } catch { /* An unconfirmed request is never reported as saved. */ }
}
