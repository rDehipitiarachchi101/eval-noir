import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// StrictMode deliberately mounts → unmounts → remounts in dev, which exercises
// CityScene.dispose() and proves the WebGL resources are cleaned up.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
