import '@fontsource-variable/schibsted-grotesk/wght.css'
import '@fontsource-variable/schibsted-grotesk/wght-italic.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { applySettings, loadSettings } from './settings'
import './styles.css'

applySettings(loadSettings())
createRoot(document.getElementById('root')!).render(<App />)
