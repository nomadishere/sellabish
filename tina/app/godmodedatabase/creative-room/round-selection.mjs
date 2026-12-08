const maxSelectionLength = 1200;

function validEdge(text, offset) {
  return !(offset > 0 && offset < text.length &&
    /[\uD800-\uDBFF]/.test(text[offset - 1]) && /[\uDC00-\uDFFF]/.test(text[offset]));
}

export function selectRoundSummary(round, start = 0, end = round?.summary?.length) {
  const source = round?.summary;
  if (typeof source !== 'string' || !Number.isSafeInteger(round.id) || round.id < 1 ||
      !Number.isSafeInteger(round.round_no) || round.round_no < 1 ||
      !Number.isSafeInteger(round.version_no) || round.version_no < 1 ||
      !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 ||
      end > source.length || end <= start || end - start > maxSelectionLength ||
      !validEdge(source, start) || !validEdge(source, end)) return;
  const excerpt = source.slice(start, end);
  if (!excerpt.trim()) return;
  return Object.freeze({
    id: round.id, round: round.round_no, version: round.version_no,
    revision: round.board_version ?? null, start, end, excerpt, source,
  });
}

export function matchesRoundSelection(selection, round) {
  return Boolean(selection && round &&
    selection.id === round.id && selection.round === round.round_no &&
    selection.version === round.version_no && selection.revision === (round.board_version ?? null) &&
    selection.source === round.summary);
}

export async function previewRoundSelection(selection, round, replacement) {
  if (!matchesRoundSelection(selection, round) || typeof replacement !== 'string' ||
      !replacement.trim() || replacement.length > maxSelectionLength ||
      replacement === selection.excerpt) return;
  const target = {
    artifact: 'creative-round-summary', rowId: selection.id, round: selection.round,
    version: selection.version, revision: selection.revision,
    start: selection.start, end: selection.end,
  };
  const candidate = selection.source.slice(0, selection.start) +
    replacement + selection.source.slice(selection.end);
  const preview = { target, original: selection.excerpt, replacement, candidate };
  const bytes = new TextEncoder().encode(JSON.stringify(preview));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const sha256 = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
  return { ...preview, sha256 };
}
