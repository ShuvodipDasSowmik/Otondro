# ML service

`POST /analyze` follows stolen money across accounts and lists the evidence for and against each one. It never decides to freeze. Request and response: `docs/api-contract.md`.

- **Tracing:** plain code, every transfer once, in time order. Stolen money leaves first, checked against FIFO and proportional.
- **Unusual payments:** robust z-score against the account's own past. No trained model, because there are no confirmed fraud cases to learn from.
- **Output:** reasons, doubts, transfer ids and the most we may freeze. No LLM calls, nothing stored.
- **`POST /match-case`:** does a message belong to a known case? Adds up weighted signs (Fellegi-Sunter record linkage). Names match across Bangla and Latin spelling.
- **`POST /link-cases`:** cases whose stolen money reached the same account.
- **`POST /similar-corrections`:** officer corrections of cases like this one (Gower similarity).
- **Known limit:** an honest person who sells something to the thief can look involved (`maybeHonest`).

```
pip install -r requirements-dev.txt
pytest                      # tests
python -m benchmark.run     # made-up bank with known answers
python -m benchmark.matching
python -m benchmark.corrections
uvicorn app.main:app --host 127.0.0.1 --port 8000
```
