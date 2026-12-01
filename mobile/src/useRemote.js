import { useCallback, useEffect, useRef, useState } from "react";

// Chargement d'une liste distante avec son état : « loading » au premier
// chargement, « error » s'il échoue (l'écran propose « Réessayer »), « ready »
// ensuite. Quand la recherche change, la liste précédente reste affichée
// jusqu'à la nouvelle réponse au lieu de clignoter. `load` est relu à chaque
// appel : seules les `deps` déclenchent un rechargement.
export function useRemote(load, deps) {
  const [state, setState] = useState({ status: "loading", data: null });
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    let cancelled = false;
    setState((s) => (s.data ? s : { status: "loading", data: null }));
    loadRef
      .current()
      .then((data) => !cancelled && setState({ status: "ready", data }))
      .catch(
        () => !cancelled && setState((s) => (s.data ? { ...s, status: "ready" } : { status: "error", data: null }))
      );
    return () => {
      cancelled = true;
    };
  }, [...deps, attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading", data: null });
    setAttempt((a) => a + 1);
  }, []);
  return { ...state, retry };
}
