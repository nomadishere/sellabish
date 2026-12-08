const maxBodyLength = 2000;
const maxContextLength = 750;
const address = /^(?:(?:sure|okay|ok|yes|yeah|yep|right|alright|all right)[,.!?]*\s+){0,2}hey(?:\s*,\s*|\s+)codex(?=$|[\s,.:;!?…–—])/iu;
const separators = /^[\s,.:;!?…–—-]+/u;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const receiptStates = new Set(['pending', 'claimed', 'replied', 'failed', 'quiet', 'hold']);

export function isCodexAddress(text) {
  return typeof text === 'string' && address.test(text.trimStart());
}

export function readCodexAddress(text) {
  if (!isCodexAddress(text)) return null;
  const input = text.trimStart();
  return input.replace(address, '').replace(separators, '').trim() || null;
}

function checkedUuid(value, label) {
  if (typeof value !== 'string' || !uuid.test(value)) {
    throw new Error(`A valid Codex ${label} ID is required.`);
  }
  return value.toLowerCase();
}

function readReceipt(data, requestId, sessionId) {
  if (data?.request_id !== requestId || !receiptStates.has(data.state) ||
      (data.state === 'replied' && (typeof data.reply !== 'string' || !data.reply.trim()))) {
    throw new Error('Codex room returned an invalid receipt.');
  }
  const receipt = { requestId, sessionId, state: data.state };
  if (data.state === 'replied') receipt.reply = data.reply;
  if (data.state === 'failed' && data.error === 'usage_unavailable') receipt.error = data.error;
  return receipt;
}

export function createCodexRoom({ api, signedHeaders, fetchImpl = globalThis.fetch }) {
  const rpcBase = api.replace(/\/$/, '') + '/rest/v1/rpc/';

  async function rpc(name, body, signal) {
    signal?.throwIfAborted();
    const headers = new Headers(await signedHeaders());
    signal?.throwIfAborted();
    if (!headers.has('authorization')) throw new Error('Sign in to send a request to Codex.');
    headers.set('Content-Type', 'application/json');
    const response = await fetchImpl(rpcBase + name, {
      method: 'POST', headers, body: JSON.stringify(body), signal,
      cache: 'no-store', redirect: 'error', credentials: 'omit',
    });
    signal?.throwIfAborted();
    if (!response.ok) {
      throw Object.assign(new Error(`Codex room request failed (${response.status}).`), { status: response.status });
    }
    let data;
    try {
      data = await response.json();
    } catch {
      signal?.throwIfAborted();
      throw new Error('Codex room returned an invalid receipt.');
    }
    signal?.throwIfAborted();
    return data;
  }

  return {
    async post(text, { requestId, sessionId, context = '', signal } = {}) {
      const request = readCodexAddress(text);
      if (!request) throw new Error('Start with “Hey Codex” and say what you want Codex to do.');
      const id = checkedUuid(requestId, 'request');
      const session = checkedUuid(sessionId, 'session');
      if (typeof context !== 'string' || [...context.trim()].length > maxContextLength) {
        throw new Error('Codex context accepts up to 750 characters.');
      }
      if ([...request].length > maxBodyLength) {
        throw new Error('Codex accepts a question of up to 2,000 characters.');
      }
      const data = await rpc('gm_tina_voice_codex_enqueue', {
        p_session: session, p_request: id, p_message: request, p_context: context.trim(),
      }, signal);
      return readReceipt(data, id, session);
    },

    async poll(receipt, { signal } = {}) {
      const requestId = checkedUuid(receipt?.requestId, 'request');
      const sessionId = checkedUuid(receipt?.sessionId, 'session');
      const data = await rpc('gm_tina_voice_codex_status', {
        p_session: sessionId, p_request: requestId,
      }, signal);
      return readReceipt(data, requestId, sessionId);
    },
  };
}
