import React, { useCallback, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Send, Trash2, Upload } from 'lucide-react';
import type { FilmReview, TemplateClip } from '../types';
import type { AppStore } from '../store';
import { cycleIndex, DRILL_CATEGORIES, templateCategories, uid, validTemplate } from '../logic';
import { now as clockNow } from '../clock';
import { useClipSource } from '../clips';
import { plural } from '../format';
import { Modal, Switch, Toast, type ToastTone } from './ui';

interface TemplateLibraryProps {
  store: AppStore;
  /** After the coach sends a clip to an athlete: open that athlete's film, with this message. */
  onSent: (athleteId: string, message: string) => void;
}

const ALL = '';

const ProblemNote: React.FC<{ message: string }> = ({ message }) => (
  <div className="bg-brand-orange/10 border border-brand-orange/30 rounded-xl px-4 py-3 text-xs text-orange-200 flex items-start gap-2" role="alert">
    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" /> {message}
  </div>
);

const field = 'w-full bg-brand-surface border border-brand-border rounded-xl px-3 py-2.5 text-base sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-brand-orange';
const button = 'min-h-[44px] px-3 rounded-xl border text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50';

/**
 * The coach's template library: drill and teaching clips that play one after another and loop for good.
 * Only the coach and the owner see it. Sending a clip copies it into one athlete's film.
 */
