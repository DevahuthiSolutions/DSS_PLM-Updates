/**
 * FILE: useModuleData.js
 * PATH: src/hooks/useModuleData.js
 *
 * PURPOSE:
 *   Reusable React hooks for data fetching and API calls.
 *   Eliminates the repetitive loading/error/data state pattern that every
 *   module list (Parts, Documents, Issues, etc.) used to duplicate.
 *
 * EXPORTS:
 *
 *   useModuleData(listFn, options?)
 *     Fetches a list on mount and whenever deps change.
 *     Returns: { data, setData, loading, error, refresh }
 *     options: { deps[], params, onLoaded(items) }
 *
 *   useApiCall()
 *     Returns a `call(fn, options)` wrapper for manual API operations
 *     (create, update, delete) with automatic loading state and toast feedback.
 *     Returns: { call, busy }
 *     options: { successMsg, errorMsg, onSuccess(result), onError(err) }
 *
 * USAGE:
 *   // Fetch a list
 *   const { data: parts, loading, refresh } = useModuleData(partsAPI.list);
 *
 *   // Manual API call
 *   const { call, busy } = useApiCall();
 *   await call(() => partsAPI.delete(id), { successMsg: 'Deleted', onSuccess: refresh });
 */

import { useState, useCallback, useEffect } from 'react';
import { useToast } from '../context/ToastContext';

/**
 * useModuleData — generic CRUD data hook for list modules.
 *
 * @param {Function} listFn   API function that returns data array
 * @param {Object}   options
 *   deps         — extra dependencies that trigger a re-fetch (default [])
 *   params       — query params passed to listFn
 *   onLoaded(items) — called after successful load
 */
export function useModuleData(listFn, { deps = [], params, onLoaded } = {}) {
  const { addToast } = useToast();
  const [data,    setData]    = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  const fetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listFn(params);
      const items = res.data || res;
      setData(Array.isArray(items) ? items : []);
      onLoaded?.(items);
    } catch (err) {
      const msg = err.message || err.response?.data?.error || 'Failed to load data';
      setError(msg);
      addToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [JSON.stringify(params), ...deps]);

  useEffect(() => { fetch(); }, [fetch]);

  return { data, setData, loading, error, refresh: fetch };
}

/**
 * useApiCall — returns a wrapper for manual API calls with loading and toast feedback.
 */
export function useApiCall() {
  const { addToast } = useToast();
  const [busy, setBusy] = useState(false);

  const call = useCallback(async (fn, { successMsg, errorMsg, onSuccess, onError } = {}) => {
    setBusy(true);
    try {
      const result = await fn();
      if (successMsg) addToast(successMsg, 'success');
      onSuccess?.(result);
      return result;
    } catch (err) {
      const msg = errorMsg || err.response?.data?.error || 'Operation failed';
      addToast(msg, 'error');
      onError?.(err);
      return null;
    } finally {
      setBusy(false);
    }
  }, [addToast]);

  return { call, busy };
}
