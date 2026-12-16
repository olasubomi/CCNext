// A fragment keeps a proposed name out of the server request. Existing drafts take priority.
export function catalogSuggestion(draftKey) {
  const name = new URLSearchParams(window.location.hash.slice(1)).get("suggest");
  if (!name || window.location.search || name.length > 100) return "";
  const draft = localStorage.getItem(draftKey);
  if (draft && draft !== "{}") return "";
  return name.trim();
}
