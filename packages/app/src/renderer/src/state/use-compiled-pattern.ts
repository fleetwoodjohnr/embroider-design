import { useEffect, useState } from 'react';
import { EmbPattern, type CompileResult, type DesignDocument } from '@embroider-design/engine';
import { useDocumentStore } from './document-store.js';
import { useFontStore } from './font-store.js';

export interface CompileState {
  result: CompileResult | null;
  compiling: boolean;
  durationMs: number;
  error: string | null;
}
const pending: CompileState = { result: null, compiling: true, durationMs: 0, error: null };

/** A document revision owns its worker. Termination cancels even synchronous geometry work. */
export function useCompileRevision(document: DesignDocument | null): CompileState {
  const catalog = useFontStore((s) => s.catalog);
  const [state, setState] = useState<CompileState & { revision?: DesignDocument }>(pending);
  useEffect(() => {
    if (!document) return;
    let active = true;
    let worker: Worker | undefined;
    const started = performance.now();
    const finish = (result: CompileResult | null, error: string | null) => {
      if (active)
        setState({
          revision: document,
          result,
          error,
          durationMs: performance.now() - started,
          compiling: false,
        });
      worker?.terminate();
    };
    const timer = setTimeout(async () => {
      try {
        const paths = new Set<string>();
        const layers = document.layers.map((layer) => {
          if (layer.kind === 'image') return { ...layer, source: undefined };
          if (layer.kind !== 'text') return layer;
          const entry = useFontStore.getState().entryFor(layer.font);
          if (!entry) return { ...layer, font: { ...layer.font, path: undefined } };
          paths.add(entry.path);
          void useFontStore.getState().ensureLoaded(entry.path);
          return { ...layer, font: { ...layer.font, path: entry.path } };
        });
        const fonts: [string, Uint8Array][] = [];
        for (const path of paths) {
          const bytes = await window.embroider.readFontFile(path);
          if (!active) return;
          if (bytes) fonts.push([path, bytes]);
        }
        worker = new Worker(new URL('../workers/compile.worker.ts', import.meta.url), {
          type: 'module',
        });
        worker.onerror = () => finish(null, 'Could not generate stitches');
        worker.onmessage = ({ data }: { data: { result?: CompileResult; error?: string } }) => {
          const r = data.result;
          finish(r ? { ...r, pattern: new EmbPattern(r.pattern) } : null, data.error ?? null);
        };
        worker.postMessage({ document: { ...document, layers }, fonts });
      } catch (e) {
        finish(null, e instanceof Error ? e.message : 'Could not generate stitches');
      }
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [document, catalog]);
  return state.revision === document ? state : pending;
}
export function useCompiledPattern(): CompileState {
  return useCompileRevision(useDocumentStore((s) => s.document));
}
