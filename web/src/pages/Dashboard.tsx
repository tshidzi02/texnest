import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { signOut, sendEmailVerification } from 'firebase/auth';
import { Copy, Download, FileArchive, LogOut, Pencil, Plus, Search, Trash2, Users } from 'lucide-react';
import { auth } from '../lib/firebase';
import { useAuth } from '../lib/auth';
import { copyProject, createProject, deleteProject, renameProject, watchMyProjects } from '../lib/projects';
import { TEMPLATES } from '../lib/templates';
import { readZip } from '../lib/zipImport';
import type { Project } from '../lib/types';
import Modal from '../components/Modal';
import { canInstall, isInstalledApp, onInstallChange, promptInstall } from '../lib/install';

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [busy, setBusy] = useState('');
  const zipRef = useRef<HTMLInputElement>(null);
  const [installable, setInstallable] = useState(canInstall());
  useEffect(() => onInstallChange(() => setInstallable(canInstall())), []);

  useEffect(() => watchMyProjects(user!, setProjects, (e) => setError(e.message)), [user]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const importZip = (file: File) =>
    run('Importing zip…', async () => {
      const { files, mainFile } = await readZip(file);
      const id = await createProject(user!, file.name.replace(/\.zip$/i, ''), files, mainFile);
      navigate(`/project/${id}`);
    });

  const shown = (projects ?? []).filter((p) => p.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-6 py-3">
        <span className="text-2xl">🪶</span>
        <span className="text-lg font-bold">TexNest</span>
        {installable && !isInstalledApp() && (
          <button onClick={promptInstall} className="ml-auto flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700" title="Install TexNest as an app on this computer">
            <Download size={15} /> Install app
          </button>
        )}
        <span className={`${installable && !isInstalledApp() ? '' : 'ml-auto '}text-sm text-slate-600`}>{user?.displayName || user?.email}</span>
        <button onClick={() => signOut(auth)} className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100">
          <LogOut size={15} /> Sign out
        </button>
      </header>

      {user && !user.emailVerified && user.providerData[0]?.providerId === 'password' && (
        <div className="border-b border-amber-200 bg-amber-50 px-6 py-2 text-sm text-amber-900">
          Verify your email to see projects shared with you.{' '}
          <button className="underline" onClick={() => sendEmailVerification(user)}>Resend email</button>{' '}
          · <button className="underline" onClick={() => user.reload().then(() => location.reload())}>I've verified</button>
        </div>
      )}

      <main className="mx-auto max-w-5xl px-6 py-8">
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">Your projects</h1>
          <div className="ml-auto flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5">
            <Search size={15} className="text-slate-400" />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search projects" className="text-sm outline-none" />
          </div>
          <button onClick={() => zipRef.current?.click()} className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm hover:bg-slate-50">
            <FileArchive size={16} /> Upload .zip
          </button>
          <input ref={zipRef} type="file" accept=".zip" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importZip(f);
            e.target.value = '';
          }} />
          <button onClick={() => setShowNew(true)} className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
            <Plus size={16} /> New project
          </button>
        </div>

        {busy && <p className="mb-4 text-sm text-slate-600">{busy}</p>}
        {error && <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {projects === null ? (
          <p className="text-slate-500">Loading…</p>
        ) : shown.length === 0 ? (
          <div className="rounded-xl border-2 border-dashed border-slate-300 p-12 text-center text-slate-500">
            No projects yet — create one from a template or upload a .zip (e.g. exported from Overleaf).
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr><th className="px-4 py-2">Name</th><th className="px-4 py-2">Owner</th><th className="px-4 py-2">Last modified</th><th className="w-32" /></tr>
              </thead>
              <tbody>
                {shown.map((p) => {
                  const mine = p.ownerId === user!.uid;
                  return (
                    <tr key={p.id} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link to={`/project/${p.id}`} className="font-medium text-emerald-700 hover:underline">{p.name}</Link>
                        {p.memberEmails.length > 1 && <Users size={13} className="ml-2 inline text-slate-400" />}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{mine ? 'You' : p.ownerEmail}</td>
                      <td className="px-4 py-3 text-slate-600">{p.updatedAt?.toDate().toLocaleString() ?? '—'}</td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <ActionBtn title="Make a copy" onClick={() => run('Copying…', async () => { await copyProject(user!, p); })}><Copy size={15} /></ActionBtn>
                          {mine && (
                            <>
                              <ActionBtn title="Rename" onClick={() => {
                                const name = prompt('New name', p.name);
                                if (name) run('Renaming…', () => renameProject(p.id, name));
                              }}><Pencil size={15} /></ActionBtn>
                              <ActionBtn title="Delete" danger onClick={() => {
                                if (confirm(`Delete "${p.name}" permanently?`)) run('Deleting…', () => deleteProject(p.id));
                              }}><Trash2 size={15} /></ActionBtn>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {showNew && (
        <NewProjectModal
          onClose={() => setShowNew(false)}
          onCreate={(name, templateId) =>
            run('Creating…', async () => {
              const t = TEMPLATES.find((x) => x.id === templateId)!;
              const id = await createProject(user!, name, t.files, t.mainFile, t.engine);
              navigate(`/project/${id}`);
            })
          }
        />
      )}
    </div>
  );
}

function ActionBtn({ children, title, onClick, danger }: { children: React.ReactNode; title: string; onClick(): void; danger?: boolean }) {
  return (
    <button title={title} onClick={onClick} className={`rounded p-1.5 text-slate-500 ${danger ? 'hover:bg-red-50 hover:text-red-600' : 'hover:bg-slate-200'}`}>
      {children}
    </button>
  );
}

function NewProjectModal({ onClose, onCreate }: { onClose(): void; onCreate(name: string, templateId: string): void }) {
  const [name, setName] = useState('');
  const [template, setTemplate] = useState('blank');
  return (
    <Modal title="New project" onClose={onClose} wide>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Project name" className="mb-4 w-full rounded-lg border border-slate-300 px-3 py-2" />
      <div className="grid grid-cols-2 gap-3">
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            onClick={() => setTemplate(t.id)}
            className={`rounded-lg border p-3 text-left ${template === t.id ? 'border-emerald-500 bg-emerald-50 ring-1 ring-emerald-500' : 'border-slate-200 hover:bg-slate-50'}`}
          >
            <div className="font-medium">{t.name}</div>
            <div className="text-xs text-slate-500">{t.description}</div>
          </button>
        ))}
      </div>
      <button
        onClick={() => {
          onCreate(name || TEMPLATES.find((t) => t.id === template)!.name, template);
          onClose();
        }}
        className="mt-5 w-full rounded-lg bg-emerald-600 py-2.5 font-medium text-white hover:bg-emerald-700"
      >
        Create
      </button>
    </Modal>
  );
}
