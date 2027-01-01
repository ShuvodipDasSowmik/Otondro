---
name: read-spec
description: Turn the official problem statement into a clear, complete PROBLEM.md
argument-hint: "[path to the problem PDF or file]"
disable-model-invocation: true
---
Source: $ARGUMENTS
If no path is given, look in `docs/spec/`. If there is nothing there, ask for it.

Read the ENTIRE source, including tables, footnotes, images and appendices. Write no code.
Then write `PROBLEM.md` (repo root) so a tired student can understand the whole problem in 5 minutes.

Use this order:
1. **In one paragraph**: the problem, who has it, and what we must build
2. **Users and interactions**: each user, what they do and what the system does back, step by step
3. **Deliverables**: most important first, with format and deadline
4. **Requirements**: a table with ID (R1, R2...), requirement, must / should / optional, and source page or section
5. **Data, inputs and outputs**: formats, fields, limits, APIs provided
6. **Do** and **Don't**
7. **How we are judged**: only what the source says
8. **Unclear or contradictory points**: the question to ask the organisers, and the safe assumption until they answer
9. **Ideas for us**: 2-3 complete possible solutions, each with its whole pipeline and the modules it needs. Make AI the core of each solution, not an add-on. The team will give feedback and ideas to firm up the plan.

Rules:
- Cut repetition and keep descriptions short and simple. Never remove a requirement, number, limit, name, format or deadline. Copy those exactly.
- Do not invent requirements. Mark anything you inferred as "(inferred)".
- Use simple English and short sentences.

Before finishing, go through the source again section by section and check that every requirement and constraint appears in PROBLEM.md. Fix any gaps.
Then tell the user how many requirements you found, the 3 easiest to miss, and any page you could not read clearly.
Remind them to compare PROBLEM.md with the original, and to choose one solution as a team before `/split-modules`.
