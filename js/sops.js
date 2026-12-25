// SOPs: titled procedures with subsections. No browser dependencies (tested in Node).

export const list = doc => [...(doc?.sops || [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.title).localeCompare(String(b.title)));

export function bodyHTML(body, esc) {
  return String(body || '').split(/\n{2,}/).map(p => p.trim() ? `<p>${esc(p).replace(/\n/g, '<br>')}</p>` : '').join('');
}
