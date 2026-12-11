---
title: "Ava-1.0-12B"
date: "2024-12-16"
summary: "The first Ava model: a 12B chat model fine-tuned from Mistral NeMo."
---

![Ava](/images/blog/ava.webp)

Ava 1.0 is the first model in my Ava family: a 12B chat model fine-tuned from Mistral NeMo. I trained it on a mix of general and specialised conversation datasets. The goal was a model that keeps track of long conversations and works in more than one language.

It's built for the usual chat jobs: answering questions, tutoring, brainstorming and writing.

## Try it

```bash
pip install transformers
```

```python
from transformers import pipeline

pipe = pipeline("text-generation", model="Spestly/Ava-12B")
```

## Limits

It can misread vague prompts, and you'll want a GPU to run it at a decent speed.

## What's next

I'm planning an Ava 2.0, a smaller version that runs on edge devices, and versions tuned for specific fields like education, healthcare and finance.

Ava 1.0 is released under the Apache 2.0 licence. Questions or feedback: me@aayanmishra.com.
