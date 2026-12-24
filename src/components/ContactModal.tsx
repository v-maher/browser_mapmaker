import { useEffect, useRef, useState } from 'react';
import { X, Mail, Send, Loader2 } from 'lucide-react';

interface ContactModalProps {
  open: boolean;
  onClose: () => void;
}

const WEB3FORMS_KEY = '79592d3d-c7cb-4859-95b5-6d821f706873';

export function ContactModal({ open, onClose }: ContactModalProps) {
  const [category, setCategory] = useState('Feedback');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [botcheck, setBotcheck] = useState(false);

  const [challengeA, setChallengeA] = useState(3);
  const [challengeB, setChallengeB] = useState(4);
  const [humanAnswer, setHumanAnswer] = useState('');

  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<{ text: string; tone: 'success' | 'warn' | 'error' } | null>(
    null
  );

  const openedAtRef = useRef<number>(0);
  const lastSentAtRef = useRef<number>(0);

  const refreshChallenge = () => {
    setChallengeA(2 + Math.floor(Math.random() * 7));
    setChallengeB(1 + Math.floor(Math.random() * 8));
    setHumanAnswer('');
  };

  useEffect(() => {
    if (open) {
      openedAtRef.current = performance.now();
      refreshChallenge();
      setStatus(null);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (botcheck) return;

    if (performance.now() - openedAtRef.current < 2000) {
      setStatus({ text: 'Please take a moment before submitting.', tone: 'warn' });
      return;
    }
    if (Date.now() - lastSentAtRef.current < 30000) {
      setStatus({ text: 'Please wait 30 seconds between submissions.', tone: 'warn' });
      return;
    }
    if (Number(humanAnswer.trim()) !== challengeA + challengeB) {
      setStatus({ text: 'Incorrect math check answer — please try again.', tone: 'error' });
      refreshChallenge();
      return;
    }

    const trimmedMsg = message.trim();
    if (!trimmedMsg) return;

    setSending(true);
    setStatus(null);

    try {
      const res = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          access_key: WEB3FORMS_KEY,
          subject: `MapInASnap — ${category}`,
          from_name: 'MapInASnap User',
          email: email.trim() || undefined,
          category,
          message: trimmedMsg,
        }),
      });
      const data = (await res.json()) as { success?: boolean; message?: string };
      if (data.success) {
        lastSentAtRef.current = Date.now();
        setEmail('');
        setMessage('');
        refreshChallenge();
        setStatus({ text: 'Thanks! Your message has been sent.', tone: 'success' });
      } else {
        throw new Error(data.message || 'Submission failed');
      }
    } catch (err) {
      setStatus({
        text: `Could not send (${err instanceof Error ? err.message : 'network error'}). Please try again shortly.`,
        tone: 'error',
      });
    } finally {
      setSending(false);
    }
  };

  const statusColor =
    status?.tone === 'success'
      ? 'text-emerald-400'
      : status?.tone === 'warn'
        ? 'text-amber-300'
        : 'text-rose-400';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-100">Contact &amp; Feedback</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-xs">
          {/* Hidden honeypot */}
          <input
            type="checkbox"
            name="botcheck"
            checked={botcheck}
            onChange={(e) => setBotcheck(e.target.checked)}
            className="hidden"
            tabIndex={-1}
            autoComplete="off"
          />

          <p className="text-slate-400 leading-relaxed">
            Found a bug, have a map style idea, or noticed a data quirk? Send a quick note directly
            to the developer.
          </p>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60"
              >
                <option value="Feedback">Feedback</option>
                <option value="Bug Report">Bug Report</option>
                <option value="Feature Request">Feature Request</option>
                <option value="Data / Map Issue">Data / Map Issue</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Email (optional)</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Message</label>
            <textarea
              required
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Tell us what you'd like to see or what went wrong..."
              className="w-full px-2.5 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60 resize-none"
            />
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 text-[11px] font-mono text-slate-300">
              <span>
                Human check: {challengeA} + {challengeB} =
              </span>
              <input
                type="number"
                required
                value={humanAnswer}
                onChange={(e) => setHumanAnswer(e.target.value)}
                className="w-14 px-2 py-1 rounded-md bg-slate-950 border border-slate-800 text-center text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60"
              />
            </label>

            <button
              type="submit"
              disabled={sending}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {sending ? 'Sending...' : 'Send Feedback'}
            </button>
          </div>

          {status && <p className={`text-[11px] font-medium ${statusColor}`}>{status.text}</p>}
        </form>
      </div>
    </div>
  );
}
