// All Firestore / Storage reads and writes live here.
import {
  addDoc, collection, deleteDoc, doc, getDocs, onSnapshot, orderBy, query, serverTimestamp,
  updateDoc, where, writeBatch, arrayUnion, arrayRemove, setDoc, getDoc,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import type { User } from 'firebase/auth';
import { db, storage } from './firebase';
import type { Engine, NewFile, Project, ProjectFile, Version } from './types';

const projectsCol = collection(db, 'projects');
const filesCol = (pid: string) => collection(db, 'projects', pid, 'files');
const versionsCol = (pid: string) => collection(db, 'projects', pid, 'versions');

export const emailOf = (u: User) => (u.email || '').toLowerCase();

/* ---------------- Projects ---------------- */

/** Live list of projects the user owns + projects shared with them. */
export function watchMyProjects(user: User, cb: (projects: Project[]) => void, onError?: (e: Error) => void) {
  const owned = new Map<string, Project>();
  const shared = new Map<string, Project>();
  const emit = () => {
    const all = new Map([...shared, ...owned]);
    cb([...all.values()].sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0)));
  };
  const unsubs = [
    onSnapshot(query(projectsCol, where('ownerId', '==', user.uid)), (s) => {
      owned.clear();
      s.forEach((d) => owned.set(d.id, { id: d.id, ...d.data() } as Project));
      emit();
    }, onError),
  ];
  // Shared projects only for verified emails (matches the security rules)
  if (user.emailVerified && user.email) {
    unsubs.push(
      onSnapshot(query(projectsCol, where('memberEmails', 'array-contains', emailOf(user))), (s) => {
        shared.clear();
        s.forEach((d) => shared.set(d.id, { id: d.id, ...d.data() } as Project));
        emit();
      }, onError),
    );
  }
  return () => unsubs.forEach((u) => u());
}

export function watchProject(pid: string, cb: (p: Project | null) => void, onError?: (e: Error) => void) {
  return onSnapshot(doc(db, 'projects', pid), (d) => cb(d.exists() ? ({ id: d.id, ...d.data() } as Project) : null), onError);
}

