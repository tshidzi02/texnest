// Autocomplete for LaTeX commands, environments, \ref labels and \cite keys.
import { snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';

const COMMANDS = [
  'section', 'subsection', 'subsubsection', 'chapter', 'part', 'paragraph', 'textbf', 'textit', 'emph', 'underline',
  'texttt', 'textsc', 'label', 'ref', 'eqref', 'autoref', 'cref', 'cite', 'citep', 'citet', 'footnote', 'includegraphics',
  'input', 'include', 'usepackage', 'documentclass', 'maketitle', 'tableofcontents', 'listoffigures', 'listoftables',
  'title', 'author', 'date', 'caption', 'centering', 'item', 'newpage', 'clearpage', 'noindent', 'vspace', 'hspace',
  'frac', 'dfrac', 'sqrt', 'sum', 'prod', 'int', 'iint', 'oint', 'lim', 'infty', 'partial', 'nabla', 'alpha', 'beta',
  'gamma', 'delta', 'epsilon', 'varepsilon', 'theta', 'lambda', 'mu', 'pi', 'sigma', 'phi', 'varphi', 'omega', 'Gamma',
  'Delta', 'Theta', 'Lambda', 'Sigma', 'Phi', 'Omega', 'mathbb', 'mathcal', 'mathbf', 'mathrm', 'text', 'left', 'right',
  'cdot', 'cdots', 'ldots', 'times', 'leq', 'geq', 'neq', 'approx', 'equiv', 'in', 'notin', 'subset', 'subseteq',
  'cup', 'cap', 'forall', 'exists', 'rightarrow', 'Rightarrow', 'iff', 'implies', 'to', 'mapsto', 'overline', 'hat',
  'vec', 'bibliography', 'bibliographystyle', 'printbibliography', 'addbibresource', 'href', 'url', 'newcommand',
  'renewcommand', 'hline', 'toprule', 'midrule', 'bottomrule', 'multicolumn', 'textwidth', 'linewidth', 'today',
];

const ENVIRONMENTS = [
  'itemize', 'enumerate', 'description', 'equation', 'equation*', 'align', 'align*', 'gather', 'figure', 'table',
  'tabular', 'center', 'abstract', 'quote', 'verbatim', 'proof', 'theorem', 'lemma', 'frame', 'minipage', 'matrix',
  'pmatrix', 'bmatrix', 'cases', 'array', 'document', 'tikzpicture',
];

const SNIPPETS: Completion[] = [
  snippetCompletion('\\begin{${env}}\n\t${}\n\\end{${env}}', { label: '\\begin', detail: 'environment', type: 'keyword' }),
  ...ENVIRONMENTS.map((env) =>
    snippetCompletion(`\\begin{${env}}\n\t\${}\n\\end{${env}}`, { label: `\\begin{${env}}`, detail: 'environment', type: 'class' }),
  ),
  snippetCompletion('\\begin{figure}[h]\n\t\\centering\n\t\\includegraphics[width=0.8\\linewidth]{${file}}\n\t\\caption{${caption}}\n\t\\label{fig:${label}}\n\\end{figure}', {
    label: '\\figure', detail: 'figure with image', type: 'class',
  }),
  snippetCompletion('\\begin{table}[h]\n\t\\centering\n\t\\begin{tabular}{${ll}}\n\t\t${} \\\\\n\t\\end{tabular}\n\t\\caption{${caption}}\n\\end{table}', {
    label: '\\table', detail: 'table', type: 'class',
  }),
  snippetCompletion('\\frac{${num}}{${den}}', { label: '\\frac', detail: 'fraction', type: 'function' }),
];

const COMMAND_COMPLETIONS: Completion[] = [
  ...SNIPPETS,
  ...COMMANDS.map((c) => ({ label: '\\' + c, type: 'function' })),
];

export interface CompletionData {
  labels: () => string[];
  citeKeys: () => string[];
  files: () => string[];
}

export function latexCompletionSource(data: CompletionData) {
  return (ctx: CompletionContext): CompletionResult | null => {
    // Inside \ref{...}, \cite{...}, \input{...} etc.
    const arg = ctx.matchBefore(/\\(\w+)\*?(?:\[[^\]]*\])?\{([^}]*)$/);
    if (arg) {
      const cmd = arg.text.match(/^\\(\w+)/)![1];
      const typed = arg.text.slice(arg.text.lastIndexOf('{') + 1);
      const last = typed.split(',').pop() || '';
      const from = arg.to - last.trimStart().length;
      let options: string[] = [];
      if (/^(ref|eqref|autoref|cref|Cref|pageref|nameref)$/.test(cmd)) options = data.labels();
      else if (/^(cite|citep|citet|parencite|textcite|autocite|nocite)$/.test(cmd)) options = data.citeKeys();
      else if (/^(input|include|includegraphics|subfile)$/.test(cmd)) {
        options = data.files();
        if (cmd !== 'includegraphics') options = options.filter((f) => f.endsWith('.tex')).map((f) => f.replace(/\.tex$/, ''));
      } else return null;
      return { from, options: options.map((label) => ({ label, type: 'variable' })), validFor: /^[^},]*$/ };
    }

    const word = ctx.matchBefore(/\\[a-zA-Z@]*/);
    if (!word || (word.from === word.to && !ctx.explicit)) return null;
    return { from: word.from, options: COMMAND_COMPLETIONS, validFor: /^\\[a-zA-Z@{}*]*$/ };
  };
}

export function extractLabels(texts: string[]) {
  const out = new Set<string>();
  for (const t of texts) for (const m of t.matchAll(/\\label\{([^}]+)\}/g)) out.add(m[1]);
  return [...out];
}

export function extractCiteKeys(bibs: string[]) {
  const out = new Set<string>();
  for (const b of bibs) {
    for (const m of b.matchAll(/@(\w+)\s*\{\s*([^,\s]+)\s*,/g)) {
      if (!/^(string|preamble|comment)$/i.test(m[1])) out.add(m[2]);
    }
  }
  return [...out];
}
