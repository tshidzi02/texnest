import { useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FileText, FilePlus, FolderPlus, Folder, Image as ImageIcon, Pencil, Star, Trash2, Upload, File as FileIcon, BookOpen } from 'lucide-react';
import type { ProjectFile } from '../lib/types';

interface Props {
  files: ProjectFile[];
  activeId: string | null;
  mainFile: string;
  dirtyIds: Set<string>;
  canEdit: boolean;
  onOpen(file: ProjectFile): void;
  onNewFile(folder: string): void;
  onNewFolder(folder: string): void;
  onUpload(folder: string, files: FileList): void;
  onRename(file: ProjectFile): void;
  onDelete(file: ProjectFile): void;
  onSetMain(file: ProjectFile): void;
}

interface Node {
  name: string;
  path: string;
  children: Map<string, Node>;
  file?: ProjectFile;
}

function buildTree(files: ProjectFile[]): Node {
  const root: Node = { name: '', path: '', children: new Map() };
  for (const f of files) {
    const parts = f.path.split('/');
    let node = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join('/');
      if (!node.children.has(part)) node.children.set(part, { name: part, path, children: new Map() });
      node = node.children.get(part)!;
      if (i === parts.length - 1) node.file = f;
    });
  }
  return root;
}

function iconFor(path: string) {
  if (/\.(png|jpe?g|gif|svg|webp|pdf|eps)$/i.test(path)) return <ImageIcon size={15} className="text-violet-500" />;
  if (path.endsWith('.bib')) return <BookOpen size={15} className="text-amber-600" />;
  if (path.endsWith('.tex')) return <FileText size={15} className="text-emerald-600" />;
  return <FileIcon size={15} className="text-slate-500" />;
}

export default function FileTree(props: Props) {
  const tree = useMemo(() => buildTree(props.files.filter((f) => !f.path.endsWith('.keep'))), [props.files]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [selectedFolder, setSelectedFolder] = useState('');
  const uploadRef = useRef<HTMLInputElement>(null);

  // Folders that only exist through a .keep placeholder should still appear
  const keepFolders = props.files.filter((f) => f.path.endsWith('/.keep')).map((f) => f.path.slice(0, -6));
  for (const folder of keepFolders) {
    let node = tree;
    folder.split('/').forEach((part, i, arr) => {
      const path = arr.slice(0, i + 1).join('/');
      if (!node.children.has(part)) node.children.set(part, { name: part, path, children: new Map() });
      node = node.children.get(part)!;
    });
  }

  const toggle = (path: string) => {
    const next = new Set(collapsed);
    next.has(path) ? next.delete(path) : next.add(path);
    setCollapsed(next);
  };

  const render = (node: Node, depth: number) => {
    const entries = [...node.children.values()].sort((a, b) => {
      const af = !a.file, bf = !b.file;
      if (af !== bf) return af ? -1 : 1; // folders first
      return a.name.localeCompare(b.name);
    });
    return entries.map((child) => {
      const pad = { paddingLeft: 8 + depth * 14 };
      if (!child.file) {
        const isOpen = !collapsed.has(child.path);
        return (
          <div key={child.path}>
            <div
              style={pad}
              onClick={() => {
                toggle(child.path);
                setSelectedFolder(child.path);
              }}
              className={`flex cursor-pointer items-center gap-1 py-1 pr-2 text-sm hover:bg-slate-100 ${selectedFolder === child.path ? 'bg-slate-100' : ''}`}
            >
              {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <Folder size={15} className="text-sky-500" />
              <span className="truncate">{child.name}</span>
            </div>
            {isOpen && render(child, depth + 1)}
          </div>
        );
      }
      const f = child.file;
      const active = f.id === props.activeId;
      const isMain = f.path === props.mainFile;
      return (
        <div
          key={f.id}
          style={pad}
          onClick={() => {
            props.onOpen(f);
            setSelectedFolder(f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '');
          }}
          className={`group flex cursor-pointer items-center gap-1.5 py-1 pr-1 text-sm ${active ? 'bg-emerald-50 text-emerald-900' : 'hover:bg-slate-100'}`}
        >
          <span className="w-3.5" />
          {iconFor(f.path)}
          <span className={`flex-1 truncate ${isMain ? 'font-semibold' : ''}`}>{child.name}</span>
          {props.dirtyIds.has(f.id) && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" title="Unsaved" />}
          {isMain && <Star size={12} className="fill-amber-400 text-amber-400" />}
          {props.canEdit && (
            <span className="hidden items-center gap-0.5 group-hover:flex">
              {f.path.endsWith('.tex') && !isMain && (
                <IconBtn title="Set as main file" onClick={() => props.onSetMain(f)}><Star size={13} /></IconBtn>
              )}
              <IconBtn title="Rename / move" onClick={() => props.onRename(f)}><Pencil size={13} /></IconBtn>
              <IconBtn title="Delete" onClick={() => props.onDelete(f)}><Trash2 size={13} /></IconBtn>
            </span>
          )}
        </div>
      );
    });
  };

  return (
    <div className="flex h-full flex-col bg-slate-50">
      <div className="flex items-center justify-between border-b border-slate-200 px-2 py-1.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Files</span>
        {props.canEdit && (
          <div className="flex gap-0.5">
            <IconBtn title="New file" onClick={() => props.onNewFile(selectedFolder)}><FilePlus size={16} /></IconBtn>
            <IconBtn title="New folder" onClick={() => props.onNewFolder(selectedFolder)}><FolderPlus size={16} /></IconBtn>
            <IconBtn title="Upload files (images, .bib, .sty …)" onClick={() => uploadRef.current?.click()}><Upload size={16} /></IconBtn>
            <input
              ref={uploadRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files?.length) props.onUpload(selectedFolder, e.target.files);
                e.target.value = '';
              }}
            />
          </div>
        )}
      </div>
      <div className="flex-1 overflow-auto py-1" onClick={(e) => e.target === e.currentTarget && setSelectedFolder('')}>
        {render(tree, 0)}
      </div>
      {selectedFolder && props.canEdit && (
        <div className="border-t border-slate-200 px-2 py-1 text-[11px] text-slate-500">New files go into <b>{selectedFolder}/</b></div>
      )}
    </div>
  );
}

function IconBtn({ children, title, onClick }: { children: React.ReactNode; title: string; onClick(): void }) {
  return (
    <button
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
    >
      {children}
    </button>
  );
}
