---
title: "Introducing Athena-3"
date: "2025-06-09"
summary: "Athena-3 and R3, a family of multilingual models for STEM. This post covers the 14B."
---

Athena-3 is my new model family, built for STEM and for working in many languages. R3 is part of the same release. This post is about the 14B model. The other models have their own pages on Hugging Face.

**Athena-3-14B** is fine-tuned from Qwen2.5-14B-Instruct. I wanted a model that follows instructions well and reasons step by step, but still writes naturally.

## Training

I fine-tuned it with Unsloth on a single NVIDIA T4 GPU. It took about 90 minutes, using a curated instruction dataset aimed at reasoning and fluency.

## Specs

It keeps the architecture of Qwen2.5:

- 14B parameters (12.84B non-embedding) across 40 layers
- Grouped-query attention, with 40 query heads and 4 key-value heads
- Up to 131,072 tokens of context
- Over 29 languages, strongest in English and Chinese
- MIT licence

## Using it

```bash
pip install transformers
```

```python
from transformers import AutoModelForCausalLM, AutoTokenizer

model_name = "Spestly/Athena-3-14B"
model = AutoModelForCausalLM.from_pretrained(model_name, torch_dtype="auto", device_map="auto")
tokenizer = AutoTokenizer.from_pretrained(model_name)

messages = [
    {"role": "system", "content": "You are Athena, an AI assistant designed to be helpful."},
    {"role": "user", "content": "Explain the concept of entropy in thermodynamics."},
]
text = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
inputs = tokenizer([text], return_tensors="pt").to(model.device)

output = model.generate(**inputs, max_new_tokens=512)
reply = output[0][len(inputs.input_ids[0]):]
print(tokenizer.decode(reply, skip_special_tokens=True))
```

You can also use it with [Maverick Search](https://github.com/Aayan-Mishra/Maverick-Search).

## Limits

It can pick up biases from its training data, so check anything important. Its knowledge stops at August 2024, and it's better in some languages than others. Don't use it for anything safety-critical or to handle private information.

Thanks to the Qwen team for the base model, and to Unsloth for making it possible to fine-tune a 14B model on one T4. Questions: me@aayanmishra.com.
