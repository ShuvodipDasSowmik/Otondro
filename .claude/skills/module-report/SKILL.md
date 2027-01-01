---
name: module-report
description: Write a one-page report of a finished module so the user can review and explain it
argument-hint: "[module ID]"
disable-model-invocation: true
---
Module: $ARGUMENTS

Base this on the real code and `git diff main...HEAD`, not on the plan. Write `docs/<module-id>-<name>.md`, about one page:

1. **What it does**: 3 simple sentences, and the requirement IDs it covers
2. **Architecture**: one Mermaid diagram with at most 10 boxes
3. **How it works**: the data flow in 5-8 numbered steps, naming the real files and functions
4. **Connections**: what it receives from and sends to other modules, with the routes or tables used
5. **Files changed**: a table of each file and why it changed
6. **Technique and reason**: what we used, and the simpler alternative we rejected
7. **Tested**: the checks run and their results. **Known limits**: be honest
8. **Judge questions**: the 3 hardest likely questions, with short answers

Commit the report on the module's branch. Then ask the user one of the judge questions, without showing the answer, to check that they understand the module.
After that, ask whether to merge into `main`. Merge only if they say yes, then run the checks on `main`.
