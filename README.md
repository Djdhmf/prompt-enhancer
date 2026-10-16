# Prompt Enhancer

A Claude Code mod: a pixel-art librarian crab sits above your prompt box. Press it (or the `e` hotkey) and it rewrites your draft into a clearer, more specific prompt, using your project's `CLAUDE.md`, skills, tools and recent conversation as context.

It never sends anything. The rewrite lands back in the prompt box for you to review, edit and send.

- **Keeps your intent:** it does not add goals, files or constraints you didn't ask for.
- **Keeps attachments intact:** images, pasted text, links and `@`-mentions are protected and restored exactly as typed. If the rewrite drops one, it is added back and you are told.
- **Leaves clear prompts alone:** a prompt that is already specific, or a short reply like "yes" or "continue", is left as typed.

## Install

At the prompt of a Claude Code session:

```
/plugin install prompt-enhancer --marketplace Djdhmf/prompt-enhancer
```

Answer `y` to add the marketplace, then pick a scope. From a shell:

```
claude plugin install prompt-enhancer --marketplace Djdhmf/prompt-enhancer
```

## Use

- Type a draft, then press the crab above the prompt (or the `e` hotkey).
- `/enhance` toggles the button. `/enhance on` and `/enhance off` set it, and the choice is kept across sessions.

## Develop

```
claude plugin validate .
claude plugin test .
```

## License

MIT
