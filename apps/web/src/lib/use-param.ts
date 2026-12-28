import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * One value kept in the address, so a record can be linked to and Back closes it. `also` changes
 * other values in the same step, because two separate changes would overwrite each other.
 */
export function useParam(
  name: string,
): [string | null, (value: string | null, also?: Record<string, string | null>) => void] {
  const [params, setParams] = useSearchParams();
  const set = useCallback(
    (value: string | null, also: Record<string, string | null> = {}) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, val] of Object.entries({ ...also, [name]: value })) {
          if (val) next.set(key, val);
          else next.delete(key);
        }
        return next;
      }),
    [name, setParams],
  );
  return [params.get(name), set];
}
