import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

// GET a path and keep { data, error, loading }; call reload() after a change.
// Only the latest request may update the state: if the path changes (e.g. Month -> Week)
// while an older request is still in flight, its late answer is ignored.
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const id = ++latest.current;
    try {
      const data = await api(path);
      if (id === latest.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (id === latest.current) setState({ data: null, error, loading: false });
    }
  }, [path]);

  useEffect(() => {
    setState((s) => ({ ...s, loading: true }));
    reload();
    return () => {
      latest.current++; // unmounted or path changed: drop whatever is still in flight
    };
  }, [reload]);

  return { ...state, reload, setData: (data) => setState((s) => ({ ...s, data })) };
}
