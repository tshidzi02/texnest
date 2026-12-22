import { useState } from 'react';
import { Download, Loader2, Type, X } from 'lucide-react';
import { addFont } from '../lib/api';

interface Props {
  projectId: string;
  fonts: string[];
  busy: boolean; // a compile is running
  onAdded(): void;
}

/** "This font isn't on TexNest yet. Download it?" */
export default function MissingFonts({ projectId, fonts, busy, onAdded }: Props) {
  const [working, setWorking] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  const many = fonts.length > 1;

  const download = async () => {
    setWorking(true);
    setErrors([]);
    const results = await Promise.allSettled(fonts.map((f) => addFont(projectId, f)));
    setErrors(results.flatMap((r) => (r.status === 'rejected' ? [(r.reason as Error).message] : [])));
    setWorking(false);
    if (results.some((r) => r.status === 'fulfilled')) onAdded();
  };

  return (
    <div role="status" className="border-b border-sky-200 bg-sky-50 px-3 py-2.5 text-sm text-sky-950">
      <div className="flex items-start gap-2">
        <Type size={16} className="mt-0.5 shrink-0 text-sky-700" />
        <div className="min-w-0 flex-1">
          <p>
            <strong className="break-words">{fonts.join(', ')}</strong> {many ? "aren't" : "isn't"} on TexNest yet. Download {many ? 'them' : 'it'} from Google Fonts and add {many ? 'them' : 'it'} for all projects?
          </p>
          {errors.map((e) => <p key={e} className="mt-1 text-red-700">{e}</p>)}
          <button
            onClick={download}
            disabled={working || busy}
            className="mt-2 flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 font-medium text-white hover:bg-sky-800 disabled:opacity-60"
          >
            {working ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
            {working ? 'Downloading…' : errors.length ? 'Try again' : 'Download and add'}
          </button>
        </div>
        <button onClick={() => setHidden(true)} className="rounded p-1 hover:bg-sky-100" title="Not now" aria-label="Not now"><X size={15} /></button>
      </div>
    </div>
  );
}
