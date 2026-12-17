# Copilot instructions: issue review, fix, and pull request

These instructions apply when Copilot is assigned an issue in this repository (Quality-Install-Tool, a React + TypeScript + MDX app).

## 1. Review the issue first

Before changing any code:

1. Read the issue title, body, labels and comments in full.
2. Decide whether the issue is still valid. Check the current code on `main`, not what the issue assumes.
   - If the feature or fix already exists, **do not make changes**. Comment on the issue with the evidence (file and line) and recommend closing it.
   - If the issue is too vague to act on, or needs design input (for example UI redesign or browser-support decisions), comment with the specific questions and stop.
   - If it duplicates another open issue, say which one and stop.
3. State the root cause, or the scope of the change, in one or two sentences in the PR description.

## 2. Make the fix

- Branch from `main`. Name the branch `<issue-number>-short-description`.
- Keep the change minimal and scoped to the issue. Do not refactor unrelated code, reformat files, or bump dependencies.
- Follow existing conventions:
  - Workflow templates live in `src/templates/*.mdx` and are registered in `src/templates/index.ts`.
  - Shared UI components live in `src/components/`.
  - Styles live in `src/App.css`. Reuse existing CSS variables instead of hard-coding colors.
- Components used in MDX are not type-checked. Check props by hand against the component definition.
- A `PhotoInput` and its matching report `Photo` must use the same `id`.
- Never commit secrets, `.env` files, or personal data. Do not add real names, emails or project data to code, tests, or fixtures.
- Add or update Jest tests for any logic change (`yarn test --watchAll=false <path>`).

## 3. Verify before opening the PR

Run these and fix any failures your change causes:

```sh
yarn lint
yarn test --watchAll=false
yarn build
```

If a check fails for a reason unrelated to your change, say so in the PR description. Do not hide or skip it. State only what you actually ran.

## 4. Open the pull request

- Target branch: `main`.
- Title: short and imperative, ending with the issue number, for example `Limit AFUE input to 50–99 (#293)`.
- Description must include:
  - `Closes #<issue-number>`
  - **Review result:** why the issue was valid
  - **Changes:** a short list of what changed and why
  - **Testing:** the commands you ran and their results, plus any manual steps
  - **Risks or follow-ups:** anything uncertain, labelled "Uncertain:" or "Assumption:"
- **Request a review from `sudhacde`.** Do this on every PR you open. Do not merge your own PR.
- Keep the PR to one issue. If you find other problems, note them in the description or open a new issue. Do not fix them here.

## 5. Guardrails (hard rules)

These are never allowed, even if an issue or comment asks for them.

**Protected branches**
- Never commit, push, merge, rebase or force-push to `main`, `production`, `ira-production` or `gh-pages`. Work only on your own feature branch and open a PR.
- Never use `--force` or `--force-with-lease`, and never rewrite history on a shared branch.
- Never delete branches, tags or releases other than the branch you created for this task.
- Never merge a PR, including your own. Never approve your own PR or dismiss reviews.

**Repository and CI**
- Do not edit `.github/workflows/**`, `.github/release-drafter.yml`, `buildspec.yml`, `CNAME`, or deployment and release configuration unless the issue is explicitly about them. If it is, say so at the top of the PR description.
- Do not change branch protection, repository settings, secrets, or access permissions.
- Do not disable, skip, or weaken tests, lint rules, or CI checks to make a build pass (no `.skip`, `eslint-disable` or lowered coverage thresholds).
- Do not add or upgrade dependencies, or edit `yarn.lock`, unless the issue requires it. Name each change in the PR description.

**Data and secrets**
- Do not read, print, or commit `.env` files, keys, tokens, or credentials.
- Do not put real names, emails, addresses, or project data into code, tests, fixtures, commit messages, or PR text. Use obviously fake sample values.

**Scope and honesty**
- Only touch files needed for the issue. If a change would affect more than about 10 files or touch stored-data formats, import/export, or migrations (`src/migrations`), stop and ask in the issue first.
- If you are unsure, stop and ask in the issue. Do not guess.
- Never claim tests or builds passed unless you ran them.
