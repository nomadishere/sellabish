const recipient = 'codex-ryan';
const maxBodyLength = 2000;
const maxContextLength = 750;
const address = /^hey(?:\s*,\s*|\s+)codex(?=$|[\s,.:;!?…–—])/iu;
const separators = /^[\s,.:;!?…–—-]+/u;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const roomId = /^[1-9][0-9]{0,18}$/;
const receiptStates = new Set(['pending', 'claimed', 'replied', 'failed', 'unavailable']);

export function isCodexAddress(text) {
  return typeof text === 'string' && address.test(text.trimStart());
}

export function readCodexAddress(text) {
  if (!isCodexAddress(text)) return null;
  const input = text.trimStart();
  return input.replace(address, '').replace(separators, '').trim() || null;
}

function requestUuid(value) {
  if (typeof value !== 'string' || !uuid.test(value)) {
    throw new Error('A valid Codex request ID is required.');
  }
  return value.toLowerCase();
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
    async getCapabilities({ signal } = {}) {
      const capabilities = await rpc('gm_tina_target_capabilities', {}, signal);
      return { codex: capabilities?.codex === true };
    },

    async admit(text, { conversationId, signal }) {
      const request = readCodexAddress(text);
      if (!request) throw new Error('Start with “Hey Codex” and say what you want Codex to do.');
      const action = await rpc('gm_tina_named_wake', {
        p_conversation_id: requestUuid(conversationId), p_context_ref: 'managed:codex', p_agent: 'Codex',
        p_message: 'Hey Codex, ' + request, p_commit: true,
      }, signal);
      if (!['reply', 'quiet', 'hold'].includes(action)) throw new Error('Codex wake could not be verified.');
      return action;
    },

    async post(text, { requestId, context = '', signal } = {}) {
      const request = readCodexAddress(text);
      if (!request) throw new Error('Start with “Hey Codex” and say what you want Codex to do.');
      const id = requestUuid(requestId);
      if (typeof context !== 'string' || [...context.trim()].length > maxContextLength) {
        throw new Error('Codex context accepts up to 750 characters.');
      }
      const snapshot = context.trim();
      const body = snapshot ? `${request}\n\nRecent conversation for context:\n${snapshot}` : request;
      if ([...body].length > maxBodyLength) {
        throw new Error('Codex accepts up to 2,000 characters including any context.');
      }
      const messageId = await rpc('gm_ryan_room_post', {
        p_client_id: id, p_recipient: recipient, p_body: body,
      }, signal);
      if (typeof messageId !== 'string' || !roomId.test(messageId)) {
        throw new Error('Codex room returned an invalid post receipt.');
      }
      return { requestId: id, messageId, state: 'pending' };
    },

    async poll(receipt, { signal } = {}) {
      const requestId = requestUuid(receipt?.requestId);
      const messageId = receipt?.messageId;
      if (typeof messageId !== 'string' || !roomId.test(messageId)) {
        throw new Error('A valid Codex post receipt is required.');
      }
      const data = await rpc('gm_tina_target_status', { p_message_id: requestId }, signal);
      // The status RPC keys by the client UUID. The post receipt ID is the room's bigint.
      if (data === null) return { requestId, messageId, state: 'pending' };
      const participant = data.participants?.[0];
      if (data.message_id !== requestId || !Array.isArray(data.participants) || data.participants.length !== 1 ||
          participant?.sender !== recipient || !receiptStates.has(participant.state) ||
          (participant.state === 'replied' && (typeof participant.reply !== 'string' || !participant.reply.trim()))) {
        throw new Error('Codex room returned an invalid status receipt.');
      }
      const status = { requestId, messageId, state: participant.state };
      if (participant.state === 'replied') status.reply = participant.reply;
      return status;
    },
  };
}
