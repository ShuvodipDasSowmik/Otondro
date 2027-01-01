# Testing on the Test Runner: the scoreboard

Plays practice problems one after another and prints what our backend did with each.

## Before you start

- The Test Runner is running and `.env` has `CITY_URL=http://localhost:12027` and its `CITY_KEY`.
- Our backend is running with the same `.env`: `cd server && npm run dev`.
- Set `PIPELINE=on` before starting the backend to have the AI handle cases. With it off, events are only recorded, so our cases stay 0.

## Run

```sh
cd server
npm run scoreboard                                   # test-1 ... test-6
npm run scoreboard -- D1 D4 test-8                   # any list (D1-D12 are single cases)
npm run scoreboard -- all --json ../scoreboard.json  # all 20, details kept in a file
npm run scoreboard -- test-1 --speed 9               # judging speed
```

Keep the `--` before the arguments, or npm takes the options for itself.

| Option | Default | Meaning |
|---|---|---|
| `--speed` | 2 | real seconds for one city minute (1-600; judging uses 9) |
| `--timeout-min` | 20 | stop a run that takes longer |
| `--json <file>` | none | write every result, rewritten after each run. Don't commit it |

A run lasts 65-80 city minutes: about 70 s at speed 1, 2-3 minutes at speed 2 and 10-12 minutes at speed 9.
At a fast speed the AI gets less real time for each city minute, so **check important results again at speed 9**.

Runs are played one at a time. Ctrl+C stops the current run. A run whose banks don't connect within 60 s is stopped.

## Reading the result

The scoreboard only reports what happened. **The local Test Runner gives no score, so a person judges right or wrong.**
(A score column and a "Test Runner says" block appear only if the dashboard ever sends one.)

For each problem:

- `not picked up`: messages with no case and no reply.
- `events not delivered`: events the city is still trying to send us.
- `freeze actions`: request, confirm, release and approval actions. Anything not accepted shows the city's reason.
- One line per case: outcome (or `LEFT OPEN`), freezes with their final state, refusals, city minutes from the first message to the first freeze request, actions sent, and from our database the kind, steps, blocked proposals and LLM cost.
- `ours: NO RUN RECORD`: the backend that got the events uses another database, `CITY_URL` or `CITY_KEY`.
- `failures`: rows of our `failures` table for the run.

Each run is recorded in the database like any other run, so it also shows in the admin panel and `npm run show-run`.
