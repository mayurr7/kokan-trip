import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App'
import { FeedbackProvider } from './components/ui'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode><HashRouter><FeedbackProvider><App /></FeedbackProvider></HashRouter></StrictMode>,
)
