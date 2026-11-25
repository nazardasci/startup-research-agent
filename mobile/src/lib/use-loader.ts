import { useCallback, useEffect, useState } from "react";

type LoaderState<T> = { data: T | undefined; error: boolean; refreshing: boolean };

/**
 * Ekran verisini yükler; loader değişince (ör. dil) yeniden yükler.
 * refresh(): aşağı çekerek yenileme ve "Tekrar dene" için.
 * Hata olursa eski veri ekranda kalır, error true olur.
 */
export function useLoader<T>(loader: () => Promise<T>) {
  const [state, setState] = useState<LoaderState<T>>({ data: undefined, error: false, refreshing: false });

  useEffect(() => {
    let active = true;
    loader().then(
      (data) => active && setState({ data, error: false, refreshing: false }),
      () => active && setState((s) => ({ ...s, error: true, refreshing: false })),
    );
    return () => {
      active = false;
    };
  }, [loader]);

  const refresh = useCallback(async () => {
    setState((s) => ({ ...s, refreshing: true }));
    try {
      const data = await loader();
      setState({ data, error: false, refreshing: false });
    } catch {
      setState((s) => ({ ...s, error: true, refreshing: false }));
    }
  }, [loader]);

  return { ...state, refresh };
}