export const TemplateLibrary: React.FC<TemplateLibraryProps> = ({ store, onSent }) => {
  const { state, dispatch, backend } = store;
  const media = backend.media;
  // Demo clips stay in this browser (up to 300 MB); the free Supabase plan takes files up to 50 MB.
  const maxMb = backend.kind === 'supabase' ? 50 : 300;

  const [category, setCategory] = useState(ALL);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [autoNext, setAutoNext] = useState(true);
  const [title, setTitle] = useState('');
  const [newCategory, setNewCategory] = useState(DRILL_CATEGORIES[0]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [sendTo, setSendTo] = useState('');
  const clearToast = useCallback(() => setToast(null), []);
  const closeSend = useCallback(() => setSendOpen(false), []);

  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** Start the next clip as soon as it loads: set when the rotation moves on during playback. */
  const playWhenReady = useRef(false);

  const categories = templateCategories(state.templates);
  const activeCategory = categories.some(c => c.name === category) ? category : ALL;
  const playlist = activeCategory ? state.templates.filter(t => t.category === activeCategory) : state.templates;
  const index = Math.max(0, playlist.findIndex(t => t.id === currentId));
  const current: TemplateClip | undefined = playlist[index];
  const source = useClipSource(media, current);
  const isPlaying = () => Boolean(videoRef.current && !videoRef.current.paused && !videoRef.current.ended);

  /** Move the rotation one clip forward or back. With one clip, start it again. */
  const step = (direction: 1 | -1, keepPlaying: boolean) => {
    if (!current) return;
    const next = playlist[cycleIndex(playlist.length, index, direction)];
    if (next.id === current.id) {
      const video = videoRef.current;
      if (!video) return;
      video.currentTime = 0;
      if (keepPlaying) void video.play().catch(() => undefined);
      return;
    }
    playWhenReady.current = keepPlaying;
    setCurrentId(next.id);
  };

  const choose = (id: string) => {
    playWhenReady.current = isPlaying();
    setCurrentId(id);
  };

  const onReady = (video: HTMLVideoElement) => {
    if (!playWhenReady.current) return;
    playWhenReady.current = false;
    void video.play().catch(() => source.report('Tap play to watch the next clip.'));
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProblem(null);
    if (!file.type.startsWith('video/')) {
      setProblem('That file is not a video.');
      return;
    }
    if (file.size > maxMb * 1048576) {
      setProblem(`That clip is ${Math.round(file.size / 1048576)} MB. Clips can be up to ${maxMb} MB. Trim it, or record at 720p, then try again.`);
      return;
    }
    const id = uid('t');
    const template: TemplateClip = {
      id,
      title: title.trim() || file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Drill clip',
      category: newCategory.trim() || DRILL_CATEGORIES[0],
      videoKey: `templates/${id}`,
      addedAt: clockNow().toISOString()
    };
    const invalid = validTemplate(template);
    if (invalid) {
      setProblem(invalid);
      return;
    }
    setBusy(true);
    try {
      await media.put(template.videoKey!, file);
      const r = await dispatch({ type: 'template.add', template }, { quiet: true });
      if (!r.ok) {
        void media.remove(template.videoKey!).catch(() => undefined);
        setProblem(r.message || 'The clip could not be added.');
        return;
      }
      setTitle('');
      setCategory(ALL); // show the new clip whatever filter was on
      playWhenReady.current = false;
      setCurrentId(id);
      setToast({ message: r.message || 'Template added.', tone: 'good' });
    } catch (err) {
      setProblem(err instanceof Error && err.message ? err.message : 'The clip could not be saved. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const removeCurrent = async () => {
    if (!current || !window.confirm(`Remove “${current.title}” from templates? Athlete films made from it stay.`)) return;
    const removing = current;
    const nextId = playlist.length > 1 ? playlist[cycleIndex(playlist.length, index, 1)].id : null;
    const r = await dispatch({ type: 'template.remove', templateId: removing.id }, { quiet: true });
    if (!r.ok) {
      setToast({ message: r.message || 'The template could not be removed.', tone: 'bad' });
      return;
    }
    if (removing.videoKey) void media.remove(removing.videoKey).catch(() => undefined);
    setCurrentId(nextId);
    setToast({ message: r.message || 'Template removed.', tone: 'good' });
  };

  const openSend = () => {
    setProblem(null);
    setSendTo(prev => (state.players.some(p => p.id === prev) ? prev : state.players[0]?.id ?? ''));
    setSendOpen(true);
  };

  const sendToAthlete = async () => {
    const athlete = state.players.find(p => p.id === sendTo);
    if (!current || !athlete) return;
    setBusy(true);
    const film: FilmReview = { id: uid('f'), playerId: athlete.id, title: current.title, uploadedAt: clockNow().toISOString(), notes: [], voiceNotes: [], drawings: [] };
    try {
      if (current.videoKey) {
        // A copy in the athlete's own folder: they can watch it, and removing the template later doesn't break it.
        film.videoKey = `films/${athlete.id}/${uid('vid')}`;
        await media.copy(current.videoKey, film.videoKey);
      } else {
        film.videoUrl = current.videoUrl;
      }
      const r = await dispatch({ type: 'film.add', film }, { quiet: true });
      if (!r.ok) {
        if (film.videoKey) void media.remove(film.videoKey).catch(() => undefined);
        setProblem(r.message || 'The clip could not be sent.');
        return;
      }
      setSendOpen(false);
      onSent(athlete.id, `Sent “${current.title}” to ${athlete.name}. Add notes and drawings here; ${athlete.name} sees them in Film.`);
    } catch (err) {
      setProblem(err instanceof Error && err.message ? err.message : 'The clip could not be sent. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="bg-brand-card border border-brand-border rounded-2xl p-4" aria-labelledby="templates-title">
        <h2 id="templates-title" className="text-base font-bold text-white">
          Templates
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          Drill and teaching clips. They play one after another and start again at the end. Only you and the owner see them, until you send
          one to an athlete.
        </p>
      </section>

      {toast && <Toast message={toast.message} tone={toast.tone} onDone={clearToast} />}
      {problem && !sendOpen && <ProblemNote message={problem} />}

      {current ? (
        <>
          {categories.length > 1 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Show templates by category">
              {[{ name: ALL, count: state.templates.length }, ...categories].map(c => (
                <button
                  key={c.name || 'all'}
                  type="button"
                  aria-pressed={activeCategory === c.name}
                  onClick={() => {
                    playWhenReady.current = false;
                    setCategory(c.name);
                    setCurrentId(null);
                  }}
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold transition ${
                    activeCategory === c.name ? 'border-brand-orange bg-brand-orange/10 text-white' : 'border-brand-border bg-brand-surface text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {c.name || 'All'} ({c.count})
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <section className="lg:col-span-2 bg-brand-card border border-brand-border rounded-2xl overflow-hidden" aria-label="Now playing">
              <div className="relative aspect-video bg-black">
                <video
                  ref={videoRef}
                  src={source.src}
                  controls
                  playsInline
                  preload="metadata"
                  onLoadedMetadata={e => source.onLoaded(e.currentTarget)}
                  onCanPlay={e => onReady(e.currentTarget)}
                  onEnded={() => autoNext && step(1, true)}
                  onError={e => source.onError(e.currentTarget)}
                  className="absolute inset-0 w-full h-full object-contain"
                />
                {source.error && (
                  <div className="absolute inset-x-0 bottom-12 bg-black/80 text-xs text-orange-200 px-3 py-2" role="alert">
                    {source.error}
                  </div>
                )}
              </div>
              <div className="p-4 space-y-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white break-words">{current.title}</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {current.category} · clip {index + 1} of {playlist.length}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => step(-1, isPlaying())} className={`${button} border-brand-border bg-brand-surface text-slate-200 hover:border-slate-500`}>
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" /> Previous
                  </button>
                  <button type="button" onClick={() => step(1, isPlaying())} className={`${button} border-brand-border bg-brand-surface text-slate-200 hover:border-slate-500`}>
                    Next <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={openSend}
                    disabled={busy || state.players.length === 0}
                    className={`${button} border-transparent bg-brand-action hover:bg-brand-actionHover text-white`}
                  >
                    <Send className="w-4 h-4" aria-hidden="true" /> Send to an athlete
                  </button>
                  <button
                    type="button"
                    onClick={removeCurrent}
                    disabled={busy}
                    aria-label={`Remove “${current.title}” from templates`}
                    className={`${button} min-w-[44px] border-brand-border bg-brand-surface text-slate-400 hover:border-red-500/40 hover:text-red-400`}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="text-xs">
                  <Switch
                    checked={autoNext}
                    onChange={() => setAutoNext(v => !v)}
                    label="Play the next clip automatically"
                    description="At the end of the list, the rotation starts again from the first clip."
                  />
                </div>
              </div>
            </section>

            <section className="bg-brand-card border border-brand-border rounded-2xl p-4 space-y-3" aria-labelledby="rotation-title">
              <h3 id="rotation-title" className="text-sm font-bold text-white">
                Rotation · {plural(playlist.length, 'clip')}
              </h3>
              <ol className="space-y-2">
                {playlist.map((t, i) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => choose(t.id)}
                      aria-current={t.id === current.id ? 'true' : undefined}
                      className={`w-full min-h-[44px] text-left px-3 py-2 rounded-xl border transition flex items-center gap-3 ${
                        t.id === current.id ? 'border-brand-orange bg-brand-orange/10' : 'border-brand-border bg-brand-surface hover:border-slate-500'
                      }`}
                    >
                      <span className="text-xs font-mono text-slate-400 w-5 shrink-0" aria-hidden="true">
                        {i + 1}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-white truncate">{t.title}</span>
                        <span className="block text-[11px] text-slate-400">{t.id === current.id ? `Playing · ${t.category}` : t.category}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </>
      ) : (
        <p className="bg-brand-card border border-dashed border-brand-border rounded-2xl p-6 text-center text-sm text-slate-400">
          No templates yet. Add the first clip below.
        </p>
      )}

      <section className="bg-brand-card border border-brand-border rounded-2xl p-4 space-y-3" aria-labelledby="add-template-title">
        <div>
          <h3 id="add-template-title" className="text-sm font-bold text-white">
            Add a template
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Pick a clip from this device. Up to {maxMb} MB each; short clips (under a minute) work best. Use only film you are allowed to share.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
          <label className="sm:col-span-2 block">
            <span className="block text-xs font-semibold text-slate-300 mb-1">Title</span>
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Two-ball pound series" className={field} />
          </label>
          <label className="sm:col-span-2 block">
            <span className="block text-xs font-semibold text-slate-300 mb-1">Category (pick or type your own)</span>
            <input list="template-categories" value={newCategory} onChange={e => setNewCategory(e.target.value)} maxLength={60} className={field} />
            <datalist id="template-categories">
              {DRILL_CATEGORIES.map(c => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
          <div>
            <input ref={fileRef} type="file" accept="video/*" className="hidden" onChange={handleFile} aria-label="Template clip" />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              className={`${button} w-full border-transparent bg-brand-action hover:bg-brand-actionHover text-white`}
            >
              <Upload className="w-4 h-4" aria-hidden="true" /> {busy ? 'Saving…' : 'Choose clip'}
            </button>
          </div>
        </div>
      </section>

      {sendOpen && current && (
        <Modal title="Send to an athlete" subtitle={current.title} onClose={closeSend}>
          <div className="space-y-4 text-sm">
            <p className="text-slate-300">
              This copies the clip into the athlete's film. You can add notes and drawings there, and the athlete sees it in their Film tab.
            </p>
            {problem && <ProblemNote message={problem} />}
            <div className="space-y-2" role="radiogroup" aria-label="Athlete">
              {state.players.map(p => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={sendTo === p.id}
                  onClick={() => setSendTo(p.id)}
                  className={`w-full min-h-[44px] text-left px-3 py-2 rounded-xl border transition ${
                    sendTo === p.id ? 'border-brand-orange bg-brand-orange/10 text-white' : 'border-brand-border bg-brand-surface text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <span className="font-semibold">{p.name}</span>
                  {p.level && <span className="text-xs text-slate-400"> · {p.level}</span>}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={closeSend} className={`${button} flex-1 border-brand-border text-slate-300`}>
                Cancel
              </button>
              <button
                type="button"
                onClick={sendToAthlete}
                disabled={busy || !sendTo}
                className={`${button} flex-1 border-transparent bg-brand-action hover:bg-brand-actionHover text-white`}
              >
                <Send className="w-4 h-4" aria-hidden="true" /> {busy ? 'Sending…' : 'Send'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
