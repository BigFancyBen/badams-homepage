"use client";

import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "scrandle-full-view";

let cache: boolean | undefined;
const listeners = new Set<() => void>();

function read(): boolean {
  if (cache !== undefined) return cache;
  try {
    cache = localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    cache = true;
  }
  return cache;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

/**
 * Whether to use the full-screen layout. It is the default; this browser keeps
 * whichever one it last switched to.
 */
export function useFullView() {
  const full = useSyncExternalStore(subscribe, read, () => true);

  const toggle = useCallback(() => {
    cache = !read();
    try {
      localStorage.setItem(STORAGE_KEY, cache ? "1" : "0");
    } catch (error) {
      console.error("Failed to save the scrandle layout:", error);
    }
    listeners.forEach((listener) => listener());
  }, []);

  return { full, toggle };
}
