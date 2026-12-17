# Contributing to Lenden

Thanks for helping. Lenden handles real money, so changes are judged first on correctness and safety, then on everything else.

## Before you start
- **Bugs:** open an issue with steps to reproduce, what you expected and what happened. Never paste real SMS, phone numbers, TrxIDs, API keys or database URLs; replace them with made-up ones.
- **Security problems:** don't open an issue. Follow [SECURITY.md](SECURITY.md).
- **New features:** open an issue first and describe the problem it solves. Lenden is deliberately a self-hosted tool for one owner, not a multi-merchant service, so ideas that turn it into one are out of scope.
- **A new wallet provider or SMS wording:** include several real-format samples (with the numbers, amounts and TrxIDs changed) so the parser in `app/lib/sms-parser.ts` can be checked against them.

## Set up
Follow **Start** in the [README](README.md): Node 22, Yarn 4 through corepack, and `docker compose up -d` for Postgres, S3 and a mail inbox.

## How the code is organised
[CLAUDE.md](CLAUDE.md) is the map of the codebase: where the money logic lives, how SMS are matched, the conventions every change follows (Bangla and English copy, poisha amounts, Zod validation, server-only files). [DESIGN.md](DESIGN.md) holds the design tokens; UI changes use them, never raw colours or sizes.

A few rules that reviews check:
- All money logic stays in `app/lib/payments.server.ts`, and paying with an SMS goes only through `settle()`.
- Every user-facing string lives in both `app/locales/bn.ts` and `app/locales/en.ts`.
- Every action validates its input with Zod; admin routes call `requireStaff` or `requireAdmin`.
- Schema changes come with a migration in `prisma/migrations/`.
- Repository content (code, comments, docs, commit messages) is in English.

## Pull requests
1. Fork, branch from `main`, keep the change focused on one thing.
2. Run `yarn typecheck` and `yarn build`; both must pass (CI runs them too).
3. Describe what changed and why, and how you checked it. For UI changes, add a screenshot in both languages.
4. By opening a pull request you agree that your contribution is licensed under the project's license, the [GNU AGPL v3](LICENSE).
