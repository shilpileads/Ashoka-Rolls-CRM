/* Gives the quotation desk page the same storage and AI reader it had as a standalone page, but backed by this app. */
(function () {
  const api = async (url, opt) => { const r = await fetch(url, opt); const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'request failed'), { code: 'error' }); return j; };
  const snap = (docs) => ({ docs: docs.map((d) => ({ id: d.id, exists: true, data: () => d.data })) });
  const col = (c) => {
    const st = { by: null, dir: 'asc', lim: 0 };
    const q = {
      orderBy(f, d) { st.by = f; st.dir = d || 'asc'; return q; }, limit(n) { st.lim = n; return q; },
      async get() { const j = await api('/api/desk?c=' + encodeURIComponent(c)); let docs = j.docs || []; if (st.by) docs = docs.slice().sort((a, b) => { const x = a.data[st.by], y = b.data[st.by]; return (x > y ? 1 : x < y ? -1 : 0) * (st.dir === 'desc' ? -1 : 1); }); if (st.lim) docs = docs.slice(0, st.lim); return snap(docs); },
      doc: (id) => ({
        id,
        async get() { const j = await api('/api/desk?c=' + encodeURIComponent(c) + '&id=' + encodeURIComponent(id)); return { id, exists: !!j.exists, data: () => j.data }; },
        async set(data) { await api('/api/desk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'set', c, id, data }) }); },
        async delete() { await api('/api/desk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'delete', c, id }) }); },
      }),
    };
    return q;
  };
  const db = { collection: col };
  const b64 = (blob) => new Promise((res) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1] || ''); f.readAsDataURL(blob); });
  const run = async (input, opts) => {
    const images = []; for (const b of (opts && opts.images) || []) images.push({ type: b.type || 'image/png', data: await b64(b) });
    const j = await api('/api/desk/sample', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input, images, files: (opts && opts.files) || [] }), signal: opts && opts.signal });
    if (opts && opts.onText) opts.onText({ text: j.text, delta: j.text });
    return j;
  };
  const sample = async (input, opts) => { const j = await run(input, opts); return { text: j.text, truncated: !!j.truncated }; };
  sample.json = async (input, opts) => { const j = await run(input, opts); const t = j.text, a = t.indexOf('{'), z = t.lastIndexOf('}'); if (a < 0 || z < a) throw { code: 'error', message: 'The AI did not return a readable answer.' }; return JSON.parse(t.slice(a, z + 1)); };
  sample.limits = async () => ({ images: true });
  window.claude = { use: async (n) => (n === 'db' ? db : n === 'sample' ? sample : null) };
})();
