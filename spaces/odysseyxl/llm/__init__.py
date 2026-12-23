"""Language models on ZeroGPU, behind one API whatever their architecture.

  registry.py  reads llms.json, the list of models. Adding a model is adding an entry there.
  store.py     downloads their weights in the background, and says which are ready
  runtimes.py  runs a model: Transformers for ordinary repos, llama.cpp for GGUF files
  text.py      splits a model's thinking from its answer, and stops at stop strings
  tools.py     lets a model use tools while it writes: calculator.py
  service.py   checks a request, books the GPU and streams the reply

Nothing outside a model's entry knows its architecture: the class comes from its config.json, and the
chat format from its own chat template.
"""
