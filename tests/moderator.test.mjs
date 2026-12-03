import { describe, expect, it } from 'vitest';
import { Moderator, notesMarkdown, notesReport, parseAgenda, askedToLeave, heyQuicken } from '../core/moderator.mjs';

const config = { goal: 'Pick a launch date', minutes: 30, agenda: parseAgenda('Beta status - 10\nLaunch date - 15') };

function setup(replies, options = {}) {
  let time = 1_000_000;
  const calls = [];
  const ask = async request => { calls.push(request); return replies.shift(); };
  const moderator = new Moderator(config, ask, { now: () => time, ...options });
  return { moderator, calls, advance: ms => { time += ms; } };
}
const silent = { speak: false, reason: 'none', say: '', agendaIndex: 0 };
const steer = (say, agendaIndex = 0) => ({ speak: true, reason: 'drift', say, agendaIndex });

describe('parseAgenda', () => {
  it('reads titles and minutes in common formats', () => {
    expect(parseAgenda('1. Beta status - 10\n- Launch date (15 min)\nWrap up')).toEqual([
      { title: 'Beta status', minutes: 10 }, { title: 'Launch date', minutes: 15 }, { title: 'Wrap up', minutes: null }
    ]);
  });
  it('keeps a title that is only a number phrase', () => {
    expect(parseAgenda('Q3 numbers')).toEqual([{ title: 'Q3 numbers', minutes: null }]);
  });
});

describe('Moderator', () => {
  it('stays silent during the quiet start even if the model wants to speak', async () => {
    const { moderator } = setup([steer('Back to the launch date?')]);
    moderator.heard('so anyway about my holiday in Spain last week');
    expect(await moderator.consider()).toBeNull();
  });

  it('speaks once the quiet start has passed, then waits out the gap', async () => {
    const { moderator, advance } = setup([steer('Shall we get back to the launch date?'), steer('Again, the launch date?')]);
    advance(60_000);
    moderator.heard('so anyway about my holiday in Spain last week');
    expect(await moderator.consider()).toBe('Shall we get back to the launch date?');
    moderator.spoke('Shall we get back to the launch date?');
    advance(10_000);
    moderator.heard('and the food there was really great too');
    expect(await moderator.consider()).toBeNull();
  });

  it('never says the same line twice', async () => {
    const { moderator, advance } = setup([steer('Who owns the release notes?'), steer('Who owns the release notes?')]);
    advance(60_000);
    moderator.heard('we should write release notes at some point');
    await moderator.consider();
    moderator.spoke('Who owns the release notes?');
    advance(120_000);
    moderator.heard('right, moving on to the next thing then');
    expect(await moderator.consider()).toBeNull();
  });

  it('does not call the model for filler or while muted speech is requested', async () => {
    const { moderator, calls, advance } = setup([steer('Back to the agenda?')]);
    advance(60_000);
    moderator.heard('yeah ok');
    expect(await moderator.consider()).toBeNull();
    expect(calls).toHaveLength(0);
    moderator.muted = true;
    moderator.heard('let us talk about something else entirely now');
    expect(await moderator.consider()).toBeNull();
  });

  it('tracks the agenda item and clamps it to the agenda', async () => {
    const { moderator, advance } = setup([{ ...silent, agendaIndex: 1 }, { ...silent, agendaIndex: 9 }]);
    advance(60_000);
    moderator.heard('okay the beta is fine, what about the date');
    await moderator.consider();
    expect(moderator.agendaIndex).toBe(1);
    moderator.heard('I think the fourteenth works for everyone here');
    await moderator.consider();
    expect(moderator.agendaIndex).toBe(1);
  });

  it('runs one check at a time and re-checks when more was said meanwhile', async () => {
    let release;
    const calls = [];
    const ask = request => { calls.push(request.input); return calls.length === 1 ? new Promise(resolve => { release = () => resolve(silent); }) : Promise.resolve(silent); };
    const moderator = new Moderator(config, ask);
    moderator.heard('first thing that somebody said out loud');
    const first = moderator.consider();
    moderator.heard('second thing that somebody said out loud');
    expect(await moderator.consider()).toBeNull();
    release();
    await first;
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain('second thing');
  });

  it('shows the model what Quicken already said', async () => {
    const { moderator, calls, advance } = setup([silent]);
    moderator.spoke('Who is writing the release notes?');
    advance(60_000);
    moderator.heard('I can take the release notes by Friday');
    await moderator.consider();
    expect(calls[0].input).toContain('- Who is writing the release notes?');
  });

  it('finishes without a model call when nothing was heard', async () => {
    const { moderator, calls } = setup([]);
    const notes = await moderator.finish();
    expect(calls).toHaveLength(0);
    expect(notes.decisions).toEqual([]);
  });
});

describe('askedToLeave', () => {
  it('obeys a direct instruction, including misheard names', () => {
    for (const said of ['Quicken, leave the call.', 'Quicken, please leave.', 'Okay Quicken you can go now', 'Quiggin, leave the meeting', 'Quick in, please hang up', 'Hey Quicken, can you drop off?', 'Thanks Quicken, you can leave now.'])
      expect(askedToLeave(said), said).toBe(true);
  });
  it('ignores talk that is not an instruction to Quicken', () => {
    for (const said of ['I have to leave the call in five minutes.', 'Quicken, don’t leave yet.', 'Should we ask Quicken to stay?', 'Quicken, what is next on the agenda?', 'Let us leave that for next week.', '',
      'I think Quicken is useful and when the meeting is over we will all leave together and go for lunch at the new place'])
      expect(askedToLeave(said), said).toBe(false);
  });
});

