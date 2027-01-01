---
name: plan-module
description: Make a detailed plan for one module using the user's input, then stop for approval
argument-hint: "[module ID] [how you want it to work]"
disable-model-invocation: true
---
Module and user input: $ARGUMENTS

Read `PROBLEM.md`, this module in `MODULES.md`, `docs/api-contract.md`, and the `CLAUDE.md` of every service the module touches. Write no feature code.

1. Check that the modules it depends on are merged. If not, say what can be mocked from `docs/api-contract.md`.
2. Ask at most 4 questions, and only where the answer changes the design. Give a recommended answer for each.
3. After the answers, write `plans/<module-id>-<name>.md`, one to two pages:
   - Goal, and the requirement IDs covered
   - What the user sees and does
   - Data flow, as a small Mermaid diagram
   - Files to create or change, one line each, all within this module's ownership
   - Build steps in order, each small enough for one commit
   - Edge cases and failure handling, including AI errors, invalid AI output (Zod) and timeouts
   - Which Gemini tier (light / medium / heavy) each AI step uses, and why
   - Tests, and the exact check that proves the module is done
   - Keys or services the USER must set up first
   - What is left out
4. Flag anything that needs a change to `docs/api-contract.md` or to a file another module owns.

Then summarise the plan in at most 8 lines and STOP. Wait for the user to say it is approved. If they ask for changes, update the plan file and ask again. When it is approved, add `Status: approved` at the top of the file.
