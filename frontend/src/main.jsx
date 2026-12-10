import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { installTranslateGuard } from './utils/translateSafe';

installTranslateGuard();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
