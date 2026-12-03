const publicKey = 'sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO';
const endpoint = 'https://cstozxwrwbaufyzbetba.supabase.co/functions/v1/tina-atlas-key';
const input = document.querySelector('#key');
const button = document.querySelector('#go');
const status = document.querySelector('#m');

async function request(method, body) {
  const session = JSON.parse(localStorage.getItem('godmode_session_v1') || 'null');
  if (!session?.a) throw new Error('Sign in to God Mode, then reload this page.');
  const response = await fetch(endpoint, {
    method,
    cache: 'no-store',
    headers: {apikey:publicKey, Authorization:'Bearer ' + session.a, 'Content-Type':'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401) throw new Error('Sign in to God Mode again, then reload this page.');
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || 'The vault could not complete the request.');
  return result;
}

button.onclick = async () => {
  const value = input.value.trim();
  if (!value) { status.textContent = 'Paste the Atlas project key first.'; return; }
  input.value = '';
  button.disabled = true;
  status.textContent = 'Checking the key with Atlas…';
  try {
    await request('POST', {value});
    status.textContent = 'Verified with Atlas and saved in God Mode.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
};

request('GET').then(result => {
  button.disabled = false;
  status.textContent = result.saved ? 'A key is already saved. Saving again replaces it.' : 'Ready for your project key.';
}).catch(error => { status.textContent = error.message; });
