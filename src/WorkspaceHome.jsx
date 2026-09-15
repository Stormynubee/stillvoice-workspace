import { ArrowRight, Play, Sprout } from 'lucide-react';
import { AppIcon, MoodIcon, PaperMark } from './PaperIcons.jsx';
import { apps, remainingMs, timeLabel } from './core/workspace.mjs';

const shortcuts = ['study', 'write', 'journal', 'reader', 'lab'].map(id => apps.find(app => app.id === id));
const moodNames = { focused: 'Focused', overwhelmed: 'Overwhelmed', tired: 'Tired', steady: 'Steady' };

export default function WorkspaceHome({ draft, tasks, today, focus, now, mode, openApp, openDraft, startFocus, t }) {
  const gentle = mode === 'tired';
  const agenda = tasks.filter(task => !task.completed && task.date <= today).slice(0, 3);
  const active = ['running', 'paused'].includes(focus.status);

  return <section className={'paper-home' + (gentle ? ' gentle-home' : '')}
    aria-label={t('Your workspace')}>
    <header className="paper-home-header">
      <div className="paper-wordmark"><PaperMark size={49}/>StillVoice</div>
      <button className="button home-mode" data-gesture onClick={() => openApp('modes')}>
        {mode ? <MoodIcon id={mode}/> : <Sprout size={19} aria-hidden="true"/>}{t(moodNames[mode] ?? 'Modes')}
      </button>
    </header>
    {!gentle && <h1>{t('Your workspace')}</h1>}
    <div className="paper-home-grid">
      <div className="home-work">
        <section className="home-sheet home-continue" aria-label={t('Continue')}>
          {!gentle && <h2>{t('Continue')}</h2>}
          <div className="home-draft">
            <AppIcon id="journal" size={96}/>
            <div>
              {draft && <p>{draft.title || t('Untitled draft')}</p>}
              <button className="button primary" data-gesture onClick={() => draft ? openDraft(draft.id) : openApp('write')}>
                {t(draft ? 'Resume writing' : 'Open Write')} <ArrowRight size={17} aria-hidden="true"/>
              </button>
            </div>
          </div>
        </section>
        {!gentle && <nav className="home-shortcuts" aria-label={t('Workspace apps')}>
          {shortcuts.map(app => <button key={app.id} data-gesture onClick={() => openApp(app.id)}>
            <AppIcon id={app.id} size={65}/><span>{t(app.name)}</span>
          </button>)}
        </nav>}
      </div>
      {!gentle && <section className="home-sheet home-today" aria-label={t('Today')}>
        <h2>{t('Today')}</h2>
        {agenda.length ? <ul className="home-agenda">{agenda.map(task => <li key={task.id}>
          <button data-gesture onClick={() => openApp('study')}>
            <span>{task.course || t('Study')}</span><strong>{task.title}</strong>
          </button>
        </li>)}</ul> : <button className="button home-no-tasks" data-gesture onClick={() => openApp('study')}>{t('Open Study')}</button>}
        <div className="home-focus">
          <AppIcon id="focus" size={66}/>
          <div><span>{t('Focus')}</span><time>{timeLabel(remainingMs(focus, now), focus.mode === 'stopwatch')}</time></div>
          <button className="button primary icon-button" data-gesture aria-label={t(active ? 'Open focus' : 'Start focus')}
            onClick={() => active ? openApp('focus') : startFocus()}><Play size={20} aria-hidden="true"/></button>
        </div>
      </section>}
    </div>
  </section>;
}
