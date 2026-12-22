import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { PageRouter } from './lib/PageRouter'
import './lib/theme'
import './styles/base.css'
import './styles/components.css'
import './styles/motion.css'
import './styles/mobile.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PageRouter>
      <App />
    </PageRouter>
  </StrictMode>,
)
