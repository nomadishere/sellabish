function label(value) {
  if (typeof value !== 'string' || !/^[\p{L}\p{N} _.-]{1,80}$/u.test(value)) return '';
  return value.trim();
}

export function formatModeReceipt(event) {
  const engine = label(event?.engine);
  if (!engine || !Array.isArray(event.active) || typeof event.fallback !== 'boolean') return '';
  const modes = event.active.slice(0, 16).flatMap(mode => {
    const name = label(mode?.name).replaceAll('_', ' ');
    const version = label(Number.isFinite(mode?.version) ? String(mode.version) : mode?.version);
    return name && version ? [`${name} (${version})`] : [];
  });
  if (event.active.length && !modes.length) return '';
  const source = engine === 'shared-v2' ? 'Shared mode loader v2' : engine.replaceAll('_', ' ');
  return `${source}${event.fallback ? ' · fallback used' : ''}. Modes in this reply: ${modes.join(', ') || 'none'}.`;
}
