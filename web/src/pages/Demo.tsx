// Recruiter demo: /demo?code=XXXX -> signs into a demo account, creates two
// sample projects and opens the editor. No login page.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { signInWithCustomToken, signOut } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { createProject } from '../lib/projects';
import { TEMPLATES } from '../lib/templates';

export default function Demo() {
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const code = new URLSearchParams(window.location.search).get('code') || '';
        const res = await fetch('/api/demo-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.token) throw new Error(data.error || 'The demo could not start.');
        if (auth.currentUser) await signOut(auth);
        const { user } = await signInWithCustomToken(auth, data.token);
        try { sessionStorage.setItem('texnest-demo', '1'); } catch { /* ignore */ }
        const pick = (id: string) => TEMPLATES.find((t) => t.id === id) || TEMPLATES[0];
        const cv = pick('cv');
        await createProject(user, 'Sample CV (demo)', cv.files, cv.mainFile, cv.engine);
        const article = pick('article');
        const id = await createProject(user, 'Sample article with references (demo)', article.files, article.mainFile, article.engine);
        navigate(`/project/${id}`, { replace: true });
      } catch (e) {
        setError((e as Error).message || 'The demo could not start.');
      }
    })();
  }, [navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-emerald-50 via-white to-sky-50 p-6 text-center">
      <div className="max-w-sm">
        <div className="text-4xl">🪶</div>
        <h1 className="mt-2 text-xl font-bold">TexNest recruiter demo</h1>
        {error ? (
          <p className="mt-3 text-sm text-red-600">{error}</p>
        ) : (
          <p className="mt-3 text-sm text-slate-500">Setting up a fresh demo account with two sample projects…</p>
        )}
      </div>
    </div>
  );
}