export async function createProject(user: User, name: string, files: NewFile[], mainFile = 'main.tex', engine: Engine = 'pdflatex') {
  const email = emailOf(user);
  const projectRef = doc(projectsCol);
  await setDoc(projectRef, {
    name: name.trim() || 'Untitled project',
    ownerId: user.uid,
    ownerEmail: email,
    memberEmails: [email],
    editorEmails: [email],
    engine,
    mainFile,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await addFiles(projectRef.id, files);
  return projectRef.id;
}

export async function renameProject(pid: string, name: string) {
  await updateDoc(doc(db, 'projects', pid), { name, updatedAt: serverTimestamp() });
}

export async function updateProjectSettings(pid: string, data: Partial<Pick<Project, 'engine' | 'mainFile'>>) {
  await updateDoc(doc(db, 'projects', pid), { ...data, updatedAt: serverTimestamp() });
}

export async function touchProject(pid: string) {
  await updateDoc(doc(db, 'projects', pid), { updatedAt: serverTimestamp() }).catch(() => {});
}

export async function deleteProject(pid: string) {
  const files = await getDocs(filesCol(pid));
  await Promise.all(
    files.docs.map(async (d) => {
      const f = d.data() as ProjectFile;
      if (f.kind === 'binary' && f.storagePath) await deleteObject(ref(storage, f.storagePath)).catch(() => {});
    }),
  );
  await batchDelete(files.docs.map((d) => d.ref));
  const versions = await getDocs(versionsCol(pid));
  await batchDelete(versions.docs.map((d) => d.ref));
  await deleteDoc(doc(db, 'projects', pid));
}

export async function copyProject(user: User, source: Project) {
  const files = await getDocs(filesCol(source.id));
  const newFiles: NewFile[] = await Promise.all(
    files.docs.map(async (d) => {
      const f = d.data() as ProjectFile;
      if (f.kind === 'binary' && f.storagePath) {
        const url = await getDownloadURL(ref(storage, f.storagePath));
        const blob = await (await fetch(url)).blob();
        return { path: f.path, kind: 'binary' as const, blob };
      }
      return { path: f.path, kind: 'text' as const, content: f.content ?? '' };
    }),
  );
  return createProject(user, `Copy of ${source.name}`, newFiles, source.mainFile, source.engine);
}

/* ---------------- Sharing ---------------- */

export async function addCollaborator(pid: string, email: string, role: 'editor' | 'viewer') {
  const e = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('Enter a valid email address');
  await updateDoc(doc(db, 'projects', pid), {
    memberEmails: arrayUnion(e),
    editorEmails: role === 'editor' ? arrayUnion(e) : arrayRemove(e),
  });
}

export async function removeCollaborator(pid: string, email: string) {
  await updateDoc(doc(db, 'projects', pid), { memberEmails: arrayRemove(email), editorEmails: arrayRemove(email) });
}

/* ---------------- Files ---------------- */

export function watchFiles(pid: string, cb: (files: ProjectFile[]) => void, onError?: (e: Error) => void) {
  return onSnapshot(filesCol(pid), (s) => {
    const files = s.docs.map((d) => ({ id: d.id, ...d.data() }) as ProjectFile);
    files.sort((a, b) => a.path.localeCompare(b.path));
    cb(files);
  }, onError);
}

export async function addFiles(pid: string, files: NewFile[]) {
  const text = files.filter((f) => f.kind === 'text');
  const binary = files.filter((f) => f.kind === 'binary');
  for (let i = 0; i < text.length; i += 400) {
    const batch = writeBatch(db);
    for (const f of text.slice(i, i + 400)) {
      batch.set(doc(filesCol(pid)), { path: f.path, kind: 'text', content: f.content ?? '', updatedAt: serverTimestamp() });
    }
    await batch.commit();
  }
  for (const f of binary) await uploadBinary(pid, f.path, f.blob!);
}

export async function createTextFile(pid: string, path: string, content = '') {
  const r = await addDoc(filesCol(pid), { path, kind: 'text', content, updatedAt: serverTimestamp() });
  return r.id;
}

export async function uploadBinary(pid: string, path: string, blob: Blob) {
  const fileRef = doc(filesCol(pid));
  const storagePath = `projects/${pid}/files/${fileRef.id}`;
  await uploadBytes(ref(storage, storagePath), blob);
  await setDoc(fileRef, { path, kind: 'binary', storagePath, size: blob.size, updatedAt: serverTimestamp() });
  return fileRef.id;
}

export async function saveFileContent(pid: string, fileId: string, content: string) {
  await updateDoc(doc(db, 'projects', pid, 'files', fileId), { content, updatedAt: serverTimestamp() });
}

export async function renameFile(pid: string, fileId: string, path: string) {
  await updateDoc(doc(db, 'projects', pid, 'files', fileId), { path, updatedAt: serverTimestamp() });
}

export async function deleteFile(pid: string, file: ProjectFile) {
  if (file.kind === 'binary' && file.storagePath) await deleteObject(ref(storage, file.storagePath)).catch(() => {});
  await deleteDoc(doc(db, 'projects', pid, 'files', file.id));
}

export async function fileUrl(file: ProjectFile) {
  return getDownloadURL(ref(storage, file.storagePath!));
}

/* ---------------- History (versions) ---------------- */

export function watchVersions(pid: string, cb: (v: Version[]) => void) {
  return onSnapshot(query(versionsCol(pid), orderBy('createdAt', 'desc')), (s) =>
    cb(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Version)),
  );
}

/** Snapshot all text files. (Images aren't versioned — they're kept as-is.) */
export async function saveVersion(pid: string, user: User, label: string, files: { path: string; content: string }[]) {
  const size = files.reduce((n, f) => n + f.content.length + f.path.length, 0);
  if (size > 900_000) throw new Error('Project text is too large to snapshot in one version (limit ~900 KB).');
  await addDoc(versionsCol(pid), { label: label || 'Saved version', createdBy: emailOf(user), createdAt: serverTimestamp(), files });
}

export async function restoreVersion(pid: string, version: Version, current: ProjectFile[]) {
  const batch = writeBatch(db);
  const byPath = new Map(current.filter((f) => f.kind === 'text').map((f) => [f.path, f]));
  const keep = new Set<string>();
  for (const f of version.files) {
    const existing = byPath.get(f.path);
    if (existing) {
      batch.update(doc(db, 'projects', pid, 'files', existing.id), { content: f.content, updatedAt: serverTimestamp() });
      keep.add(existing.id);
    } else {
      batch.set(doc(filesCol(pid)), { path: f.path, kind: 'text', content: f.content, updatedAt: serverTimestamp() });
    }
  }
  for (const f of byPath.values()) if (!keep.has(f.id)) batch.delete(doc(db, 'projects', pid, 'files', f.id));
  await batch.commit();
}

/* ---------------- helpers ---------------- */

async function batchDelete(refs: import('firebase/firestore').DocumentReference[]) {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    refs.slice(i, i + 400).forEach((r) => batch.delete(r));
    await batch.commit();
  }
}

export async function projectExists(pid: string) {
  return (await getDoc(doc(db, 'projects', pid))).exists();
}
