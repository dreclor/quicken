import { describe, expect, it } from 'vitest';
import { Moderator, notesMarkdown, openingLine, parseAgenda, askedToLeave } from '../core/moderator.mjs';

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

describe('openingLine', () => {
  it('names the goal and agenda', () => {
    const line = openingLine(config);
    expect(line).toContain('Pick a launch date');
    expect(line).toContain('Beta status and Launch date');
  });
  it('works with only a goal', () => {
    expect(openingLine({ goal: 'Catch up', minutes: 15, agenda: [] })).toContain('15 minutes');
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
});
