# Expense API Reference

Base URL (local): `http://127.0.0.1:3000`

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Health check (`{ "status": "ok" }`) |
| `POST` | `/expenses` | Create an expense (`date`, `category`, `description`, `amountCents`) |
| `GET` | `/expenses` | List expenses sorted by `date`, optional `?category=<name>` |
| `GET` | `/expenses/:id` | Retrieve a single expense by UUID |
| `DELETE` | `/expenses/:id` | Delete an expense by UUID (`204 No Content`) |

## Expense Schema
- `date`: `YYYY-MM-DD` (valid UTC calendar date)
- `category`: `food` | `transport` | `lodging` | `software` | `other`
- `description`: 1..200 non-whitespace characters
- `amountCents`: positive integer (`1..100000000`)
