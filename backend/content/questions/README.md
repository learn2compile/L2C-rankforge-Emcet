# Question files

Put question files here as `*.json`. `npm run questions:import` loads every file in this folder.

- `demo-questions.json` – **demo content for development only** (30 simple questions, `source.kind: "demo"`). It is not exam content and is never counted as verified practice content. Remove it with `npm run questions:remove-demo` once real files are loaded. Demo files are refused when `NODE_ENV=production` unless you pass `--allow-demo`.
- Real files: any other `*.json` name, for example `ap-2023-math-pyq.json` or `rankforge-math-algebra-v1.json`.

## File format (version 1)
```json
{
  "version": 1,
  "questions": [
    {
      "externalId": "ap-2023-math-0001",
      "topic": { "subject": "math", "name": "Quadratic equations" },
      "stem": "The roots of x^2 - 5x + 6 = 0 are:",
      "options": ["2 and 3", "-2 and -3", "1 and 6", "-1 and -6"],
      "correctOption": 1,
      "explanation": "x^2 - 5x + 6 = (x - 2)(x - 3).",
      "difficulty": "easy",
      "source": { "kind": "previous_year", "exam": "AP", "year": 2023, "note": "Shift 1, Q12" },
      "reviewStatus": "verified"
    }
  ]
}
```
Rules (checked before anything is saved):
- `externalId`: 3-64 characters (letters, digits, `_`, `.`, `-`), unique across all files. It is how a re-import updates the same question.
- `topic.subject` is `math`, `physics` or `chemistry`; `topic.name` must match a topic name in the syllabus exactly.
- 2 to 6 different options; `correctOption` is the 1-based position of the right one.
- `source.kind` is `previous_year` (needs `exam` AP/TS and `year`), `rankforge_original`, or `demo`.
- `reviewStatus`: `draft` or `verified`. Only `verified` questions count in the app, and they need an explanation.
- Stems and options are plain text; use LaTeX between `$...$` for maths once the client renders it.

## Commands (run from the backend folder)
- `npm run questions:validate` – check every file, touch nothing (no database needed)
- `npm run questions:import -- --dry-run` – show what would be created/updated, save nothing
- `npm run questions:import` – import (all or nothing)
- `npm run questions:remove-demo` – delete all demo questions
