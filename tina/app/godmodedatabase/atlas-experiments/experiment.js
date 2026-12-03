const publicKey = 'sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO';
const endpoint = 'https://cstozxwrwbaufyzbetba.supabase.co/functions/v1/tina-atlas-experiment';
const button = document.querySelector('#go');
const status = document.querySelector('#m');
button.onclick = async () => {
  button.disabled = true;
  status.textContent = 'Checking Atlas…';
  try {
    const session = JSON.parse(localStorage.getItem('godmode_session_v1') || 'null');
    if (!session?.a) throw new Error('Sign in to God Mode first.');
    const response = await fetch(endpoint, {
      method: 'POST', cache: 'no-store',
      headers: {apikey:publicKey, Authorization:'Bearer ' + session.a},
    });
    if (response.status === 401) throw new Error('Sign in to God Mode again and retry.');
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || 'The connection check failed.');
    status.textContent = 'Atlas responded. God Mode saved the receipt.';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
};