describe('Hey Quicken', () => {
  it('picks out the question, including misheard names', () => {
    expect(heyQuicken('Hey Quicken, what did we decide about the launch date?')).toBe('what did we decide about the launch date?');
    expect(heyQuicken('So, hey Quiggin who is booking the room')).toBe('who is booking the room');
    expect(heyQuicken('Hey, Quicken.')).toBe('');
  });
  it('ignores talk that does not say "Hey Quicken"', () => {
    for (const said of ['Quicken, what did we decide?', 'Hey Maya, what did we decide?', 'I think Quicken is listening', 'We had chicken for lunch', ''])
      expect(heyQuicken(said), said).toBe(null);
  });
  it('takes the next thing said as the question after a bare "Hey Quicken"', () => {
    let now = 0;
    const moderator = new Moderator(config, async () => ({}), { now: () => now });
    expect(moderator.addressed('Hey Quicken.')).toBe('');
    now += 3000;
    expect(moderator.addressed('What is next on the agenda?')).toBe('What is next on the agenda?');
    expect(moderator.addressed('And another thing entirely')).toBe(null);
    expect(moderator.addressed('Hey Quicken')).toBe('');
    now += 60_000; // too late: this is ordinary conversation again
    expect(moderator.addressed('Anyway, back to the budget')).toBe(null);
  });
  it('answers from the whole transcript', async () => {
    const calls = [];
    const moderator = new Moderator(config, async call => { calls.push(call); return { say: 'You agreed on March 14.' }; });
    moderator.heard('Let us launch on March 14 then.');
    moderator.heard('Hey Quicken, when are we launching?');
    expect(await moderator.answer('when are we launching?')).toBe('You agreed on March 14.');
    expect(calls[0].kind).toBe('answer');
    expect(calls[0].input).toContain('Let us launch on March 14 then.');
    expect(calls[0].input).toContain('The question: when are we launching?');
  });
});

describe('notesMarkdown', () => {
  it('shows the time in the reader\'s time zone, and ignores a bad one', () => {
    const at = Date.UTC(2026, 10, 30, 17, 26);
    const notes = { summary: '', decisions: [], actions: [], openQuestions: [] };
    expect(notesMarkdown({ goal: 'x' }, notes, [], at, at + 60_000, 'America/Los_Angeles')).toContain('November 30, 2026, 09:26 AM');
    expect(notesMarkdown({ goal: 'x' }, notes, [], at, at + 60_000, 'UTC')).toContain('05:26 PM');
    expect(() => notesMarkdown({ goal: 'x' }, notes, [], at, at + 60_000, 'Not/AZone')).not.toThrow();
  });

  it('writes every section and the transcript', () => {
    const notes = { recap: '', summary: 'We picked a date.', decisions: ['Launch on March 14'], actions: [{ task: 'Tell customers', owner: 'Maya', due: 'Friday' }], openQuestions: [] };
    const text = notesMarkdown(config, notes, [{ at: 61_000, who: 'Meeting', text: 'March 14 then' }, { at: 70_000, who: 'Quicken', text: 'Who tells customers?' }], 0, 600_000);
    expect(text).toContain('# Pick a launch date');
    expect(text).toContain('- Launch on March 14');
    expect(text).toContain('| Tell customers | Maya | Friday |');
    expect(text).toContain('**01:01** March 14 then');
    expect(text).toContain('**01:10 Quicken** Who tells customers?');
    expect(text).toMatch(/## Open questions\n\nNone recorded\./);
  });

  it('builds the summary page data, with insights and the lines Quicken spoke', () => {
    const notes = { recap: '', headline: 'Launch set for March 14.', summary: 'We picked a date.', insights: [{ title: 'One loose end', detail: 'Nobody owns the customer email.' }], decisions: ['Launch on March 14'], actions: [{ task: 'Tell customers', owner: '', due: '' }], openQuestions: [] };
    const report = notesReport(config, notes, [{ at: 61_000, who: 'Meeting', text: 'March 14 then' }, { at: 70_000, who: 'Quicken', text: 'Who tells customers?' }], 0, 600_000);
    expect(report.headline).toBe('Launch set for March 14');
    expect(report.minutes).toBe(10);
    expect(report.actions).toEqual([{ task: 'Tell customers', owner: 'Unassigned', due: 'No date' }]);
    expect(report.spoke).toEqual([{ at: '01:10', text: 'Who tells customers?' }]);
    expect(report.transcript[1]).toEqual({ at: '01:10', quicken: true, text: 'Who tells customers?' });
    const text = notesMarkdown(config, notes, [], 0, 600_000);
    expect(text).toContain('- **One loose end:** Nobody owns the customer email.');
  });

  it('copes with notes written before insights existed', () => {
    const report = notesReport(config, { summary: 'x', decisions: [], actions: [], openQuestions: [] }, [], 0, 60_000);
    expect(report.insights).toEqual([]);
    expect(report.headline).toBe('');
  });
});
