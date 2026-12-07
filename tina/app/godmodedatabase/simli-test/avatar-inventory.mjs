const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAvatarId(value) {
  return typeof value === 'string' && uuid.test(value);
}

export async function loadInventory(endpoint, headers) {
  const [faces, generations] = await Promise.allSettled([
    fetch(endpoint, { headers, signal: AbortSignal.timeout(10000) }).then(async response => {
      if (!response.ok) throw new Error('Simli inventory unavailable.');
      const envelope = await response.json();
      if (!envelope.ok) throw new Error('Simli inventory unavailable.');
      const records = JSON.parse(envelope.body);
      if (!Array.isArray(records)) throw new Error('Invalid Simli inventory.');
      return records.filter(record => isAvatarId(record?.id) && !record.is_deleted);
    }),
    fetch(endpoint + '?view=generations', { headers, signal: AbortSignal.timeout(10000) }).then(async response => {
      if (!response.ok) throw new Error('Simli generation status unavailable.');
      const envelope = await response.json();
      if (!envelope.ok || !Array.isArray(envelope.generations)) {
        throw new Error('Simli generation status unavailable.');
      }
      return envelope.generations;
    }),
  ]);
  return { faces, generations };
}

export function showInventory({ faces, generations }, select, status) {
  const selected = select.value;
  select.querySelectorAll('option[data-custom]').forEach(option => option.remove());
  const summary = [];
  if (faces.status === 'fulfilled') {
    for (const { id, name } of faces.value) {
      const option = new Option(typeof name === 'string' && name.trim() ? name.trim() : 'Custom Simli avatar', id);
      option.dataset.custom = '';
      select.append(option);
    }
    const count = faces.value.length;
    summary.push(count ? `${count} custom ${count === 1 ? 'avatar' : 'avatars'} in Simli.` : 'No custom avatars in Simli yet.');
  } else {
    summary.push('Could not load custom avatars.');
  }
  if (generations.status === 'fulfilled') {
    const results = generations.value;
    const pending = results.filter(({ status }) => status === 'pending').length;
    const building = results.filter(({ status }) => status === 'processing').length;
    const failed = results.filter(({ status }) => status === 'failed').length;
    if (pending) summary.push(`${pending} ${pending === 1 ? 'generation' : 'generations'} queued.`);
    if (building) summary.push(`${building} ${building === 1 ? 'generation' : 'generations'} building.`);
    if (failed) summary.push(`${failed} recent ${failed === 1 ? 'generation failed' : 'generations failed'}.`);
    if (!results.length) summary.push('No recent generations listed.');
  } else {
    summary.push('Could not load generation status.');
  }
  if (!Array.from(select.options).some(option => option.value === selected) && isAvatarId(selected)) {
    const option = new Option('Simli avatar from this link', selected);
    option.dataset.custom = '';
    select.append(option);
  }
  select.value = selected;
  status.textContent = summary.join(' ');
}
