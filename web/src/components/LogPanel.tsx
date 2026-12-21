import { useState } from 'react';
import { AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import type { LogIssue } from '../lib/logParser';

interface Props {
  issues: LogIssue[];
  rawLog: string;
  onJump(issue: LogIssue): void;
  onClose(): void;
}

export default function LogPanel({ issues, rawLog, onJump, onClose }: Props) {
  const [showRaw, setShowRaw] = useState(false);
  const counts = {
    error: issues.filter((i) => i.level === 'error').length,
    warning: issues.filter((i) => i.level === 'warning').length,
    typesetting: issues.filter((i) => i.level === 'typesetting').length,
  };
  const style = {
    error: 'border-red-200 bg-red-50 text-red-900',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
    typesetting: 'border-slate-200 bg-slate-50 text-slate-700',
  };
  const icon = {
    error: <AlertCircle size={15} className="text-red-600" />,
    warning: <AlertTriangle size={15} className="text-amber-600" />,
    typesetting: <Info size={15} className="text-slate-500" />,
  };

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-center gap-3 border-b border-slate-200 px-3 py-2 text-sm">
        <span className="font-semibold">Logs</span>
        <span className="text-red-600">{counts.error} errors</span>
        <span className="text-amber-600">{counts.warning} warnings</span>
        <span className="text-slate-500">{counts.typesetting} typesetting</span>
        <label className="ml-auto flex items-center gap-1 text-xs text-slate-600">
          <input type="checkbox" checked={showRaw} onChange={(e) => setShowRaw(e.target.checked)} /> Raw log
        </label>
        <button onClick={onClose} className="rounded p-1 hover:bg-slate-100" title="Back to PDF"><X size={16} /></button>
      </div>
      <div className="flex-1 overflow-auto p-3">
        {showRaw ? (
          <pre className="whitespace-pre-wrap break-all font-mono text-[11px] leading-snug text-slate-700">{rawLog || 'No log yet — compile first.'}</pre>
        ) : issues.length === 0 ? (
          <p className="text-sm text-slate-500">{rawLog ? 'No problems found. 🎉' : 'Compile to see errors and warnings here.'}</p>
        ) : (
          <ul className="space-y-2">
            {issues.map((issue, i) => (
              <li
                key={i}
                onClick={() => issue.line && onJump(issue)}
                className={`rounded border p-2 text-sm ${style[issue.level]} ${issue.line ? 'cursor-pointer hover:brightness-95' : ''}`}
              >
                <div className="flex items-start gap-2">
                  {icon[issue.level]}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium break-words">{issue.message}</div>
                    {(issue.file || issue.line) && (
                      <div className="mt-0.5 text-xs opacity-70">
                        {issue.file ?? 'main file'}{issue.line ? `, line ${issue.line}` : ''}
                      </div>
                    )}
                    {issue.context && <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] opacity-80">{issue.context}</pre>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
