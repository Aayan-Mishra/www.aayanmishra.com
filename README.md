# aayanmishra.com

My portfolio. By default it's a chat: ask about my work and an AI agent answers from the portfolio's own data, showing projects, experience and posts as cards. Regular mode is a classic one-page portfolio, and the blog is written in Markdown.

## How it works

- **Next.js** (App Router), deployed on Vercel.
- **Chat:** `app/api/chat/route.ts` streams answers. The model calls tools (`lib/server/tools.ts`) that return slices of `lib/portfolio.ts`, so it can only answer from what's on the site. Groq answers first, with Cloudflare Workers AI as the backup.
- **Blog search:** the AI searches the posts with a small BM25 search engine (`lib/server/blog-search.ts`).
- **Resume:** `content/resume.md` is the source for both the PDF and the agent's `read_resume` tool. After editing it, rebuild the PDF with `python3 scripts/build-resume.py` (needs `pip install reportlab` and macOS's Times New Roman).
- **Content:** projects, experience and skills live in `lib/portfolio.ts`. Posts are Markdown files in `content/blog/` (copy `_template.md` to start one).

## Running it

```bash
npm install
cp .env.example .env.local   # then add at least one AI provider key
npm run dev
```
