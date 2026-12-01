import { createRoot } from 'react-dom/client';
import { Bot } from './Bot';
import { Chicken } from './Chicken';
import { Guide } from './Guide';
import { History } from './History';
import { Setup } from './Setup';
import { Web } from './Web';
import './style.css';

// One bundle, four screens:
//   Mac app:  the setup window, and the floating chicken (#chicken)
//   Website:  the page people use (/), and the page the meeting bot shows (/bot)
const inApp = 'quicken' in window;
const screen = inApp
  ? (location.hash === '#chicken' ? 'chicken' : 'setup')
  : (location.pathname.startsWith('/bot') ? 'bot' : 'web');

document.body.className = `${screen}-window`;
createRoot(document.getElementById('root')!).render(
  screen === 'chicken' ? <Chicken /> : screen === 'setup' ? <Setup /> : screen === 'bot' ? <Bot /> : <><Web /><Guide /><History /></>
);
