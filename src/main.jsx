import axios from 'axios'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'

// 배포된 화면은 Render의 API 서버를 바로 부른다 (개발 중에는 vite 프록시)
if (import.meta.env.PROD) axios.defaults.baseURL = 'https://used-market-price.onrender.com'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

