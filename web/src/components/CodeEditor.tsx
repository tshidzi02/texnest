import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { EditorView, keymap } from '@codemirror/view';
import { Annotation, Compartment, EditorSelection, EditorState, Prec } from '@codemirror/state';
import { basicSetup } from 'codemirror';
import { StreamLanguage } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { autocompletion } from '@codemirror/autocomplete';
import { indentWithTab } from '@codemirror/commands';
import { latexCompletionSource, type CompletionData } from '../lib/latexCompletions';

export interface CodeEditorHandle {
  goToLine(line: number): void;
  wrapSelection(before: string, after: string): void;
  insert(text: string): void;
  focus(): void;
}

interface Props {
  fileId: string;
  value: string;
  readOnly?: boolean;
  onChange(value: string): void;
  onCompile(): void;
  completionData: CompletionData;
}

const External = Annotation.define<boolean>();

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '14px' },
  '.cm-scroller': { fontFamily: '"JetBrains Mono", "Fira Code", Consolas, monospace', lineHeight: '1.6' },
  '.cm-gutters': { backgroundColor: '#f8fafc', borderRight: '1px solid #e2e8f0' },
  '.cm-activeLine': { backgroundColor: '#f1f5f940' },
});

const CodeEditor = forwardRef<CodeEditorHandle, Props>(function CodeEditor(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const states = useRef(new Map<string, EditorState>()); // keeps undo history per file
  const currentId = useRef<string | null>(null);
  const readOnlyComp = useRef(new Compartment());
  const cb = useRef(props);
  cb.current = props;

  const makeState = (doc: string) =>
    EditorState.create({
      doc,
      extensions: [
        basicSetup,
        StreamLanguage.define(stex),
        EditorView.lineWrapping,
        theme,
        keymap.of([indentWithTab]),
        autocompletion({
          override: [latexCompletionSource({
            labels: () => cb.current.completionData.labels(),
            citeKeys: () => cb.current.completionData.citeKeys(),
            files: () => cb.current.completionData.files(),
          })],
        }),
        Prec.highest(
          keymap.of([
            { key: 'Mod-s', run: () => (cb.current.onCompile(), true) },
            { key: 'Mod-Enter', run: () => (cb.current.onCompile(), true) },
            { key: 'Mod-b', run: (v) => wrap(v, '\\textbf{', '}') },
            { key: 'Mod-i', run: (v) => wrap(v, '\\textit{', '}') },
            { key: 'Mod-/', run: (v) => toggleComment(v) },
          ]),
        ),
        readOnlyComp.current.of(EditorState.readOnly.of(!!cb.current.readOnly)),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !u.transactions.some((tr) => tr.annotation(External))) {
            cb.current.onChange(u.state.doc.toString());
          }
        }),
      ],
    });

  // Create the view once
  useEffect(() => {
    view.current = new EditorView({ parent: host.current!, state: makeState(props.value) });
    currentId.current = props.fileId;
    return () => view.current?.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch files, or apply external (collaborator / restore) changes
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    if (currentId.current !== props.fileId) {
      if (currentId.current) states.current.set(currentId.current, v.state);
      const saved = states.current.get(props.fileId);
      v.setState(saved && saved.doc.toString() === props.value ? saved : makeState(props.value));
      currentId.current = props.fileId;
    } else if (v.state.doc.toString() !== props.value) {
      const sel = v.state.selection.main;
      v.dispatch({
        changes: { from: 0, to: v.state.doc.length, insert: props.value },
        selection: EditorSelection.cursor(Math.min(sel.head, props.value.length)),
        annotations: External.of(true),
      });
    }
  }, [props.fileId, props.value]);

  useEffect(() => {
    view.current?.dispatch({ effects: readOnlyComp.current.reconfigure(EditorState.readOnly.of(!!props.readOnly)) });
  }, [props.readOnly]);

  useImperativeHandle(ref, () => ({
    goToLine(line) {
      const v = view.current;
      if (!v) return;
      const l = v.state.doc.line(Math.max(1, Math.min(line, v.state.doc.lines)));
      v.dispatch({ selection: { anchor: l.from, head: l.to }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) });
      v.focus();
    },
    wrapSelection(before, after) {
      if (view.current) wrap(view.current, before, after);
      view.current?.focus();
    },
    insert(text) {
      const v = view.current;
      if (!v) return;
      v.dispatch(v.state.replaceSelection(text));
      v.focus();
    },
    focus() {
      view.current?.focus();
    },
  }));

  return <div ref={host} className="h-full overflow-hidden bg-white" />;
});

function wrap(v: EditorView, before: string, after: string) {
  v.dispatch(
    v.state.changeByRange((range) => ({
      changes: [{ from: range.from, insert: before }, { from: range.to, insert: after }],
      range: EditorSelection.range(range.from + before.length, range.to + before.length),
    })),
  );
  return true;
}

function toggleComment(v: EditorView) {
  const { state } = v;
  const lines = new Set<number>();
  for (const r of state.selection.ranges) {
    for (let n = state.doc.lineAt(r.from).number; n <= state.doc.lineAt(r.to).number; n++) lines.add(n);
  }
  const all = [...lines].map((n) => state.doc.line(n));
  const allCommented = all.every((l) => /^\s*%/.test(l.text));
  v.dispatch({
    changes: all.map((l) => {
      if (allCommented) {
        const i = l.text.indexOf('%');
        const len = l.text[i + 1] === ' ' ? 2 : 1;
        return { from: l.from + i, to: l.from + i + len };
      }
      return { from: l.from, insert: '% ' };
    }),
  });
  return true;
}

export default CodeEditor;
