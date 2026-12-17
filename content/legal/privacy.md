---
title: Privacy Policy
updated: 2026-12-17
summary: What this site collects, why, who it goes to, and how to have it deleted.
---

I'm Aayan Mishra, and I run aayanmishra.com from Sydney, Australia. This policy explains what the site collects when you use it, what happens to it, and what you can ask me to do about it. It covers the whole site: the pages, Bloom (the chat), the picture and video tools, and Odyssey Playground.

The short version: you can read the site and talk to Bloom without signing in, and I don't keep your conversations. There are no ads, no analytics and no tracking cookies. Signing in is only for Odyssey Playground, and then I keep your name and email to run the waitlist, what you make there in your own Library, and a log of what you make, which I can see while the Playground is being tested.

# What the site collects, and why

**When you visit any page.** The site is hosted by Vercel. Like any web host, Vercel's servers see your IP address, your browser, the pages you open and roughly where you are (your country), and keep short-lived logs of this to run and protect the site. The site itself doesn't use your country. Your choice of light or dark mode is saved in your own browser.

**When you talk to Bloom.** What you type is sent to this site's server, which sends the conversation to an AI provider to write Bloom's reply: Groq, or Cloudflare when Groq is busy. Your conversation stays in the page you're using: the site doesn't save it, and it's gone when you close or reload the page. To stop anyone using up the site's free allowance, the server counts recent requests from each IP address. The counts are kept by Supabase, scrambled so that the address itself is never stored, and deleted after about a week. If Bloom ends a conversation because it broke the rules, the server logs the conversation's ID, the reason, and a one-line note about what happened.

Please don't share private details about yourself or anyone else with Bloom: it doesn't need them.

**When Bloom makes a picture or video.** A description of what to make is sent to Hugging Face, whose computers make it with my models (OdysseyXL and Odyssey Pro), on my own Spaces there. The finished picture or video is sent back to your browser, and lives there until you close or reload the page. This site doesn't store it. The Odyssey Pro Space keeps each full-size picture and video it makes for up to a day, so it can be downloaded, then deletes it. It also keeps each request's description and progress in its memory for 30 minutes.

**When you send Bloom a photo.** If you ask Stallion (my fighter-jet detector) to look at a photo, the photo goes straight to Ultralytics, which runs Stallion, and the result comes back to you. This site never stores the photo.

**When you sign in to Odyssey Playground.** You sign in with Google or GitHub. Supabase, which stores the Playground's accounts and waitlist for me, receives from them:

- your name and email address,
- the link to your profile picture,
- an ID for your Google or GitHub account.

If you join the waitlist, it also keeps your answer to "What would you like to make?", whether you've been let in, and the dates you joined and were let in. Signing in sets cookies on the Playground that keep you signed in; they're needed for it to work, and they aren't used for anything else. I can see the names, emails and answers of people on the waitlist, so I can decide who to let in.

**When you're let in to Odyssey Playground.** Before you use it, you're asked to confirm that you've read and accepted the [Terms](/terms), this policy and the Playground's [Testing Policy](/testing-policy). Supabase keeps a note of which version of them you accepted and when, as a record that you did.

**When you make something in Odyssey Playground.** Your description goes to Hugging Face to make it, as above. The finished picture or video is then saved to your Library, which Supabase stores for me: the file itself (a picture is kept at full size as well as a smaller copy), and the list of what's in your Library (each description, its size and when you made it). The site shows your Library to you, other people using the Playground can't see it, and you can delete anything in it at any time. So that everyone gets a fair turn, Supabase also keeps a note of how much GPU time each thing you start uses, and when, to count it against your daily share, and recent requests from your account are counted the same way as IP addresses above.

**The Playground's log.** While the Playground is being tested, Supabase also keeps a log of what happens in it: each time you start something, what you asked for, whether it was made, didn't work or was refused (and why), how long it took and how much GPU time it used, and when you delete something. The log is kept for 90 days, even if you delete the thing it's about. I, and anyone else I make an admin of the Playground, can see the log, along with what's in your Library, who has signed in and when, and how much each person has made. We use it to run the test: to see how the Playground is being used and how well it works, to fix what's broken, and to stop anything that breaks the [Terms](/terms). It isn't used for anything else.

