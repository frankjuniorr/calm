import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App'
import { DialogProvider } from './components/Dialogs'
import { PlayerProvider } from './components/Spotify'
import './index.css'

document.documentElement.dataset.textures = localStorage.getItem('calm.textures') === 'off' ? 'off' : 'on'

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false } } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <DialogProvider>
          <PlayerProvider>
            <App />
          </PlayerProvider>
        </DialogProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
