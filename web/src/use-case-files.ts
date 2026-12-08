import { useCallback, useEffect, useRef, useState } from 'react';
import type { CasePage } from '../../domain/contracts.js';
import type { WorkflowAction } from '../../domain/workflow.js';
import { actOnCase, ApiError, listCases } from './api.js';

export type ReportAvailability =
  'checking' | 'ready' | 'unavailable' | 'failed';

export function useCaseFiles() {
  const [result, setResult] = useState<CasePage>({
    cases: [],
    nextCursor: null,
  });
  const [loading, setLoading] = useState(true);
  const [availability, setAvailability] =
    useState<ReportAvailability>('checking');
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const cursors = useRef<Array<string | undefined>>([undefined]);
  const activeRequest = useRef<AbortController | null>(null);

  const refresh = useCallback(async (background = false) => {
    if (background && activeRequest.current) return;
    activeRequest.current?.abort();
    const request = new AbortController();
    activeRequest.current = request;
    if (!background) setLoading(true);

    try {
      const next = await listCases(cursors.current.at(-1), request.signal);
      if (request.signal.aborted) return;
      setResult(next);
      setAvailability('ready');
      setError('');
    } catch (failure) {
      if (request.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 503) {
        setAvailability('unavailable');
        setError('Live case files are unavailable.');
      } else if (!background) {
        setAvailability((previous) =>
          previous === 'ready' ? previous : 'failed',
        );
        setError('Case files could not load. Try refreshing.');
      }
    } finally {
      if (!request.signal.aborted) {
        activeRequest.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    function poll() {
      if (active && document.visibilityState === 'visible') void refresh(true);
    }
    queueMicrotask(() => {
      if (active) void refresh();
    });
    const interval = window.setInterval(poll, 8000);
    window.addEventListener('focus', poll);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', poll);
      activeRequest.current?.abort();
      activeRequest.current = null;
    };
  }, [refresh]);

  function firstPage() {
    cursors.current = [undefined];
    setPage(1);
    void refresh();
  }

  function previousPage() {
    if (cursors.current.length <= 1) return;
    cursors.current.pop();
    setPage(cursors.current.length);
    void refresh();
  }

  function nextPage() {
    if (!result.nextCursor) return;
    cursors.current.push(result.nextCursor);
    setPage(cursors.current.length);
    void refresh();
  }

  async function act(id: string, action: WorkflowAction) {
    try {
      await actOnCase(id, action);
    } finally {
      await refresh();
    }
  }

  return {
    ...result,
    loading,
    availability,
    error,
    page,
    refresh,
    firstPage,
    previousPage,
    nextPage,
    act,
  };
}
