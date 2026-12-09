const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const sha256 = /^[a-f0-9]{64}$/;
export const pointEditRoom = 'da93f4e2-21d9-4044-89fc-a80b279c6a36';
export const pointEditEndpoint = '/rest/v1/rpc/gm_tina_room_point_edit';

export function pointEditId(hash) {
  const id = hash.startsWith('#point-edit=') ? hash.slice(12) : '';
  return uuid.test(id) ? id.toLowerCase() : undefined;
}

export async function pointEditPin(selection) {
  const bytes = new TextEncoder().encode(selection.source);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return {
    row: selection.id, round: selection.round, version: selection.version, board_version: selection.revision,
    start: [...selection.source.slice(0, selection.start)].length,
    span: [...selection.excerpt].length,
    source_sha: Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join(''),
  };
}

export function readPointEdit(id, response) {
  if (response?.id !== id) return;
  if (['stale', 'missing'].includes(response.state)) return { id, state: response.state };
  if (!['ready', 'preview'].includes(response.state) ||
      !Number.isSafeInteger(response.row) || response.row <= 0 ||
      !Number.isSafeInteger(response.round) || response.round <= 0 ||
      !Number.isSafeInteger(response.version) || response.version <= 0 ||
      !Number.isSafeInteger(response.start) || response.start < 0 ||
      !Number.isSafeInteger(response.span) || response.span < 1 || response.span > 1200 ||
      ![0, 1, 2].includes(response.revision) ||
      !sha256.test(response.source_sha) || typeof response.excerpt !== 'string' ||
      [...response.excerpt].length !== response.span ||
      (response.board_version !== null && typeof response.board_version !== 'string')) return;
  if (response.state === 'ready' && (typeof response.selected_text !== 'string' ||
      response.selected_text.length > 2400 ||
      (response.revision !== 1 && response.selected_text !== response.excerpt))) return;
  if (response.state === 'preview' && (!sha256.test(response.preview_sha) ||
      typeof response.before !== 'string' || typeof response.after !== 'string' ||
      response.before === response.after ||
      (response.revision === 0 ? response.operation !== 'apply' : response.revision !== 1 || response.operation !== 'undo'))) return;
  return response;
}

export async function requestPointEdit(request, id, fields, options = {}) {
  const response = await request(pointEditEndpoint, {
    method: 'POST', cache: 'no-store', redirect: 'error', ...options,
    body: JSON.stringify({ p_conversation_id: pointEditRoom, p_id: id, ...fields }),
  });
  if (!response.ok) throw new Error('The private edit request failed.');
  const result = readPointEdit(id, await response.json());
  if (!result) throw new Error('The private edit receipt could not be verified.');
  return result;
}
