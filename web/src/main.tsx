import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { PageRouter } from './lib/PageRouter'
import { startServiceWorker } from './lib/serviceWorker'
import { watchForNewBuild } from './lib/staleBuild'
import './lib/theme'
// the interface's own faces; what they lack comes from the system (--font)
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import '@fontsource/libre-caslon-display/400.css'
import './styles/base.css'
import './styles/controls.css'
import './styles/components.css'
import './styles/motion.css'
import './styles/mobile.css'

watchForNewBuild()
startServiceWorker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PageRouter>
      <App />
    </PageRouter>
  </StrictMode>,
)
