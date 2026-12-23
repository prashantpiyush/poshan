import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initStorage } from './db/storage';
import { listenForBack } from './lib/sheets';
import './index.css';

listenForBack();
document.addEventListener('touchstart', () => {}, { passive: true }); // lets iOS show :active feedback
void initStorage().then(() => createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>));
