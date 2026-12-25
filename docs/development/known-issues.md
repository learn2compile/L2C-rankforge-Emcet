# Known Issues

1. (Resolved) Dashboard demo data replaced by `GET /dashboard`.
2. Mock Tests tab still shows its placeholder: the backend exists (P4a) but the screens do not (P4b).
3. Question bank holds 30 demo questions only.
4. Razorpay verified only with mocked HTTP; real checkout untested.
5. Refunds/chargebacks do not revoke Premium.
6. Dockerfile not built or run in the sandbox.
7. Frontend root config files are a reconstruction.
8. The Postgres rate limiter adds one small write per limited request; acceptable now, revisit at scale (Redis).
9. `npm run db:migrate` requires a `.env` file (`--env-file=.env`); copy `.env.example` first.
10. Dashboard milestones are progress indicators derived on the fly; there is no achievements table, so nothing is stored or awarded yet (P-achievements).
11. Dashboard accuracy counts submitted practice only; mock tests are not included until P4.
12. Full-length mocks cannot start until the question bank holds enough verified non-demo questions; the exam pattern in `content/mocks/mocks.json` is from secondary sources, not an official 2027 notice.
13. Expired mock attempts of students who never return are closed by an hourly sweep (opening one closes it immediately).
