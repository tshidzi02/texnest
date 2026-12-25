import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, Bold, Download, FileArchive, History, Italic, List, ListOrdered, Loader2, Play, Sigma, Share2, Heading, Image as ImageIcon, Table, ScrollText,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import {
  createTextFile, deleteFile, emailOf, fileUrl, renameFile, renameProject, saveFileContent, touchProject, updateProjectSettings, uploadBinary, watchFiles, watchProject,
} from '../lib/projects';
import { compileProject, downloadSourceZip, saveBlob, type CompileStatus } from '../lib/api';
import { parseLatexLog, type LogIssue } from '../lib/logParser';
import { extractCiteKeys, extractLabels } from '../lib/latexCompletions';
import { ENGINES, isImagePath, isTextPath, type Engine, type Project, type ProjectFile } from '../lib/types';
import CodeEditor, { type CodeEditorHandle } from '../components/CodeEditor';
import FileTree from '../components/FileTree';
import LogPanel from '../components/LogPanel';
import SplitPane from '../components/SplitPane';
import ShareModal from '../components/ShareModal';
import HistoryModal from '../components/HistoryModal';

type SaveState = 'saved' | 'saving' | 'unsaved' | 'error';

export default function EditorPage() {
  const { id: projectId = '' } = useParams();
  const { user } = useAuth();

  const [project, setProject] = useState<Project | null | undefined>(undefined);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [loadError, setLoadError] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editorFileId, setEditorFileId] = useState<string | null>(null); // last opened text file
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  // Local buffers: what the user sees, saved to Firestore with a debounce
  const buffers = useRef(new Map<string, string>());
  const dirty = useRef(new Set<string>());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const inFlight = useRef(new Map<string, Promise<void>>());
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const [saveState, setSaveState] = useState<SaveState>('saved');

  // Compile state
  const [compiling, setCompiling] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const pdfBlob = useRef<Blob | null>(null);
  const [log, setLog] = useState('');
  const [issues, setIssues] = useState<LogIssue[]>([]);
  const [status, setStatus] = useState<CompileStatus | 'error' | null>(null);
  const [compileMsg, setCompileMsg] = useState('');
  const [showLogs, setShowLogs] = useState(false);
  const [autoCompile, setAutoCompile] = useState(() => localStorage.getItem('texnest.autoCompile') === '1');
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const compileQueued = useRef(false);

  const [modal, setModal] = useState<'share' | 'history' | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  const editorRef = useRef<CodeEditorHandle>(null);

  const email = user ? emailOf(user) : '';
  const isOwner = !!project && project.ownerId === user?.uid;
  const canEdit = !!project && (isOwner || (user?.emailVerified === true && project.editorEmails.includes(email)));

  /* ---------- live data ---------- */
  useEffect(() => watchProject(projectId, setProject, (e) => setLoadError(e.message)), [projectId]);
  useEffect(
    () =>
      watchFiles(projectId, (list) => {
        for (const f of list) {
          if (f.kind === 'text' && !dirty.current.has(f.id)) buffers.current.set(f.id, f.content ?? '');
        }
        setFiles(list);
      }, (e) => setLoadError(e.message)),
    [projectId],
  );

  // Open the main file the first time files arrive
  useEffect(() => {
    if (activeId || !project || files.length === 0) return;
    const main = files.find((f) => f.path === project.mainFile) ?? files.find((f) => f.kind === 'text');
    if (main) openFile(main);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, project]);

  const activeFile = files.find((f) => f.id === activeId) ?? null;
  const editorFile = files.find((f) => f.id === editorFileId) ?? null;

  const openFile = (f: ProjectFile) => {
    setActiveId(f.id);
    setImageUrl(null);
    if (f.kind === 'text') setEditorFileId(f.id);
    else if (isImagePath(f.path)) fileUrl(f).then(setImageUrl).catch(() => setImageUrl(null));
  };

  /* ---------- saving ---------- */
  const refreshSaveState = () => setSaveState(dirty.current.size ? 'unsaved' : 'saved');

  const saveNow = useCallback(async (fileId: string) => {
    const t = timers.current.get(fileId);
    if (t) clearTimeout(t);
    timers.current.delete(fileId);
    const content = buffers.current.get(fileId);
    if (content === undefined || !dirty.current.has(fileId)) return;
    setSaveState('saving');
    const p = saveFileContent(projectId, fileId, content)
      .then(() => {
        if (buffers.current.get(fileId) === content) dirty.current.delete(fileId);
        refreshSaveState();
        rerender();
      })
      .catch((e) => {
        console.error(e);
        setSaveState('error');
      })
      .finally(() => inFlight.current.delete(fileId));
    inFlight.current.set(fileId, p);
    await p;
  }, [projectId]);

  const flushAll = useCallback(async () => {
    await Promise.all([...dirty.current].map((id) => saveNow(id)));
    await Promise.all([...inFlight.current.values()]);
    touchProject(projectId);
  }, [projectId, saveNow]);

  const onEditorChange = (value: string) => {
    if (!editorFileId) return;
    const id = editorFileId;
    buffers.current.set(id, value);
    const wasDirty = dirty.current.has(id);
    dirty.current.add(id);
    setSaveState('unsaved');
    if (!wasDirty) rerender();
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.set(id, setTimeout(() => saveNow(id), 800));
    if (autoCompile) {
      if (autoTimer.current) clearTimeout(autoTimer.current);
      autoTimer.current = setTimeout(() => compile(), 2500);
    }
  };

  // Warn before closing the tab with unsaved changes
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirty.current.size) {
        flushAll();
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [flushAll]);

  /* ---------- compiling ---------- */
  const compile = useCallback(async () => {
    if (compiling) {
      compileQueued.current = true;
      return;
    }
    setCompiling(true);
    setCompileMsg('');
    try {
      await flushAll();
      const r = await compileProject(projectId);
      setLog(r.log);
      setIssues(parseLatexLog(r.log));
      setStatus(r.status);
      setCompileMsg(`${(r.durationMs / 1000).toFixed(1)}s`);
      if (r.pdf) {
        pdfBlob.current = r.pdf;
        setPdfUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return URL.createObjectURL(r.pdf!);
        });
      }
      if (r.status === 'failure' || r.status === 'timeout') setShowLogs(true);
    } catch (e) {
      setStatus('error');
      setCompileMsg((e as Error).message);
      setLog('');
      setIssues([]);
    } finally {
      setCompiling(false);
    }
  }, [compiling, flushAll, projectId]);

  useEffect(() => {
    if (!compiling && compileQueued.current) {
      compileQueued.current = false;
      compile();
    }
  }, [compiling, compile]);

  // First compile once the project is loaded
  const compiledOnce = useRef(false);
  useEffect(() => {
    if (!compiledOnce.current && project && files.length) {
      compiledOnce.current = true;
      compile();
    }
  }, [project, files.length, compile]);

  // Ctrl/Cmd+S and Ctrl/Cmd+Enter anywhere on the page
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) {
        e.preventDefault();
        compile();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [compile]);

  /* ---------- file operations ---------- */
  const pathTaken = (p: string, exceptId?: string) => files.some((f) => f.path === p && f.id !== exceptId);
  const cleanPath = (p: string) => p.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/');

  const newFile = async (folder: string) => {
    const name = prompt('New file name (e.g. chapter1.tex, refs.bib)', 'untitled.tex');
    if (!name) return;
    const path = cleanPath(folder ? `${folder}/${name}` : name);
    if (!path || path.split('/').includes('..')) return alert('Invalid name');
    if (pathTaken(path)) return alert('A file with that name already exists');
    if (!isTextPath(path)) return alert('Use the upload button for images and other binary files.');
    const id = await createTextFile(projectId, path, '');
    buffers.current.set(id, '');
    setActiveId(id);
    setEditorFileId(id);
  };

  const newFolder = async (folder: string) => {
    const name = prompt('Folder name', 'figures');
    if (!name) return;
    const path = cleanPath(folder ? `${folder}/${name}` : name);
    if (!path || path.split('/').includes('..')) return;
    await createTextFile(projectId, `${path}/.keep`, '');
  };

  const upload = async (folder: string, list: FileList) => {
    for (const file of Array.from(list)) {
      const path = cleanPath(folder ? `${folder}/${file.name}` : file.name);
      const existing = files.find((f) => f.path === path);
      if (existing) {
        if (!confirm(`${path} exists. Replace it?`)) continue;
        await deleteFile(projectId, existing);
      }
      if (isTextPath(path)) await createTextFile(projectId, path, await file.text());
      else {
        if (file.size > 20 * 1024 * 1024) {
          alert(`${file.name} is larger than 20 MB`);
          continue;
        }
        await uploadBinary(projectId, path, file);
      }
    }
  };

  const rename = async (f: ProjectFile) => {
    const next = prompt('Rename or move (use / for folders)', f.path);
    if (!next) return;
    const path = cleanPath(next);
    if (!path || path === f.path || path.split('/').includes('..')) return;
    if (pathTaken(path, f.id)) return alert('A file with that name already exists');
    await renameFile(projectId, f.id, path);
    if (project?.mainFile === f.path) await updateProjectSettings(projectId, { mainFile: path });
  };

  const remove = async (f: ProjectFile) => {
    if (f.path === project?.mainFile) return alert('You cannot delete the main file. Set another main file first.');
    if (!confirm(`Delete ${f.path}?`)) return;
    dirty.current.delete(f.id);
    await deleteFile(projectId, f);
    if (activeId === f.id) setActiveId(null);
    if (editorFileId === f.id) setEditorFileId(null);
  };

  /* ---------- autocomplete data ---------- */
  const completionData = useMemo(
    () => ({
      labels: () => extractLabels(files.filter((f) => f.path.endsWith('.tex')).map((f) => buffers.current.get(f.id) ?? '')),
      citeKeys: () => extractCiteKeys(files.filter((f) => f.path.endsWith('.bib')).map((f) => buffers.current.get(f.id) ?? '')),
      files: () => files.filter((f) => !f.path.endsWith('.keep')).map((f) => f.path),
    }),
    [files],
  );

  /* ---------- render ---------- */
  if (loadError) return <Centered>Couldn't open this project: {loadError}</Centered>;
  if (project === undefined) return <Centered><Loader2 className="animate-spin" /></Centered>;
  if (project === null) return <Centered>Project not found. <Link to="/" className="ml-2 underline">Back</Link></Centered>;

  const errorCount = issues.filter((i) => i.level === 'error').length;
  const warnCount = issues.filter((i) => i.level === 'warning').length;
  const texFiles = files.filter((f) => f.path.endsWith('.tex'));

  const statusBadge = {
    success: 'bg-emerald-100 text-emerald-800',
    partial: 'bg-amber-100 text-amber-800',
    failure: 'bg-red-100 text-red-800',
    timeout: 'bg-red-100 text-red-800',
    error: 'bg-red-100 text-red-800',
  };

  const tool = (title: string, icon: React.ReactNode, before: string, after = '') => (
    <button
      title={title}
      disabled={!canEdit}
      onClick={() => editorRef.current?.wrapSelection(before, after)}
      className="rounded p-1.5 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
    >
      {icon}
    </button>
  );

  return (
    <div className="flex h-screen flex-col bg-white">
      {/* Top bar */}
      <header className="flex items-center gap-2 border-b border-slate-200 bg-slate-800 px-3 py-2 text-white">
        <Link to="/" className="rounded p-1.5 hover:bg-slate-700" title="Back to projects"><ArrowLeft size={18} /></Link>
        <span className="text-xl">🪶</span>
        <button
          className="max-w-[30vw] truncate rounded px-2 py-1 font-semibold hover:bg-slate-700"
          title={isOwner ? 'Rename project' : project.name}
          onClick={() => {
            if (!isOwner) return;
            const n = prompt('Project name', project.name);
            if (n) renameProject(projectId, n);
          }}
        >
          {project.name}
        </button>
        <span className="text-xs text-slate-400">
          {!online ? 'Offline - edits are kept and will sync when you reconnect' : !canEdit ? 'Read only' : saveState === 'saved' ? 'All changes saved' : saveState === 'saving' ? 'Saving…' : saveState === 'error' ? '⚠ Save failed' : 'Unsaved changes'}
        </span>

        <div className="ml-auto flex items-center gap-2 text-sm">
          <select
            value={project.engine}
            disabled={!canEdit}
            onChange={(e) => updateProjectSettings(projectId, { engine: e.target.value as Engine })}
            className="rounded bg-slate-700 px-2 py-1"
            title="Compiler"
          >
            {ENGINES.map((e) => <option key={e.value} value={e.value}>{e.label}</option>)}
          </select>
          <select
            value={project.mainFile}
            disabled={!canEdit}
            onChange={(e) => updateProjectSettings(projectId, { mainFile: e.target.value })}
            className="max-w-40 rounded bg-slate-700 px-2 py-1"
            title="Main document"
          >
            {texFiles.map((f) => <option key={f.id} value={f.path}>{f.path}</option>)}
          </select>
          <button onClick={() => setModal('history')} className="flex items-center gap-1 rounded px-2 py-1 hover:bg-slate-700"><History size={16} /> History</button>
          <button onClick={() => setModal('share')} className="flex items-center gap-1 rounded px-2 py-1 hover:bg-slate-700"><Share2 size={16} /> Share</button>
          <button
            onClick={() => downloadSourceZip(projectId, project.name).catch((e) => alert(e.message))}
            className="flex items-center gap-1 rounded px-2 py-1 hover:bg-slate-700"
            title="Download source as .zip"
          >
            <FileArchive size={16} /> Source
          </button>
          <button
            disabled={!pdfBlob.current}
            onClick={() => pdfBlob.current && saveBlob(pdfBlob.current, `${project.name}.pdf`)}
            className="flex items-center gap-1 rounded px-2 py-1 hover:bg-slate-700 disabled:opacity-40"
            title="Download PDF"
          >
            <Download size={16} /> PDF
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1">
        <SplitPane
          storageKey="texnest.split.tree"
          initial={16}
          min={8}
          max={40}
          left={
            <FileTree
              files={files}
              activeId={activeId}
              mainFile={project.mainFile}
              dirtyIds={dirty.current}
              canEdit={canEdit}
              onOpen={openFile}
              onNewFile={newFile}
              onNewFolder={newFolder}
              onUpload={upload}
              onRename={rename}
              onDelete={remove}
              onSetMain={(f) => updateProjectSettings(projectId, { mainFile: f.path })}
            />
          }
          right={
            <SplitPane
              storageKey="texnest.split.editor"
              initial={52}
              min={20}
              max={80}
              left={
                <div className="flex h-full flex-col">
                  {/* Formatting toolbar */}
                  <div className="flex items-center gap-0.5 border-b border-slate-200 bg-slate-50 px-2 py-1">
                    {tool('Bold (Ctrl+B)', <Bold size={15} />, '\\textbf{', '}')}
                    {tool('Italic (Ctrl+I)', <Italic size={15} />, '\\textit{', '}')}
                    {tool('Section', <Heading size={15} />, '\\section{', '}')}
                    {tool('Bulleted list', <List size={15} />, '\\begin{itemize}\n  \\item ', '\n\\end{itemize}')}
                    {tool('Numbered list', <ListOrdered size={15} />, '\\begin{enumerate}\n  \\item ', '\n\\end{enumerate}')}
                    {tool('Equation', <Sigma size={15} />, '\\begin{equation}\n  ', '\n\\end{equation}')}
                    {tool('Figure', <ImageIcon size={15} />, '\\begin{figure}[h]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{', '}\n  \\caption{}\n  \\label{fig:}\n\\end{figure}')}
                    {tool('Table', <Table size={15} />, '\\begin{table}[h]\n  \\centering\n  \\begin{tabular}{ll}\n    ', ' & \\\\\n  \\end{tabular}\n  \\caption{}\n\\end{table}')}
                    <span className="ml-auto truncate pl-2 text-xs text-slate-500">{activeFile?.path}</span>
                  </div>
                  <div className="relative min-h-0 flex-1">
                    {editorFile && (
                      <div className={`h-full ${activeFile?.kind === 'binary' ? 'hidden' : ''}`}>
                        <CodeEditor
                          ref={editorRef}
                          fileId={editorFile.id}
                          value={buffers.current.get(editorFile.id) ?? ''}
                          readOnly={!canEdit}
                          onChange={onEditorChange}
                          onCompile={compile}
                          completionData={completionData}
                        />
                      </div>
                    )}
                    {activeFile?.kind === 'binary' && (
                      <div className="flex h-full flex-col items-center justify-center gap-3 bg-slate-50 p-6 text-sm text-slate-600">
                        {imageUrl ? <img src={imageUrl} alt={activeFile.path} className="max-h-[70%] max-w-full rounded border bg-white shadow" /> : <div>Binary file</div>}
                        <div>{activeFile.path} · {((activeFile.size ?? 0) / 1024).toFixed(1)} KB</div>
                        <code className="rounded bg-white px-2 py-1 text-xs">\includegraphics{'{'}{activeFile.path}{'}'}</code>
                      </div>
                    )}
                    {!editorFile && activeFile?.kind !== 'binary' && (
                      <div className="flex h-full items-center justify-center text-sm text-slate-500">Select a file to edit</div>
                    )}
                  </div>
                </div>
              }
              right={
                <div className="flex h-full flex-col bg-slate-100">
                  <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-2 py-1.5">
                    <button
                      onClick={compile}
                      className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
                      title="Recompile (Ctrl+S / Ctrl+Enter)"
                    >
                      {compiling ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />} Recompile
                    </button>
                    <label className="flex items-center gap-1 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={autoCompile}
                        onChange={(e) => {
                          setAutoCompile(e.target.checked);
                          localStorage.setItem('texnest.autoCompile', e.target.checked ? '1' : '0');
                        }}
                      />
                      Auto compile
                    </label>
                    {status && (
                      <span className={`rounded px-2 py-0.5 text-xs ${statusBadge[status]}`} title={compileMsg}>
                        {status === 'error' ? 'Error' : status} {status !== 'error' && compileMsg}
                      </span>
                    )}
                    <button
                      onClick={() => setShowLogs(!showLogs)}
                      className={`ml-auto flex items-center gap-1 rounded px-2 py-1 text-xs ${showLogs ? 'bg-slate-200' : 'hover:bg-slate-100'}`}
                    >
                      <ScrollText size={14} /> Logs
                      {errorCount > 0 && <span className="rounded-full bg-red-600 px-1.5 text-white">{errorCount}</span>}
                      {warnCount > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-white">{warnCount}</span>}
                    </button>
                  </div>
                  {status === 'error' && (
                    <div className="border-b border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">Compile request failed: {compileMsg}</div>
                  )}
                  <div className="min-h-0 flex-1">
                    {showLogs ? (
                      <LogPanel
                        issues={issues}
                        rawLog={log}
                        onClose={() => setShowLogs(false)}
                        onJump={(issue) => {
                          const target = (issue.file && files.find((f) => f.path === issue.file)) || files.find((f) => f.path === project.mainFile);
                          if (!target) return;
                          openFile(target);
                          setTimeout(() => editorRef.current?.goToLine(issue.line!), 50);
                        }}
                      />
                    ) : pdfUrl ? (
                      <iframe key={pdfUrl} src={`${pdfUrl}#view=FitH`} title="PDF preview" className="h-full w-full border-0" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-sm text-slate-500">
                        {compiling ? 'Compiling…' : 'Press Recompile to see your PDF'}
                      </div>
                    )}
                  </div>
                </div>
              }
            />
          }
        />
      </div>

      {modal === 'share' && <ShareModal project={project} isOwner={isOwner} onClose={() => setModal(null)} />}
      {modal === 'history' && user && (
        <HistoryModal
          projectId={projectId}
          user={user}
          canEdit={canEdit}
          files={files}
          getContent={(id) => buffers.current.get(id) ?? ''}
          beforeRestore={async () => {
            await flushAll();
            dirty.current.clear();
          }}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-screen items-center justify-center text-slate-600">{children}</div>;
}
