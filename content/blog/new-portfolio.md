---
title: "A portfolio you can talk to"
date: "2026-12-11"
summary: "I rebuilt my site around an AI that answers questions about my work. Here's what's new."
---

My old site was a regular portfolio: one long page you scrolled through to find whatever you were after. The new one starts with a chat box instead. Ask it something about me and it answers.

## Ask it anything (about me)

The home page is a chat with my AI. Ask what I'm building, where I've worked or what I code with. It answers in a sentence or two and shows a card with the details underneath. That might be my projects, experience, skills or papers, a timeline, or two or three projects side by side.

It only answers from my portfolio. Every answer comes from looking up the real entries, so it won't invent projects I haven't built, and it says so when it doesn't know something. Off-topic requests get a polite no, and if someone keeps being abusive, it ends the chat.

A few other things:

- It can search this blog too, so you can ask how a model was trained or how to run it, and it links the posts it used.
- The suggested questions on the home page answer instantly. Hit regenerate if you'd rather the AI write a fresh answer.
- Each answer comes with a few follow-up questions you can tap.
- Some terms in my bio, like diffusion or transformers, open a short explainer when you click them.

## Under the hood

The AI runs on Qwen3.8 27B through Groq, which keeps it quick. If Groq is down or out of capacity, it switches over to GLM-4.7 Flash on Cloudflare Workers AI, so the chat keeps working.

## Prefer scrolling?

Switch to Regular mode in the sidebar and you get a normal portfolio page: about, experience, projects, research, education, skills and contact. Projects now cycle through a carousel instead of growing into an endless list. Every project also has an "Ask AI" button that opens the chat with a question about it.

## The blog moved too

The blog now lives here, and every post is a plain Markdown file. While I was at it, I went back through my older posts and cut them down, so they're shorter and easier to read.

## Small things

- Light and dark themes. The switch spreads out as a circle from the button.
- Press / to start typing, and ⌘B (Ctrl+B on Windows) to show or hide the sidebar.
- Proper link previews when you share the site or a post.

Go [ask it something](/).
