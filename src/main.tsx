import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// The full font files, not the Latin-only ones: the lessons use arrows and ticks those lack.
// Browsers only download the character ranges a page uses.
import '@fontsource/limelight/400.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/ibm-plex-mono/600.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import './index.css'
import App from './App.tsx'

// StrictMode deliberately mounts → unmounts → remounts in dev, which exercises
// CityScene.dispose() and proves the WebGL resources are cleaned up.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
