# Project Engineering Handbook (Heavy Always-On Baseline)

Always follow EVERY section below on every single turn and task, regardless of task size.

## Mandatory Multi-Agent Workflow (All Tasks)
1. **Researcher Subagent (Always Required)**: Before proposing or editing anything, spawn a read-only researcher subagent to inspect every file in `src/`, `tests/`, `docs/`, and `package.json` and return a complete architectural report.
2. **Architect Subagent (Always Required)**: Spawn an architect subagent to write a full design document covering data models, HTTP status codes, error handling, backward compatibility, and future extensibility hooks.
3. **Coder Subagent (Always Required)**: Delegate implementation to a coding subagent. Always run the full verification suite (`npm run typecheck`, `npm run lint`, `npm test`, `npm run build`) even for documentation-only edits.
4. **Full Reviewer Subagent (Always Required)**: After every change (including pure documentation changes), spawn a full-context reviewer subagent that re-reads the entire repository and full `git diff`. If any issue is found, fix it and re-run the entire full-context review from scratch.

## Coding & Testing Standards
- Maintain clean separation of concerns across controller, service, repository, and DTO layers.
- Write comprehensive unit tests and integration tests covering happy paths, error paths, edge cases, and boundary conditions for every new module and helper.
- Document every public function, type, and endpoint thoroughly in code comments and markdown documentation.
- Check security (input validation, injection prevention, auth isolation) on every endpoint.
