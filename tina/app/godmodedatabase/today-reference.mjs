const GOD_MODE_ORIGIN = "https://sellabish.com";
const GOD_MODE_PATH = "/tina/app/godmodedatabase/";
const GOD_MODE_PROJECT = "cstozxwrwbaufyzbetba";
const LOCATOR_RPC = "/rest/v1/rpc/gm_indra_today_locate";
const EXCERPT_RPC = "/rest/v1/rpc/gm_indra_today_reference_excerpt";
const FRAGMENT_PREFIX = "#today-ref=";
const REFERENCE_PATTERN = /^indra-today:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?![\s\S])/;
const SHA256_PATTERN = /^[0-9a-f]{64}(?![\s\S])/;
const ANCHOR_PATTERN = /^W\d{4}-\d{3}(?![\s\S])/;
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})(?![\s\S])/;
const verifiedLocations = new WeakSet();

export class TodayReferenceError extends Error {
  constructor(code) {
    super(code);
    this.name = "TodayReferenceError";
    this.code = code;
  }
}

function captureId(reference) {
  const id = typeof reference === "string" && REFERENCE_PATTERN.exec(reference)?.[1];
  if (!id) throw new TodayReferenceError("invalid_reference");
  return id;
}

export function todayReferenceLink(reference) {
  const id = captureId(reference);
  return `${GOD_MODE_ORIGIN}${GOD_MODE_PATH}${FRAGMENT_PREFIX}indra-today:${id}`;
}

export function referenceFromTodayFragment(fragment) {
  if (typeof fragment !== "string" || !fragment.startsWith(FRAGMENT_PREFIX)) return null;
  const reference = fragment.slice(FRAGMENT_PREFIX.length);
  return REFERENCE_PATTERN.test(reference) ? reference : null;
}

async function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

// The reader can advance to a newer snapshot. The locator's ranges only apply to its pinned snapshot.
export async function exactTodayReferenceExcerpt(location, snapshot) {
  const pinned = location?.levelZero;
  if (!pinned || !snapshot || snapshot.id !== pinned.id || snapshot.version !== pinned.version ||
      typeof snapshot.body_md !== "string" || !isSha256(pinned.sha256) || !isSha256(location.sourceSha256) ||
      !isPositiveInteger(pinned.startChar) || !isPositiveInteger(pinned.endCharExclusive) ||
      pinned.endCharExclusive <= pinned.startChar || pinned.endCharExclusive - pinned.startChar > 4000 ||
      !globalThis.crypto?.subtle) return null;

  if (await sha256(snapshot.body_md) !== pinned.sha256) return null;
  // PostgreSQL substring offsets count Unicode code points from one.
  const characters = Array.from(snapshot.body_md);
  if (pinned.endCharExclusive > characters.length + 1) return null;
  const excerpt = characters.slice(pinned.startChar - 1, pinned.endCharExclusive - 1).join("");
  return await sha256(excerpt) === location.sourceSha256 ? excerpt : null;
}

function isRecord(value, schema, table) {
  return value && value.project_ref === GOD_MODE_PROJECT && value.schema === schema && value.table === table;
}

function isPositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function isOptionalId(value) {
  return value === null || isPositiveInteger(value);
}

function isSha256(value) {
  return typeof value === "string" && SHA256_PATTERN.test(value);
}

function isTimestamp(value) {
  return typeof value === "string" && ISO_TIMESTAMP_PATTERN.test(value) && Number.isFinite(Date.parse(value));
}

function projectImportedSource(source, moments, canonicalTurn) {
  if (
    !isPositiveInteger(source.capture_receipt_id) ||
    !isPositiveInteger(source.review_receipt_id) || source.review_receipt_id === source.capture_receipt_id ||
    typeof source.anchor_id !== "string" || !ANCHOR_PATTERN.test(source.anchor_id) ||
    !isSha256(source.anchor_sha256) ||
    typeof source.codex_thread_id !== "string" || !REFERENCE_PATTERN.test(`indra-today:${source.codex_thread_id}`) ||
    !isPositiveInteger(source.codex_rollout_line) ||
    !isTimestamp(source.authored_at) || !isTimestamp(source.captured_at) ||
    Date.parse(source.authored_at) > Date.parse(source.captured_at) ||
    canonicalTurn !== null || moments.source_moment_id !== null || !isOptionalId(moments.context_moment_id)
  ) throw new TodayReferenceError("unexpected_response");

  return {
    kind: "codex_import",
    captureReceiptId: source.capture_receipt_id,
    reviewReceiptId: source.review_receipt_id,
    anchorId: source.anchor_id,
    anchorSha256: source.anchor_sha256,
    codexThreadId: source.codex_thread_id,
    codexRolloutLine: source.codex_rollout_line,
    authoredAt: source.authored_at,
    capturedAt: source.captured_at,
    contextMomentId: moments.context_moment_id,
  };
}

