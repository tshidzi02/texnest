import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import Modal from './Modal';
import { restoreVersion, saveVersion, watchVersions } from '../lib/projects';
import type { ProjectFile, Version } from '../lib/types';

interface Props {
  projectId: string;
  user: User;
  canEdit: boolean;
  files: ProjectFile[];
  getContent(fileId: string): string;
  beforeRestore(): Promise<void>;
  onClose(): void;
}

export default function HistoryModal({ projectId, user, canEdit, files, getContent, beforeRestore, onClose }: Props) {
  const [versions, setVersions] = useState<Version[]>([]);
  const [label, setLabel] = useState('');
  const [preview, setPreview] = useState<Version | null>(null);
  const [previewPath, setPreviewPath] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => watchVersions(projectId, setVersions), [projectId]);

  const snapshot = async () => {
    setError('');
    setBusy(true);
    try {
      const textFiles = files.filter((f) => f.kind === 'text').map((f) => ({ path: f.path, content: getContent(f.id) }));
      await saveVersion(projectId, user, label, textFiles);
      setLabel('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (v: Version) => {
    if (!confirm(`Restore "${v.label}"? Current text files will be replaced. (Tip: save a version of the current state first.)`)) return;
    setBusy(true);
    try {
      await beforeRestore();
      await restoreVersion(projectId, v, files);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const shown = preview?.files.find((f) => f.path === previewPath) ?? preview?.files[0];

  return (
    <Modal title="History & versions" onClose={onClose} wide>
      {canEdit && (
        <div className="mb-4 flex gap-2">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label, e.g. 'Draft sent to supervisor'"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button disabled={busy} onClick={snapshot} className="rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white disabled:opacity-50">
            Save current version
          </button>
        </div>
      )}
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
      <div className="grid grid-cols-[220px_1fr] gap-4">
        <ul className="max-h-[55vh] space-y-1 overflow-auto">
          {versions.length === 0 && <li className="text-sm text-slate-500">No saved versions yet.</li>}
          {versions.map((v) => (
            <li
              key={v.id}
              onClick={() => {
                setPreview(v);
                setPreviewPath(v.files[0]?.path ?? '');
              }}
              className={`cursor-pointer rounded-lg border p-2 text-sm ${preview?.id === v.id ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200 hover:bg-slate-50'}`}
            >
              <div className="font-medium">{v.label}</div>
              <div className="text-xs text-slate-500">
                {v.createdAt?.toDate().toLocaleString() ?? 'saving…'} · {v.createdBy}
              </div>
            </li>
          ))}
        </ul>
        <div className="min-w-0">
          {preview ? (
            <>
              <div className="mb-2 flex items-center gap-2">
                <select value={shown?.path} onChange={(e) => setPreviewPath(e.target.value)} className="flex-1 rounded border border-slate-300 px-2 py-1 text-sm">
                  {preview.files.map((f) => <option key={f.path}>{f.path}</option>)}
                </select>
                {canEdit && (
                  <button disabled={busy} onClick={() => restore(preview)} className="rounded-lg border border-emerald-600 px-3 py-1 text-sm text-emerald-700 hover:bg-emerald-50">
                    Restore this version
                  </button>
                )}
              </div>
              <pre className="max-h-[48vh] overflow-auto rounded-lg bg-slate-50 p-3 font-mono text-xs whitespace-pre-wrap">{shown?.content}</pre>
            </>
          ) : (
            <p className="text-sm text-slate-500">Select a version to preview it.</p>
          )}
        </div>
      </div>
    </Modal>
  );
}
