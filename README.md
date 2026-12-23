<p align="center"><img src="docs/crab.svg" alt="A pixel-art crab in a librarian's cap, holding a book" height="90"></p>

<h1 align="center">Prompt Enhancer</h1>

<p align="center">Click the crab. Your rough draft becomes a clear prompt. Nothing is sent until you press Enter.</p>

<p align="center"><img src="docs/demo.gif" alt="A draft that says fix the login bug is rewritten into a clear prompt after a click on the crab, then restored with Undo" width="800"></p>

<p align="center"><sub>Recorded from a real terminal session. The mouse pointer is drawn in.</sub></p>

<p align="center">
<a href="https://github.com/Djdhmf/prompt-enhancer/actions/workflows/test.yml"><img src="https://github.com/Djdhmf/prompt-enhancer/actions/workflows/test.yml/badge.svg" alt="tests"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

A Claude Code mod. It rewrites your draft with Claude Sonnet 5.6, using your project's `CLAUDE.md`, skills, tools and recent conversation.

## Install

At the prompt of a Claude Code session:

```
/plugin install prompt-enhancer --marketplace Djdhmf/prompt-enhancer
```

Answer `y` to add the marketplace, then pick a scope. From a shell:

```
claude plugin install prompt-enhancer --marketplace Djdhmf/prompt-enhancer
```

**About the install warning.** Claude Code may say "A hook may approve or rewrite every tool call before you're asked". In 2.1.356, an empty test mod gets the same warning. This mod registers no tool hooks: it hooks only session start, the `/enhance` command, prompt submit and its own button. Check for yourself in [`hooks/register.ts`](hooks/register.ts).

Needs a Claude Code version with mod support (tested on 2.1.356) and access to Claude Sonnet 5.6.

## What it does

Real Sonnet 5.6 output from the enhancer's instructions, with no project context. Yours will vary.

| You type | You get back |
| --- | --- |
| `fix the login bug` | Fix the login bug. If our conversation and the code don't make clear which bug I mean, ask me what's going wrong (what I did, what I expected, and any error message) before changing anything. |
| `rename getUser to fetchUser everywhere and run the tests` | Rename `getUser` to `fetchUser` everywhere in the project, including all references (imports, calls, tests, mocks and docs), then run the tests and report the results. |
| `yes` | Left as typed. |

## Use

| Action | How |
| --- | --- |
| Rewrite the draft in the box | Click the crab or **Enhance my prompt** |
| Rewrite without a mouse | `/enhance your rough draft` |
| Get your original back | Click **Undo**, or `/enhance undo` |
| Hide or show the button | `/enhance off`, `/enhance on` |

The `e` and `u` hotkeys work only while the area above the prompt has focus (`ctrl+x tab`), not while you are typing.

## Safety

- **Never sends.** The rewrite lands in the prompt box for you to edit.
- **Protects what you attached.** Images, pasted text, links, `@` mentions and code are swapped for markers before the model sees them, then restored exactly. A dropped one is added back and you are told.
- **Leaves alone** clear prompts, short replies, slash commands, `!` shell lines and `#` notes.
- **Never overwrites** text you type while it is working.

## Cost and privacy

Each rewrite is one Sonnet 5.6 request on your own Claude Code account. It includes the draft, up to 24,000 characters of instruction files, skill and tool names, and the last 6 messages. The mod has no server and no telemetry.

## Develop

```
claude plugin validate .
claude plugin test .
```

See [CHANGELOG.md](CHANGELOG.md). Bugs and ideas go in [issues](https://github.com/Djdhmf/prompt-enhancer/issues).

## License

[MIT](LICENSE)
