import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { TestingPage } from './pages/TestingPage';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TestingPage />
  </StrictMode>,
);
