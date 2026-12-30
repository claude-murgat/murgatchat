import type { ReactNode } from "react";

// Le serveur (ts_headline) renvoie un extrait où les termes trouvés sont entourés
// de <mark>…</mark>. On découpe sur ces balises et on rend des nœuds texte (que
// React échappe) : aucune injection HTML possible, on surligne nous-mêmes les
// fragments marqués (indices impairs après le split).
export function renderSnippet(html: string): ReactNode {
  return html.split(/<mark>|<\/mark>/).map((part, i) =>
    i % 2 === 1 ? (
      <mark key={i} className="bg-amber-200 text-slate-900 rounded-sm px-0.5">
        {part}
      </mark>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}
