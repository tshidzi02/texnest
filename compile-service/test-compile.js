// Quick local test of the compiler (needs latexmk installed): node test-compile.js
import fs from 'node:fs/promises';
import { compileLatex } from './latex.js';

const files = [
  {
    path: 'main.tex',
    content: String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
\section{Hello}\label{sec:hello}
Hello from TexNest! See Section~\ref{sec:hello} and \cite{knuth}.
\input{chapters/extra}
\bibliographystyle{plain}
\bibliography{refs}
\end{document}`,
  },
  { path: 'chapters/extra.tex', content: 'An included file with maths: $e^{i\\pi}+1=0$.' },
  {
    path: 'refs.bib',
    content: '@book{knuth, author={Donald Knuth}, title={The TeXbook}, year={1984}, publisher={Addison-Wesley}}',
  },
];

for (const engine of ['pdflatex', 'xelatex', 'lualatex']) {
  const r = await compileLatex(files, { mainFile: 'main.tex', engine });
  console.log(engine, r.status, r.pdf ? `${r.pdf.length} bytes` : 'no pdf', `${r.durationMs}ms`);
  if (engine === 'pdflatex' && r.pdf) await fs.writeFile('test-output.pdf', r.pdf);
}

const broken = await compileLatex(
  [{ path: 'main.tex', content: '\\documentclass{article}\\begin{document}\n\\badcommand\n\\end{document}' }],
  { mainFile: 'main.tex', engine: 'pdflatex' },
);
console.log('broken doc ->', broken.status, broken.log.match(/^.*:\d+: .*$/m)?.[0]);

try {
  await compileLatex([{ path: '../evil.tex', content: '' }], { mainFile: 'main.tex' });
} catch (e) {
  console.log('path traversal blocked ->', e.message);
}
