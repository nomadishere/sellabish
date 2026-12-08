const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const turnId = /^[1-9][0-9]{0,18}$/;

export type FaceTurn = {
  p_conversation_id: string;
  p_request_id: string;
  p_input_id: string;
  duplicate: boolean;
  reply?: string;
  replyId?: string;
};

type HeadersMap = Record<string, string>;

async function archiveRpc(url: string, name: string, headers: HeadersMap, body: object, signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(4000);
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST', headers, body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([deadline, signal]) : deadline,
  });
  if (!response.ok) throw new Error('Tina archive request failed');
  return response.json();
}

export async function saveFaceInput(
  url: string, caller: Request, conversation: string, requestId: unknown, words: string, channel: unknown,
): Promise<FaceTurn> {
  const authorization = caller.headers.get('authorization');
  const apikey = caller.headers.get('apikey');
  if (!authorization || !apikey || typeof requestId !== 'string' || !uuid.test(requestId) ||
      !uuid.test(conversation) || (channel !== 'text' && channel !== 'voice')) {
    throw new Error('Tina archive requires a signed room request');
  }
  const data = await archiveRpc(url, 'gm_tina_face_archive_input', { authorization, apikey, 'Content-Type': 'application/json' }, {
    p_conversation_id: conversation, p_request_id: requestId, p_words: words, p_channel: channel,
  }, caller.signal);
  if (typeof data?.input_id !== 'string' || !turnId.test(data.input_id) || typeof data?.duplicate !== 'boolean') {
    throw new Error('Tina archive returned an invalid input receipt');
  }
  const replay = typeof data.reply === 'string' && typeof data.reply_id === 'string' && turnId.test(data.reply_id);
  return {
    p_conversation_id: conversation, p_request_id: requestId, p_input_id: data.input_id, duplicate: data.duplicate,
    ...(replay && { reply: data.reply, replyId: data.reply_id }),
  };
}

export function loadFaceRules(url: string, headers: HeadersMap, turn: FaceTurn, namedWake: boolean, signal: AbortSignal) {
  return archiveRpc(url, 'gm_tina_face_load_for_input', headers, {
    p_conversation_id: turn.p_conversation_id, p_request_id: turn.p_request_id,
    p_input_id: turn.p_input_id, p_named_wake: namedWake,
  }, signal);
}

export async function saveFaceReply(url: string, headers: HeadersMap, turn: FaceTurn, words: string): Promise<string> {
  const result = await archiveRpc(url, 'gm_tina_face_archive_reply', headers, {
    p_conversation_id: turn.p_conversation_id, p_request_id: turn.p_request_id,
    p_input_id: turn.p_input_id, p_words: words,
  });
  if (typeof result?.reply_id !== 'string' || !turnId.test(result.reply_id)) {
    throw new Error('Tina archive returned an invalid reply receipt');
  }
  return result.reply_id;
}
