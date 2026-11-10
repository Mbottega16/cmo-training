import React, { useCallback, useState } from 'react';
import { Film, ListVideo } from 'lucide-react';
import type { AppStore } from '../store';
import { FilmBreakdownStudio } from './FilmBreakdownStudio';
import { TemplateLibrary } from './TemplateLibrary';
import { Toast } from './ui';

export type CoachFilmView = 'athlete' | 'templates';

interface CoachFilmTabProps {
  store: AppStore;
  athleteId: string;
  view: CoachFilmView;
  /** Real links for each view, so the back button and new tabs work. */
  hrefs: Record<CoachFilmView, string>;
  onAthleteChange: (id: string) => void;
  onViewChange: (view: CoachFilmView, athleteId?: string) => void;
}

/** The coach's Film tab (also on the owner's dev page): one athlete's film, or the template library. */
export const CoachFilmTab: React.FC<CoachFilmTabProps> = ({ store, athleteId, view, hrefs, onAthleteChange, onViewChange }) => {
  const [sent, setSent] = useState<string | null>(null);
  const clearSent = useCallback(() => setSent(null), []);
  const count = store.state.templates.length;

  const link = (key: CoachFilmView, label: string, icon: React.ReactNode) => (
    <a
      href={hrefs[key]}
      onClick={e => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        onViewChange(key);
      }}
      aria-current={view === key ? 'page' : undefined}
      className={`flex-1 sm:flex-initial min-h-[44px] px-4 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition ${
        view === key ? 'bg-brand-surface text-white border border-brand-orange' : 'text-slate-400 hover:text-white border border-transparent'
      }`}
    >
      <span aria-hidden="true">{icon}</span>
      {label}
    </a>
  );

  return (
    <div className="space-y-4">
      <nav aria-label="Film views" className="flex gap-1 p-1 rounded-xl bg-brand-card border border-brand-border w-full sm:w-fit">
        {link('athlete', 'Athlete film', <Film className="w-4 h-4" />)}
        {link('templates', `Templates (${count})`, <ListVideo className="w-4 h-4" />)}
      </nav>
      {sent && <Toast message={sent} onDone={clearSent} />}
      {view === 'templates' ? (
        <TemplateLibrary
          store={store}
          onSent={(id, message) => {
            setSent(message);
            onViewChange('athlete', id);
          }}
        />
      ) : (
        <FilmBreakdownStudio store={store} mode="coach" athleteId={athleteId} onAthleteChange={onAthleteChange} />
      )}
    </div>
  );
};
