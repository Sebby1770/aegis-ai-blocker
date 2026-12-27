import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { DesktopApp } from './DesktopApp'
import './desktop.css'
import './protection-home.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DesktopApp />
  </StrictMode>,
)
import './spaces.css'