function projectLocation(result, reference, id, expectedSha256) {
  const { experience, source, level_zero: levelZero, moments, canonical_turn: canonicalTurn } = result;
  const imported = source?.kind === "codex_import";
  if (
    result.schema_version !== 1 || result.reference !== reference ||
    !isRecord(experience, "mini", "experiences") || !isPositiveInteger(experience.id) ||
    !isRecord(source, "mini", imported ? "indra_daybook_receipts" : "indra_today_owner_turns") ||
    (!imported && source.kind !== undefined) || source.client_id !== id ||
    !isSha256(source.sha256) ||
    (expectedSha256 !== null && source.sha256 !== expectedSha256) ||
    !isPositiveInteger(source.job_id) ||
    !isPositiveInteger(source.level_zero_start_char) ||
    !isPositiveInteger(source.level_zero_end_char_exclusive) ||
    source.level_zero_end_char_exclusive <= source.level_zero_start_char ||
    source.level_zero_end_char_exclusive - source.level_zero_start_char > 4000 ||
    !isRecord(levelZero, "mini", "day_books") || !isPositiveInteger(levelZero.id) ||
    !isPositiveInteger(levelZero.version) || typeof levelZero.day !== "string" ||
    !/^\d{4}-\d{2}-\d{2}(?![\s\S])/.test(levelZero.day) ||
    !isSha256(levelZero.sha256) ||
    !isRecord(moments, "mini", "moments") || !isOptionalId(moments.source_moment_id) ||
    !isOptionalId(moments.opening_moment_id) ||
    (canonicalTurn !== null && (
      !isRecord(canonicalTurn, "public", "gm_turns") || !isPositiveInteger(canonicalTurn.id)
    ))
  ) throw new TodayReferenceError("unexpected_response");

  const location = {
    reference,
    experienceId: experience.id,
    sourceSha256: source.sha256,
    jobId: source.job_id,
    levelZero: Object.freeze({
      id: levelZero.id,
      day: levelZero.day,
      version: levelZero.version,
      sha256: levelZero.sha256,
      startChar: source.level_zero_start_char,
      endCharExclusive: source.level_zero_end_char_exclusive,
    }),
    sourceMomentId: moments.source_moment_id,
    openingMomentId: moments.opening_moment_id,
    canonicalTurnId: canonicalTurn?.id ?? null,
  };
  if (imported) location.importedSource = projectImportedSource(source, moments, canonicalTurn);
  verifiedLocations.add(location);
  return Object.freeze(location);
}

function requireGodModePage(godModeApi) {
  if (
    globalThis.location?.origin !== GOD_MODE_ORIGIN ||
    globalThis.location.pathname !== GOD_MODE_PATH ||
    typeof godModeApi !== "function"
  ) throw new TodayReferenceError("god_mode_session_required");
}

async function readOwnerReference(godModeApi, path, id, expectedSha256) {
  let response;
  try {
    response = await godModeApi(path, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      body: JSON.stringify({ p_client_id: id, p_expected_source_sha256: expectedSha256 }),
    });
  } catch (error) {
    const reason = [400, 401, 403].includes(error?.status) ? "access_denied" : "lookup_unavailable";
    throw new TodayReferenceError(reason);
  }
  if ([401, 403].includes(response?.status)) throw new TodayReferenceError("access_denied");
  if (!response?.ok || response.redirected) throw new TodayReferenceError("lookup_unavailable");

  let result;
  try {
    result = await response.json();
  } catch {
    throw new TodayReferenceError("unexpected_response");
  }
  if (result === null) return null;
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new TodayReferenceError("unexpected_response");
  }
  return result;
}

// Pass God Mode's existing authenticated api() closure from its owner page.
export async function resolveTodayReference(reference, godModeApi, expectedSha256 = null) {
  requireGodModePage(godModeApi);
  const id = captureId(reference);
  if (expectedSha256 !== null && !isSha256(expectedSha256)) throw new TodayReferenceError("invalid_sha256");
  const result = await readOwnerReference(godModeApi, LOCATOR_RPC, id, expectedSha256);
  if (result === null) return null;
  return projectLocation(result, reference, id, expectedSha256);
}

export async function readTodayReferenceExcerpt(location, snapshot, godModeApi) {
  if (!verifiedLocations.has(location) || !snapshot) return null;
  const pinned = location.levelZero;
  if (snapshot.id === pinned.id && snapshot.version === pinned.version) {
    return exactTodayReferenceExcerpt(location, snapshot);
  }
  // Only a genuinely newer revision can make the verified pin historical.
  // A conflicting ID, version or body on the pinned revision fails locally.
  if (!isPositiveInteger(snapshot.id) || snapshot.id === pinned.id ||
      !isPositiveInteger(snapshot.version) || snapshot.version <= pinned.version ||
      !globalThis.crypto?.subtle) return null;

  requireGodModePage(godModeApi);
  const result = await readOwnerReference(
    godModeApi, EXCERPT_RPC, captureId(location.reference), location.sourceSha256,
  );
  if (!result) return null;
  const { words } = result;
  const length = pinned.endCharExclusive - pinned.startChar;
  if (result.schema_version !== 1 || result.source_sha256 !== location.sourceSha256 ||
      result.level_zero_sha256 !== pinned.sha256 || typeof words !== "string" ||
      words.length > length * 2) return null;

  const characters = Array.from(words);
  if (characters.length !== length ||
      characters.some(character => character.length === 1 && /[\uD800-\uDFFF]/.test(character))) return null;
  return await sha256(words) === location.sourceSha256 ? words : null;
}
