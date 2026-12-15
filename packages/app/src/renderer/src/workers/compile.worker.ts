import {
  compileDesignDocument,
  loadFontFromBuffer,
  type DesignDocument,
} from '@embroider-design/engine/worker';

self.onmessage = ({
  data,
}: {
  data: { document: DesignDocument; fonts: [string, Uint8Array][] };
}) => {
  try {
    const fonts = new Map(
      data.fonts.map(([path, bytes]) => [path, loadFontFromBuffer(new Uint8Array(bytes).buffer)]),
    );
    const result = compileDesignDocument(data.document, {
      resolveFont: (ref) => fonts.get(ref.path ?? '') ?? null,
    });
    self.postMessage({ result });
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not compile design' });
  }
};
