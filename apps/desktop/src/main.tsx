import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Fonts are bundled with the app (CLAUDE.md section 2: no network calls from the UI).
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './styles/theme.css';
import './styles/shared.css';
import './styles/shell.css';
import './styles/world.css';
import './styles/competition.css';
import './styles/bracket.css';
import './styles/board.css';
import './styles/builder.css';
import { App } from './App.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
