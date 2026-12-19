import type { CSSProperties } from 'react';
import type { Editor } from '@tiptap/core';
import { tokens } from '../../design-system/tokens';

/**
 * Colours for code blocks. They are drawn, never saved: the editor decorates the text, and the
 * read-only view colours it after cleaning. A block with no language stays plain, so code
 * written before this existed looks as it did.
 */

type Lowlight = typeof import('./codeLanguages')['lowlight'];
type HastNode = ReturnType<Lowlight['highlight']>['children'][number];

let loaded: Lowlight | null = null;
let loading: Promise<void> | null = null;

/** Fetch the languages (once). Resolves either way: without them code is readable, just not coloured. */
export function loadCodeHighlighter(): Promise<void> {
  loading ??= import('./codeLanguages').then(
    (module) => { loaded = module.lowlight; },
    (error) => {
      console.error('Could not load code highlighting:', error);
      loading = null; // try again next time
    },
  );
  return loading;
}

const plain = (text: string) => ({ children: [{ type: 'text', value: text }] });

/** What the editor's code block uses: plain text until the languages arrive, and for unknown ones. */
export const lazyLowlight = {
  listLanguages: () => loaded?.listLanguages() ?? [],
  registered: (language: string) => loaded?.registered(language) ?? false,
  highlight: (language: string, text: string) => loaded?.highlight(language, text) ?? plain(text),
  highlightAuto: plain,
};

/** Load the languages, then have the editor colour the code it is already showing. */
export async function highlightEditorCode(editor: Editor) {
  if (loaded) return;
  await loadCodeHighlighter();
  if (!loaded || editor.isDestroyed) return;
  const plugin = editor.state.plugins.find((p) => (p as unknown as { key: string }).key.startsWith('lowlight$'));
  if (!plugin) return;
  // Its colours are only worked out when code changes; adding it again starts it afresh.
  editor.unregisterPlugin('lowlight');
  editor.registerPlugin(plugin);
}

function appendNodes(parent: Node, nodes: HastNode[], doc: Document) {
  for (const node of nodes) {
    if (node.type === 'text') parent.appendChild(doc.createTextNode(node.value));
    else if (node.type === 'element') {
      const span = doc.createElement('span');
      span.className = (node.properties.className as string[] | undefined)?.join(' ') ?? '';
      appendNodes(span, node.children as HastNode[], doc);
      parent.appendChild(span);
    }
  }
}

/** True when the HTML has a code block with a language, so the languages are worth loading. */
export function hasHighlightableCode(html: string): boolean {
  return /<code[^>]*\blanguage-/i.test(html);
}

/** Colour the code blocks in already cleaned HTML, for read-only display. */
export function highlightCodeInHtml(html: string): string {
  const lowlight = loaded;
  if (!lowlight || !hasHighlightableCode(html)) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('pre > code[class*="language-"]').forEach((code) => {
    const language = Array.from(code.classList).find((name) => name.startsWith('language-'))?.slice('language-'.length);
    if (!language || !lowlight.registered(language)) return;
    const tree = lowlight.highlight(language, code.textContent ?? '');
    code.replaceChildren();
    appendNodes(code, tree.children, doc);
  });
  return doc.body.innerHTML;
}

/** The colours rich-editor.css uses for code, from the design tokens. All at least 4.5:1 on the code background. */
export const codeColors = {
  '--code-comment': tokens.colors.neutral[700],
  '--code-keyword': tokens.colors.error[700],
  '--code-title': tokens.colors.primary[600],
  '--code-string': tokens.colors.success[700],
  '--code-number': tokens.colors.warning[700],
  '--code-attribute': tokens.colors.info[700],
} as CSSProperties;

/** Languages offered in the editor: the "common" set, by the names people know. */
export const CODE_LANGUAGES = [
  ['bash', 'Bash'], ['c', 'C'], ['cpp', 'C++'], ['csharp', 'C#'], ['css', 'CSS'], ['diff', 'Diff'], ['go', 'Go'],
  ['graphql', 'GraphQL'], ['xml', 'HTML / XML'], ['ini', 'INI / TOML'], ['java', 'Java'], ['javascript', 'JavaScript'],
  ['json', 'JSON'], ['kotlin', 'Kotlin'], ['less', 'Less'], ['lua', 'Lua'], ['makefile', 'Makefile'],
  ['markdown', 'Markdown'], ['objectivec', 'Objective-C'], ['perl', 'Perl'], ['php', 'PHP'], ['python', 'Python'],
  ['r', 'R'], ['ruby', 'Ruby'], ['rust', 'Rust'], ['scss', 'SCSS'], ['shell', 'Shell session'], ['sql', 'SQL'],
  ['swift', 'Swift'], ['typescript', 'TypeScript'], ['vbnet', 'Visual Basic .NET'], ['wasm', 'WebAssembly'], ['yaml', 'YAML'],
].map(([value, label]) => ({ value, label }));

const ALIASES: Record<string, string> = {
  js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', rb: 'ruby', sh: 'bash',
  html: 'xml', yml: 'yaml', cs: 'csharp', md: 'markdown', golang: 'go', toml: 'ini', rs: 'rust', kt: 'kotlin',
};

/** The picker's options, with a language it doesn't list (```mermaid) added so it still shows. */
export function codeLanguageOptions(current: string | null) {
  const value = current ? ALIASES[current] ?? current : null;
  const known = !value || CODE_LANGUAGES.some((language) => language.value === value);
  return { value, options: known ? CODE_LANGUAGES : [...CODE_LANGUAGES, { value, label: value }] };
}
