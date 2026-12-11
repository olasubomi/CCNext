import { useEffect, useRef, useState, useCallback } from "react";

// One page ahead, scoped to the applied query and the mounted consumer.
export function usePrefetchPagination(fetchPage, queryKey) {
  const sectionRef = useRef(null);
  const sessionRef = useRef(null);
  const [visible, setVisible] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({
    items: [], page: 0, hasMore: false, loading: true, error: null,
  });

  useEffect(() => {
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { rootMargin: "300px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const request = useCallback((session, page) => {
    if (session.buffer?.page === page) return session.buffer;
    const entry = { page, result: null, promise: null };
    session.buffer = entry;
    entry.promise = Promise.resolve()
      .then(() => fetchPage(page, session.key))
      .then((result) => {
        if (!Array.isArray(result.items)) throw new Error("Invalid page response");
        entry.result = result;
        return result;
      })
      .catch((error) => {
        if (session.buffer === entry) session.buffer = null;
        throw error;
      });
    return entry;
  }, [fetchPage]);

  const consume = useCallback(async (session, page) => {
    if (sessionRef.current !== session || session.busy) return;
    session.busy = true;
    const entry = request(session, page);
    if (!entry.result) setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const result = entry.result || await entry.promise;
      if (sessionRef.current !== session) return;
      const items = page === 1 ? [] : [...session.items];
      const ids = new Set(items.map((item) => item._id));
      for (const item of result.items) {
        if (!ids.has(item._id)) {
          ids.add(item._id);
          items.push(item);
        }
      }
      session.items = items;
      session.page = page;
      session.hasMore = Boolean(result.hasMore && result.items.length);
      session.buffer = null;
      setState({ items, page, hasMore: session.hasMore, loading: false, error: null });
    } catch {
      if (sessionRef.current === session) {
        setState((prev) => ({ ...prev, loading: false, error: "Unable to load items. Please retry." }));
      }
    } finally {
      session.busy = false;
    }
  }, [request]);

  useEffect(() => {
    const session = { key: queryKey, items: [], page: 0, hasMore: false, busy: false, buffer: null };
    sessionRef.current = session;
    setState({ items: [], page: 0, hasMore: false, loading: true, error: null });
    consume(session, 1);
    return () => { if (sessionRef.current === session) sessionRef.current = null; };
  }, [queryKey, attempt, consume]);

  // Wait until the visible page has rendered; never prefetch all pages.
  useEffect(() => {
    const session = sessionRef.current;
    if (!visible || !session || !state.page || state.loading || state.error ||
        !state.hasMore || session.page !== state.page || session.key !== queryKey) return;
    const timer = setTimeout(() => {
      if (sessionRef.current === session && !session.busy) {
        request(session, session.page + 1).promise.catch(() => {});
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [visible, state.page, state.loading, state.error, state.hasMore, queryKey, request]);

  const loadMore = () => {
    const session = sessionRef.current;
    if (session && session.key === queryKey && session.hasMore) consume(session, session.page + 1);
  };
  const retry = () => {
    if (state.page) loadMore();
    else setAttempt((value) => value + 1);
  };
  return { ...state, sectionRef, loadMore, retry };
}
