---
name: split-modules
description: Split the chosen solution into modules with owners, build order and shared contracts
argument-hint: "[chosen solution, teammates and who does what]"
disable-model-invocation: true
---
User input: $ARGUMENTS

Run this ONCE for the whole team, on one laptop. If `MODULES.md` already exists, do not regenerate it. Show the modules that belong to the person asking, in build order, and stop.

Read `PROBLEM.md`, the root `CLAUDE.md` and every service `CLAUDE.md` (client, server, mlserver). If the chosen solution, the teammates' names or their preferred areas are missing, ask for them together in one message. Remember that the ML teammate owns `mlserver/` alone.

Write `MODULES.md` (repo root):
1. The solution in 3 sentences, and the ONE main flow that must work in the demo
2. A Mermaid diagram of the modules and how data moves between them
3. A module table: ID, name, purpose, owner, requirement IDs covered, depends on, must-have or optional, estimated minutes
4. For each module: features, tech and technique with a one-line reason, the folders and files it OWNS, what it gives to and needs from other modules, and what "done" means
5. Build order per person, showing what can run in parallel
6. Requirements not covered by any module, and why. If `design/reference.html` exists, also add a **screen coverage table**: every `data-screen` and every `data-component` in it → the module that builds it. Every screen must belong to exactly one module, and every `data-api` region must map to a route in the contract. Screens left out are listed here with a reason, never silently dropped.
7. Cut list: what to drop first if time runs out

Update `docs/api-contract.md` (the single source of truth, so don't create a separate contracts file) with:
- Database tables and columns
- Every API route (Express public routes and mlserver internal routes): method, path, request, response and error shape, with one JSON example
- AI output shapes (these become the Zod schemas)
- Shared names, statuses and enums
- Environment variables each module needs (names only)

Rules:
- M0 is the foundation, built first by one person and merged before anyone else branches. It includes the scaffold, all likely dependencies, the database schema, the layout, a registered stub for every route and page, and a first deployment. This keeps later branches out of shared files.
- No file is owned by two modules. Database changes go in one migration file per module in `server/db/migrations/`, named with the module ID.
- Aim for at most 3 modules per person and 45-60 minutes per module, integrated by hour 4:30.
- The first modules after M0 must produce a thin, working version of the main flow.
- Do not write detailed implementation plans or code here.

Also add any new variable names to `.env.example`, left blank, with a comment on where to get each one.

Finish by showing the module table and the decisions the team must confirm. Tell them to commit `MODULES.md` and `docs/api-contract.md` to `main` before anyone branches.
