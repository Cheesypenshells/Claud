// Klien Claude API untuk obrolan bebas chatbot pelanggan. AKTIF HANYA kalau ANTHROPIC_API_KEY diisi di file .env (opsional, berbayar per pesan).
// Fungsi yang dikembalikan: async ({ sistem, riwayat }) -> teks balasan. riwayat = [{ role: 'user'|'assistant', content }] diakhiri pesan user.
export const MODEL_BAWAAN = 'claude-haiku-5-5';

export function buatLlmClaude({ apiKey, model = MODEL_BAWAAN, fetchFn = globalThis.fetch, maksToken = 450 } = {}) {
  if (!apiKey) return null;
  return async ({ sistem, riwayat }) => {
    const res = await fetchFn('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: maksToken, system: sistem, messages: riwayat }),
    });
    if (!res.ok) throw new Error(`Claude API ${res.status}`);
    const j = await res.json();
    return (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  };
}
