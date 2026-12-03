# Quicken 🐔

A moderator that speaks up in your video call. Quicken joins quietly, listens to the meeting, interrupts only when the group drifts, leaves a question unanswered, or agrees an action with no owner or date, and closes with a spoken recap. Afterwards you get notes and a transcript as a Markdown file.

There are two ways to run it. Both use the same moderator.

## 1. The website: Quicken joins the call as a participant

Someone opens the Quicken page, pastes a meeting link, and Quicken asks to join the call. Nobody installs anything.

You need Node.js 22+, an OpenAI API key, a [Recall.ai](https://www.recall.ai) API key (the service that puts the bot in the call), and `cloudflared` (`brew install cloudflared`). Recall rejects free addresses such as Gmail at sign-up; a school or work address is accepted. Use the region shown in your Recall dashboard's address.

Put the keys in a `.env` file next to `package.json`. Quicken takes its OpenAI key only from this file and ignores any `OPENAI_API_KEY` set in your terminal, so it can't quietly spend another project's key:

```
OPENAI_API_KEY=...
RECALL_API_KEY=...
RECALL_REGION=us-west-2
```

Then:

```sh
npm install
npm run web
```

It prints a public link to send to people. The link works while the command is running and changes each time. Testers also need the invite code, which is `chicken` unless you set `QUICKEN_INVITE_CODE` in `.env`; capitals don't matter. The command also prints a second link with the code built in (`…/#code=chicken`), which skips the invite field. Notes are also saved in `data/notes`.

In the call, someone clicks **Admit** when Quicken asks to join. If everyone simply hangs up, Quicken leaves too and the notes appear on the page without anyone pressing anything. Back on the page, **End meeting** makes Quicken speak a recap and leave; the notes then appear on the page. Anyone in the call can say **“Hey Quicken”** followed by a question about the meeting so far (“Hey Quicken, what did we decide about the date?”) and it answers out loud from the transcript, or says the topic has not come up. Anyone can also say **“Quicken, leave the call”**: it says a short goodbye, leaves at once without a recap, and the notes still appear on the page.

### A permanent address

`npm run web` only works while your computer is on. To host it properly, `render.yaml` describes the service for [Render](https://render.com): sign in there, choose **New › Blueprint**, pick this repository, and paste the OpenAI and Recall keys when asked. You get a fixed address such as `https://quicken.onrender.com`. On the free plan the site sleeps after 15 idle minutes and takes about a minute to wake; meetings in progress keep it awake. The invite code is the `QUICKEN_INVITE_CODE` setting on the service.

Without a Recall key, **Try it in this browser** runs the same moderator in a browser tab using that computer's microphone.

## 2. The Mac app: Quicken talks through your own Mac

```sh
npm install
npm start            # run it
npm run package      # build Quicken.dmg into release/, with your OpenAI key inside
```

With nothing else installed it runs in **speaker mode**: no headphones, Quicken talks through the Mac's speakers and your microphone carries it into the call. With [BlackHole 2ch](https://existential.audio/blackhole/) installed it uses **headphone mode**: choose "BlackHole 2ch" as the microphone in the call and wear headphones.

## How it works

```
what is said in the meeting ─► OpenAI Realtime ─► transcript ─► "should Quicken speak?" (text model)
                                                                          │ usually no
Quicken's voice in the meeting ◄─ OpenAI Realtime reads it aloud ◄────────┘ a line to say
```

- `core/moderator.mjs` — when to speak, what to say, and the notes. Pure logic, tested.
- `core/openai.mjs` — the only code that calls OpenAI.
- `src/engine.ts` — the Realtime connection, plus the audio wiring for the bot and for the Mac app.
- `server/` — the website's server and the Recall.ai calls. One process, state in memory.
- `src/Web.tsx`, `src/Bot.tsx` — the page people use, and the page the bot shows and speaks from in the call.
- `electron/`, `src/Setup.tsx`, `src/Chicken.tsx` — the Mac app.

Quicken says nothing when it joins. It stays quiet for the first 10 seconds and leaves at least 20 seconds between interruptions. Otherwise it cuts in as soon as it sees drift, a skipped question, or a task with no owner or date, rather than waiting to see whether the group sorts it out. While it talks it stops listening, so it never hears or interrupts itself.

## Develop

```sh
npm test         # moderator logic, no network
npm run replay   # a scripted meeting through the real models, no audio
npm run web:local  # the website on http://localhost:4317 only
npm run check    # type-check, build, test
```

`QUICKEN_SHOTS=<folder>` saves a picture of each window every 2 seconds. `QUICKEN_AUTOSTART="<goal>"` starts a meeting at launch and `QUICKEN_AUTOEND=<seconds>` ends it. Models and voice can be changed in `.env` (see `.env.example`).

## Not done yet

- The bot has joined real Google Meet calls: it was admitted, was heard speaking, left by itself when the call emptied, and returned notes. Hearing people and steering inside a real call are still unconfirmed. Both work with real audio in a browser tab.
- Meetings are kept in memory, so a meeting in progress is lost if the server restarts.
- The Mac app is not notarized, so macOS asks people to confirm before opening it. Headphone mode with BlackHole is untested.
- The transcript has no speaker names.
