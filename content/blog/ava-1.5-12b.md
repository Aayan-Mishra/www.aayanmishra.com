---
title: "Ava-1.5-12B"
date: "2024-12-17"
summary: "Ava 1.0, trained further."
---

![Ava 1.5](/images/blog/ava-1.5.webp)

Ava 1.5 follows on from [Ava 1.0](/blog/ava-1.0-12b). I fine-tuned it again on top of 1.0 to make it better at conversation. It's the same size (12B) with the same goal: a model that follows long conversations and handles more than one language.

```python
from transformers import pipeline

pipe = pipeline("text-generation", model="Spestly/Ava-1.5-12B")
```

Like 1.0, it can misread vague prompts and runs best on a GPU. It's under the Apache 2.0 licence, and the [weights are on Hugging Face](https://huggingface.co/Spestly/Ava-1.5-12B).

Questions or feedback: me@aayanmishra.com.
