import { common, createLowlight } from 'lowlight';

/** lowlight with its ~37 "common" languages. Heavy: only ever loaded through `loadCodeHighlighter`. */
export const lowlight = createLowlight(common);
