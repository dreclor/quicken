// Runs a scripted meeting through the real moderator and models, without audio.
// Shows where Quicken would speak and the notes it would write.   npm run replay
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODELS, askJson } from '../core/openai.mjs';
import { Moderator, notesMarkdown, openingLine, parseAgenda } from '../core/moderator.mjs';
import { loadEnv } from '../core/env.mjs';

loadEnv(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));

const config = { goal: 'Decide the launch date for the spring release', minutes: 30, agenda: parseAgenda('Beta status - 10\nLaunch date - 15\nCustomer announcement - 5') };

// [seconds since start, what was said]
const script = [
  [30, 'Okay so the beta. We have forty testers and two crash reports left, both in the export screen.'],
  [45, 'Sam, do you know if those crashes block the release or can they ship as known issues?'],
  [60, 'Before that, did anyone watch the game last night? That last minute goal was unbelievable.'],
  [75, 'I know, I could not believe the referee allowed it. I was at the stadium with my brother.'],
  [90, 'Tickets are so expensive now though. We paid nearly two hundred each.'],
  [105, 'And the parking. Do not get me started on the parking near that stadium.'],
  [120, 'My cousin has season tickets, he says the food is better this year at least.'],
  [150, 'Right, sorry. The crashes are not blockers, we can ship with them listed as known issues.'],
  [165, 'Good. So for the launch date, I would suggest March fourteenth.'],
  [180, 'March fourteenth works for engineering.'],
  [190, 'Works for marketing too. Let us lock in March fourteenth.'],
  [205, 'Great. Somebody needs to email the customers about the date. We should also update the website.'],
  [220, 'Yes definitely, that needs to happen. Okay, I think that is everything, anything else?'],
  [235, 'One thing, what is our budget for the launch event? I never got a number.'],
  [250, 'Oh also I am out next Tuesday, just so everyone knows.'],
  [262, 'Noted. I think we can wrap up then.']
];

let now = 0;
const ask = ({ kind, ...rest }) => kind === 'live'
  ? askJson({ model: MODELS.live, maxTokens: 200, fast: true, ...rest })
  : askJson({ model: MODELS.notes, maxTokens: 6000, fast: false, timeoutMs: 90_000, ...rest });
const moderator = new Moderator(config, ask, { now: () => now });

console.log(`QUICKEN (opening): ${openingLine(config)}\n`);
moderator.spoke(openingLine(config), { steering: false });
for (const [second, text] of script) {
  now = second * 1000;
  moderator.heard(text);
  console.log(`[${second}s] ${text}`);
  const started = performance.now();
  const say = await moderator.consider();
  const ms = Math.round(performance.now() - started);
  if (say) { console.log(`\n   >>> QUICKEN (${ms} ms): ${say}\n`); moderator.spoke(say); }
  else console.log(`        (silent, ${ms} ms, agenda item ${moderator.agendaIndex + 1})`);
}
now += 10_000;
const notes = await moderator.finish();
console.log(`\nQUICKEN (closing): ${notes.recap}\n`);
console.log(notesMarkdown(config, notes, [], 0, now).split('## Transcript')[0]);
