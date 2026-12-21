import type { Timestamp } from 'firebase/firestore';

export type Engine = 'pdflatex' | 'xelatex' | 'lualatex';
export const ENGINES: { value: Engine; label: string }[] = [
  { value: 'pdflatex', label: 'pdfLaTeX' },
  { value: 'xelatex', label: 'XeLaTeX' },
  { value: 'lualatex', label: 'LuaLaTeX' },
];

export interface Project {
  id: string;
  name: string;
  ownerId: string;
  ownerEmail: string;
  /** Everyone with access, lower-cased (owner included). Used for queries + rules. */
  memberEmails: string[];
  /** Subset of memberEmails who can edit (owner included). */
  editorEmails: string[];
  engine: Engine;
  mainFile: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProjectFile {
  id: string;
  path: string;
  kind: 'text' | 'binary';
  content?: string;
  storagePath?: string;
  size?: number;
  updatedAt?: Timestamp;
}

export interface NewFile {
  path: string;
  kind: 'text' | 'binary';
  content?: string;
  blob?: Blob;
}

export interface Version {
  id: string;
  label: string;
  createdAt?: Timestamp;
  createdBy: string;
  files: { path: string; content: string }[];
}

export const TEXT_EXTENSIONS = [
  'tex', 'bib', 'cls', 'sty', 'bst', 'bbx', 'cbx', 'txt', 'md', 'csv', 'dat', 'tikz', 'ltx', 'def', 'cfg', 'lco', 'clo', 'dtx', 'ins', 'latexmkrc', 'json', 'yaml', 'yml', 'lua', 'py', 'r', 'm', 'gnuplot', 'asy',
];

export function isTextPath(path: string) {
  const name = path.split('/').pop() || '';
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : name.toLowerCase();
  return TEXT_EXTENSIONS.includes(ext);
}

export function isImagePath(path: string) {
  return /\.(png|jpe?g|gif|svg|webp)$/i.test(path);
}
