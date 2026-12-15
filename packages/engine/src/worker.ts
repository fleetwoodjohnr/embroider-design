// Worker entry point excludes catalogue construction, machine writers and the editor.
export * from './autodigitize/index.js';
export { libraryShapeFromImage } from './library/shape-from-image.js';
export type { LibraryShape } from './library/types.js';
export { mmToUnits } from './pattern/units.js';
export { compileDesignDocument } from './document/compile.js';
export type { DesignDocument } from './document/design-document.js';
export { loadFontFromBuffer } from './lettering/font-loader.js';
