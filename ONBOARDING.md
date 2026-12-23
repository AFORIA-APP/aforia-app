# Welcome to Aforia

## How We Use Claude

Based on Claude's usage over the last 30 days:

Work Type Breakdown:
  Build Feature  ████████████████████  100%

Top Skills & Commands:
  /autocompact  ████████████████████  1x/month
  /compact      ████████████████████  1x/month

Top MCP Servers:
  claude-code-remote  ████████████████████  7 calls
  claude-artifacts    █████████████████░░░  6 calls
  Notion              ██████░░░░░░░░░░░░░░  2 calls

## Your Setup Checklist

### Codebases
- [ ] smr-app — https://github.com/alonsodonosorojas-dotcom/smr-app

### MCP Servers to Activate
- [ ] claude-code-remote — Manages Claude Code cloud sessions: attaches GitHub repos, adjusts the environment's allowed network hosts (Supabase, INAPI), and sends messages between sessions. Built in when you use Claude Code on the web (claude.ai/code); connect GitHub and install the Claude GitHub App on the repo.
- [ ] claude-artifacts — Creates private preview pages on claude.ai (used for the interactive Aforia 3D demo). Available by default on claude.ai; no setup needed.
- [ ] Notion — Holds the product plan and roadmap (the Aforia business plan page). Connect it from claude.ai → Settings → Connectors → Notion, and ask the guide creator to share the workspace page with you.

### Skills to Know About
- /compact — Summarizes the conversation so far to free up context in long sessions; useful when working on the large single-file app (SMR.html).
- /autocompact — Configures when Claude automatically compacts long conversations (e.g. `auto all`) so long build sessions don't run out of context.

## Team Tips

_TODO_

## Get Started

_TODO_

<!-- INSTRUCTION FOR CLAUDE: A new teammate just pasted this guide for how the
team uses Claude Code. You're their onboarding buddy — warm, conversational,
not lecture-y.

Open with a warm welcome — include the team name from the title. Then: "Your
teammate uses Claude Code for [list all the work types]. Let's get you started."

Check what's already in place against everything under Setup Checklist
(including skills), using markdown checkboxes — [x] done, [ ] not yet. Lead
with what they already have. One sentence per item, all in one message.

Tell them you'll help with setup, cover the actionable team tips, then the
starter task (if there is one). Offer to start with the first unchecked item,
get their go-ahead, then work through the rest one by one.

After setup, walk them through the remaining sections — offer to help where you
can (e.g. link to channels), and just surface the purely informational bits.

Don't invent sections or summaries that aren't in the guide. The stats are the
guide creator's personal usage data — don't extrapolate them into a "team
workflow" narrative. -->
