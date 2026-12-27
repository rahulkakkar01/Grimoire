import '@fontsource-variable/google-sans/index.css'
import '@fontsource-variable/google-sans/wght-italic.css'
import '@fontsource-variable/literata/index.css'
import '@fontsource-variable/literata/wght-italic.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { applySettings, loadSettings } from './settings'
import './styles.css'
import './pages.css'

applySettings(loadSettings())
createRoot(document.getElementById('root')!).render(<App />)
