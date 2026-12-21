import type { Engine, NewFile } from './types';

export interface Template {
  id: string;
  name: string;
  description: string;
  engine: Engine;
  mainFile: string;
  files: NewFile[];
}

const t = (path: string, content: string): NewFile => ({ path, kind: 'text', content });

const refsBib = String.raw`@book{knuth1984,
  author    = {Donald E. Knuth},
  title     = {The {\TeX}book},
  publisher = {Addison-Wesley},
  year      = {1984}
}

@article{lamport1994,
  author  = {Leslie Lamport},
  title   = {{\LaTeX}: A Document Preparation System},
  journal = {Addison-Wesley},
  year    = {1994}
}
`;

export const TEMPLATES: Template[] = [
  {
    id: 'blank',
    name: 'Blank project',
    description: 'A minimal article to start from scratch.',
    engine: 'pdflatex',
    mainFile: 'main.tex',
    files: [
      t('main.tex', String.raw`\documentclass{article}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}

\title{Untitled}
\author{}
\date{\today}

\begin{document}
\maketitle

Start writing here.

\end{document}
`),
    ],
  },
  {
    id: 'article',
    name: 'Article with references',
    description: 'Sections, maths, figures, tables and a BibTeX bibliography.',
    engine: 'pdflatex',
    mainFile: 'main.tex',
    files: [
      t('main.tex', String.raw`\documentclass[11pt,a4paper]{article}
\usepackage[T1]{fontenc}
\usepackage{amsmath, amssymb, amsthm}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage[margin=2.5cm]{geometry}
\usepackage{hyperref}

\newtheorem{theorem}{Theorem}

\title{A Sample Article}
\author{Your Name}
\date{\today}

\begin{document}
\maketitle

\begin{abstract}
This is a short abstract describing the paper.
\end{abstract}

\section{Introduction}\label{sec:intro}
\LaTeX{} was built on top of \TeX{}~\cite{knuth1984,lamport1994}.
Section~\ref{sec:maths} shows some maths.

\section{Mathematics}\label{sec:maths}
\begin{theorem}
For all $n \ge 1$,
\begin{equation}\label{eq:sum}
  \sum_{k=1}^{n} k = \frac{n(n+1)}{2}.
\end{equation}
\end{theorem}
Equation~\eqref{eq:sum} is proved by induction.

\section{Tables}
\begin{table}[h]
  \centering
  \begin{tabular}{lrr}
    \toprule
    Item & Qty & Price \\
    \midrule
    Apples & 3 & 12.00 \\
    Pears  & 5 & 20.50 \\
    \bottomrule
  \end{tabular}
  \caption{A small table.}
\end{table}

\bibliographystyle{plain}
\bibliography{refs}

\end{document}
`),
      t('refs.bib', refsBib),
    ],
  },
  {
    id: 'report',
    name: 'Report / thesis',
    description: 'Multi-file report with chapters, table of contents and appendix.',
    engine: 'pdflatex',
    mainFile: 'main.tex',
    files: [
      t('main.tex', String.raw`\documentclass[12pt,a4paper]{report}
\usepackage[T1]{fontenc}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage[margin=2.5cm]{geometry}
\usepackage{hyperref}

\title{Project Report}
\author{Your Name \\ Student number}
\date{\today}

\begin{document}
\maketitle
\tableofcontents

\include{chapters/introduction}
\include{chapters/method}

\appendix
\chapter{Extra material}
Appendix content.

\bibliographystyle{plain}
\bibliography{refs}
\end{document}
`),
      t('chapters/introduction.tex', String.raw`\chapter{Introduction}
This chapter introduces the problem. See~\cite{knuth1984}.
`),
      t('chapters/method.tex', String.raw`\chapter{Method}
\section{Approach}
Describe your approach here.
`),
      t('refs.bib', refsBib),
    ],
  },
  {
    id: 'beamer',
    name: 'Presentation (Beamer)',
    description: 'Slides with the Beamer class.',
    engine: 'pdflatex',
    mainFile: 'main.tex',
    files: [
      t('main.tex', String.raw`\documentclass{beamer}
\usetheme{Madrid}
\title{My Presentation}
\author{Your Name}
\date{\today}

\begin{document}
\frame{\titlepage}

\begin{frame}{Outline}
  \tableofcontents
\end{frame}

\section{Introduction}
\begin{frame}{Introduction}
  \begin{itemize}
    \item<1-> First point
    \item<2-> Second point
    \item<3-> Third point
  \end{itemize}
\end{frame}

\section{Maths}
\begin{frame}{An equation}
  \[ e^{i\pi} + 1 = 0 \]
\end{frame}
\end{document}
`),
    ],
  },
  {
    id: 'cv',
    name: 'CV / résumé',
    description: 'Clean one-page CV with no special packages.',
    engine: 'pdflatex',
    mainFile: 'main.tex',
    files: [
      t('main.tex', String.raw`\documentclass[10pt,a4paper]{article}
\usepackage[T1]{fontenc}
\usepackage[margin=1.8cm]{geometry}
\usepackage{enumitem}
\usepackage{titlesec}
\usepackage[hidelinks]{hyperref}
\pagestyle{empty}
\setlist{nosep, leftmargin=*}
\titleformat{\section}{\large\bfseries}{}{0pt}{}[\titlerule]

\begin{document}
\begin{center}
  {\Huge\bfseries Your Name}\\[4pt]
  Johannesburg, South Africa \textbullet{} you@example.com \textbullet{} \href{https://github.com/you}{github.com/you}
\end{center}

\section{Experience}
\textbf{Full-stack Developer} \hfill 2024 -- present\\
\emph{Company}
\begin{itemize}
  \item Built React + Firebase web apps.
  \item Designed REST APIs with FastAPI and PostgreSQL.
\end{itemize}

\section{Education}
\textbf{BSc Computing} \hfill expected 2027\\
University

\section{Skills}
React, TypeScript, Python, Node.js, PostgreSQL, Firebase, \LaTeX
\end{document}
`),
    ],
  },
  {
    id: 'homework',
    name: 'Maths assignment',
    description: 'Questions and answers with amsmath and theorem environments.',
    engine: 'pdflatex',
    mainFile: 'main.tex',
    files: [
      t('main.tex', String.raw`\documentclass[11pt]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{amsmath, amssymb, amsthm}
\usepackage{enumitem}

\newtheorem*{question}{Question}
\renewcommand{\qedsymbol}{$\blacksquare$}

\title{Assignment 1}
\author{Name \quad Student no.}
\date{}

\begin{document}
\maketitle

\begin{question}[1]
Show that $\sqrt{2}$ is irrational.
\end{question}
\begin{proof}
Suppose $\sqrt{2} = p/q$ in lowest terms. Then $p^2 = 2q^2$, so $p$ is even \dots
\end{proof}

\begin{question}[2]
Solve the system
\[
\begin{pmatrix} 2 & 1 \\ 1 & 3 \end{pmatrix}
\begin{pmatrix} x \\ y \end{pmatrix}
=
\begin{pmatrix} 5 \\ 10 \end{pmatrix}.
\]
\end{question}
\begin{align*}
  2x + y &= 5 \\
  x + 3y &= 10 \implies x = 1,\; y = 3.
\end{align*}
\end{document}
`),
    ],
  },
  {
    id: 'xelatex',
    name: 'XeLaTeX (system fonts & Unicode)',
    description: 'Uses fontspec — any OpenType font, direct Unicode input.',
    engine: 'xelatex',
    mainFile: 'main.tex',
    files: [
      t('main.tex', String.raw`\documentclass{article}
\usepackage{fontspec}
\setmainfont{TeX Gyre Pagella}
\usepackage{polyglossia}
\setdefaultlanguage{english}

\begin{document}
\section*{Unicode just works}
Café, naïve, Ṱhohoyanḓou, Ελληνικά, Привет — typed directly.

Compile this project with \textbf{XeLaTeX} (set in the toolbar).
\end{document}
`),
    ],
  },
  {
    id: 'letter',
    name: 'Formal letter',
    description: 'Standard letter class layout.',
    engine: 'pdflatex',
    mainFile: 'main.tex',
    files: [
      t('main.tex', String.raw`\documentclass[11pt]{letter}
\usepackage[margin=2.5cm]{geometry}
\signature{Your Name}
\address{Your Street \\ Johannesburg \\ South Africa}

\begin{document}
\begin{letter}{Recipient Name \\ Company \\ Address}
\opening{Dear Sir or Madam,}

I am writing to \dots

\closing{Yours faithfully,}
\end{letter}
\end{document}
`),
    ],
  },
];
