import { checkVoiceQuiet } from './named-wake.ts';

export const faceFashionIntent = Object.freeze({
  subject: 'tina:face:fashion-intent',
  rule_no: 1000573,
  version: 'v1',
  title: 'Tina fashion intent · proposed own rule v1',
  doc_id: 573,
  doc_version: 1,
  doc_md5: '8ba44a9c86996e095867c935f39afb42',
  body_sha256: 'd77236d97be092d8e426d78b1cc7f8dc1ce821f0305ee55f146054d2e9a7352e',
  candidate_sha256: 'edc38eb4098df5ff231731b569403f534e47bd1a071b2f665e61c00a02ac63a4',
  report_sha256: '637c835bf9e074f76a83fcf7ba69e47138de89d6f9aac464fb7ab33aea39f2a0',
  baseline_sha256: '490f4f678274d35bae74250ec659d285f1df919c4104abf1f80ec9cc9bf550bf',
});

type Definition = Omit<typeof faceFashionIntent, 'body_sha256'> & { body_sha256: string };
type Candidate = { rule_no: number; version: string; title: string; body: string };
type FaceTurn = {
  agent: string;
  surface: unknown;
  spec: boolean;
  words: string;
  conversation: string;
};

const faceConversation = 'da93f4e2-21d9-4044-89fc-a80b279c6a36';
const fashionSubject = /\b(?:fashion|hoodies?|garments?|outfits?|clothes|clothing|jackets?|shirts?|wardrobe|(?:a|the|this|that|my) dress(?:es)?|what (?:should|can) i wear|style (?:this|that|my) look)\b/i;
const receipt = (value: unknown) => typeof value === 'string' && value.length <= 160 && value.trim().length > 0;
const turnId = (value: unknown) => typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value);
const sameEvidence = (value: { candidate_sha256?: unknown; report_sha256?: unknown } | undefined, exact: Definition) =>
  value?.candidate_sha256 === exact.candidate_sha256 && value?.report_sha256 === exact.report_sha256;

export async function verifiedFashionActivation(config: string, exact: Definition): Promise<Candidate | undefined> {
  if (config.length > 8000) return;
  try {
    // The activation record comes from trusted admin configuration. The room cannot supply it.
    const activation = JSON.parse(config);
    if (activation?.status !== 'active' || activation.subject !== exact.subject ||
        activation.version !== exact.version || activation.owner_scope !== 'tina:face:owner' ||
        activation.source?.doc_id !== exact.doc_id || activation.source.doc_version !== exact.doc_version ||
        activation.source.doc_md5 !== exact.doc_md5 || !sameEvidence(activation, exact) ||
        activation.sandy_review?.reviewer !== 'Sandy' || activation.sandy_review.decision !== 'clear' ||
        !sameEvidence(activation.sandy_review, exact) || !receipt(activation.sandy_review.receipt) ||
        activation.owner_approval?.channel !== 'text' || activation.owner_approval.decision !== 'approve' ||
        !sameEvidence(activation.owner_approval, exact) || !turnId(activation.owner_approval.turn_id) ||
        activation.restore_point?.baseline_sha256 !== exact.baseline_sha256 || !receipt(activation.restore_point.receipt) ||
        !receipt(activation.risk_note_receipt) ||
        typeof activation.body !== 'string' || activation.body.length !== 535) return;
    const bytes = new TextEncoder().encode(activation.body);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const checksum = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
    if (checksum !== exact.body_sha256) return;
    return { rule_no: exact.rule_no, version: exact.version, title: exact.title, body: activation.body };
  } catch {
    return;
  }
}

export async function loadFaceFashionIntent(
  config: string | undefined, baseUrl: string, request: Request, turn: FaceTurn,
): Promise<Candidate | 'quiet' | undefined> {
  if (!config || turn.agent !== 'Tina' || turn.surface !== 'face' || !turn.spec ||
      turn.conversation !== faceConversation || !fashionSubject.test(turn.words)) return;
  const candidate = await verifiedFashionActivation(config, faceFashionIntent);
  if (!candidate || request.signal.aborted) return;
  const boundedFetch: typeof fetch = (input, init) => fetch(input, {
    ...init, signal: AbortSignal.any([request.signal, AbortSignal.timeout(2000)]),
  });
  const directWake = /^hey(?:\s*,\s*|\s+)tina(?:\s*[,.!?:—-]|$)/i.test(turn.words.trim());
  const quiet = await checkVoiceQuiet(boundedFetch, baseUrl, request, {
    conversation: turn.conversation, context: 'face-preview', agent: 'Tina', message: turn.words,
    ...(directWake && { commitNamedWake: true as const }),
  });
  if (request.signal.aborted) return;
  if (quiet === 'quiet') return 'quiet';
  if (quiet === 'reply') return candidate;
}
