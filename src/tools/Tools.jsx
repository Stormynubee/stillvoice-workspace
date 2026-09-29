import { lazy } from 'react'
import { Reader } from './DocumentTools.jsx'
import Recorder from './Recorder.jsx'
import { Calculator, Flashcards, LabNotebook } from './StudyTools.jsx'
import Whiteboard from './Whiteboard.jsx'
import './tools.css'

const Terminal = lazy(() => import('./Terminal.jsx'))
const Journal = lazy(() => import('./Journal.jsx'))
const Files = lazy(() => import('./Files.jsx'))

const APPS = {
  files: Files,
  reader: Reader,
  calculator: Calculator,
  recorder: Recorder,
  flashcards: Flashcards,
  whiteboard: Whiteboard,
  lab: LabNotebook,
  terminal: Terminal,
  journal: Journal,
}

export default function Tools({ app, ...props }) {
  const App = Object.hasOwn(APPS, app) ? APPS[app] : null
  return App ? <App key={app} {...props} /> : null
}
