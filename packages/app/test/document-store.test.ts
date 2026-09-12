import { beforeEach, describe, expect, it } from 'vitest';
import { useDocumentStore } from '../src/renderer/src/state/document-store.js';

const rectangle = {
  type: 'rectangle' as const,
  x: 0,
  y: 0,
  width: 200,
  height: 120,
};

describe('document history', () => {
  beforeEach(() => {
    useDocumentStore.getState().newDocument();
  });

  it('undoes and redoes an editor action', () => {
    useDocumentStore.getState().addShape(rectangle);
    expect(useDocumentStore.getState().document.layers).toHaveLength(1);
    expect(useDocumentStore.getState().canUndo).toBe(true);

    useDocumentStore.getState().undo();
    expect(useDocumentStore.getState().document.layers).toHaveLength(0);
    expect(useDocumentStore.getState().canRedo).toBe(true);

    useDocumentStore.getState().redo();
    expect(useDocumentStore.getState().document.layers).toHaveLength(1);
  });

  it('keeps two quick discrete actions as two undo steps', () => {
    useDocumentStore.getState().addShape(rectangle);
    useDocumentStore.getState().addShape({ ...rectangle, x: 300 });
    useDocumentStore.getState().undo();
    expect(useDocumentStore.getState().document.layers).toHaveLength(1);
    useDocumentStore.getState().undo();
    expect(useDocumentStore.getState().document.layers).toHaveLength(0);
  });

  it('coalesces pointer updates into one gesture', () => {
    useDocumentStore.getState().addShape(rectangle);
    const layer = useDocumentStore.getState().document.layers[0];
    useDocumentStore.getState().beginHistoryGroup();
    useDocumentStore.getState().moveSelectionBy(20, 10);
    useDocumentStore.getState().moveSelectionBy(15, 5);
    useDocumentStore.getState().endHistoryGroup();
    expect(useDocumentStore.getState().document.layers[0]?.transform.e).toBe(35);

    useDocumentStore.getState().undo();
    expect(useDocumentStore.getState().document.layers[0]?.id).toBe(layer.id);
    expect(useDocumentStore.getState().document.layers[0]?.transform.e).toBe(0);
  });
});
