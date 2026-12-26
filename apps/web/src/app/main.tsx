import React from 'react';
import ReactDOM from 'react-dom/client';
import 'tokens/tokens.css';
import '@fortawesome/fontawesome-free/css/all.min.css';
import '../old/App.css';
import '../old/index.css';
import App from './App';

const root = ReactDOM.createRoot(
  document.getElementById('root') as HTMLElement
);

root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