**When you email me.** I keep your email and my reply, like anyone would.

# Signing in with Google or GitHub

When you sign in with Google or GitHub, the site only asks for your basic profile: your name, email address and profile picture. It uses them to sign you in, show your name in the Playground, and run the waitlist, and for nothing else. It doesn't use them for advertising, doesn't sell them, and doesn't share them with anyone except Supabase, which stores them for me.

This site's use and transfer of information received from Google APIs will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

# Who your information goes to

Only the services the site needs to work:

| Service | What it does for the site | What it receives |
| --- | --- | --- |
| [Vercel](https://vercel.com/legal/privacy-policy) | Hosts the site | Every visit: IP address, browser, pages |
| [Groq](https://groq.com/privacy-policy/) and [Cloudflare](https://www.cloudflare.com/privacypolicy/) | Write Bloom's replies | What you say to Bloom |
| [Hugging Face](https://huggingface.co/privacy) | Makes pictures and videos | The description of what to make |
| [Ultralytics](https://www.ultralytics.com/legal/privacy) | Runs Stallion | Photos you ask Stallion to look at |
| [Supabase](https://supabase.com/privacy) | Stores Playground accounts, the waitlist and each person's Library | Your name, email, profile picture link, waitlist answer, when you accepted the Playground's policies, what you make in the Playground with its descriptions, how much GPU time it used, the Playground's log, and scrambled counts of recent requests |
| [Google](https://policies.google.com/privacy) or [GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) | Sign you in | That you're signing in to the Playground |

Each one handles your information under its own privacy policy, linked above. Most of them are based in, or keep data in, the United States and other countries outside Australia.

I don't sell your information, I don't use it for advertising, and I don't share it with anyone else, unless the law requires me to.

# How long it's kept

- **Bloom's conversations, pictures and videos:** not kept by this site at all. They're gone when you close or reload the page.
- **Pictures and videos on Hugging Face:** up to a day on my Odyssey Pro Space, then deleted automatically.
- **Your GPU time in the Playground:** about two days, then deleted.
- **The Playground's log:** 90 days, then deleted. Deleting your account deletes your part of it straight away.
- **Your Playground Library:** until you delete it. If your access to the Playground ends, or you ask me to delete your account, everything in it is deleted too.
- **Request counts (scrambled):** about a week, then deleted.
- **Server logs:** only as long as Vercel keeps them, which is a short time.
- **Playground accounts and the waitlist:** until you ask me to delete yours, or until I close the Playground and delete them.
- **When you accepted the Playground's policies:** as long as your Playground account, so there's a record of it.
- **Emails:** in my inbox, until I delete them.

# Your choices and rights

You can use most of the site without giving it anything about you: just don't sign in to the Playground.

You can ask me, at [me@aayanmishra.com](mailto:me@aayanmishra.com), to:

- tell you what the site holds about you,
- correct it,
- delete your Playground account, waitlist entry, Library and your part of the log (which also signs you out everywhere).

I'll reply within 30 days. If you're unhappy with how I've handled your information, tell me first, and I'll try to fix it. You can also complain to the [Office of the Australian Information Commissioner](https://www.oaic.gov.au/privacy/privacy-complaints).

# Children

Odyssey Playground is for people aged 13 and over, and anyone under 18 needs a parent's or guardian's permission. If you think a child under 13 has signed in, tell me and I'll delete their account.

# Keeping it safe

The site only ever talks to these services from its own server, so the keys to them never reach your browser, and the cookies that keep you signed in can't be read by scripts on the page. The Playground's database only lets you see your own waitlist entry and Library, only the site's server can store files, and only I can let people in. Everything travels over HTTPS. No system is perfectly secure, but I keep what the site holds to the least it needs.

# Changes

If I change this policy, I'll update it here and change the date at the top. If a change affects Playground accounts in a big way, I'll say so on the Playground too.

# Contact

Questions about your privacy: [me@aayanmishra.com](mailto:me@aayanmishra.com).
