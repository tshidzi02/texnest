import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import Modal from './Modal';
import { addCollaborator, removeCollaborator } from '../lib/projects';
import type { Project } from '../lib/types';

export default function ShareModal({ project, isOwner, onClose }: { project: Project; isOwner: boolean; onClose(): void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async () => {
    setError('');
    setBusy(true);
    try {
      await addCollaborator(project.id, email, role);
      setEmail('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Share project" onClose={onClose}>
      {isOwner ? (
        <>
          <div className="flex gap-2">
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add()}
              placeholder="friend@example.com"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select value={role} onChange={(e) => setRole(e.target.value as 'editor' | 'viewer')} className="rounded-lg border border-slate-300 px-2 text-sm">
              <option value="editor">Can edit</option>
              <option value="viewer">Can view</option>
            </select>
          </div>
          <button disabled={busy || !email} onClick={add} className="mt-2 w-full rounded-lg bg-emerald-600 py-2 text-sm font-medium text-white disabled:opacity-50">
            Share
          </button>
          {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
          <p className="mt-2 text-xs text-slate-500">
            They sign in with that email (Google, or a verified email/password account) and the project appears on their dashboard.
          </p>
        </>
      ) : (
        <p className="text-sm text-slate-600">Only the owner can change sharing.</p>
      )}

      <h3 className="mt-5 mb-2 text-sm font-semibold">People with access</h3>
      <ul className="divide-y divide-slate-100 text-sm">
        {project.memberEmails.map((m) => (
          <li key={m} className="flex items-center gap-2 py-2">
            <span className="flex-1 truncate">{m}</span>
            <span className="text-xs text-slate-500">
              {m === project.ownerEmail ? 'Owner' : project.editorEmails.includes(m) ? 'Editor' : 'Viewer'}
            </span>
            {isOwner && m !== project.ownerEmail && (
              <button onClick={() => removeCollaborator(project.id, m)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Remove">
                <Trash2 size={14} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}
