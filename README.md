# TaskFlow API

A production-style REST API built with **Node.js, TypeScript, Express 5, PostgreSQL and Redis**.
It powers [taskflow-web](https://github.com/arjunsinghyed/taskflow-web), a React + TypeScript client.

![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)

## Highlights

- **Layered architecture**: routes → service → repository, wired with dependency injection so every layer is testable in isolation.
- **PostgreSQL** with parameterised SQL (`pg`), UUID keys, a `CHECK`-constrained status column, composite indexes for the filtered/sorted list query, and a small transactional migration runner.
- **Redis cache-aside**: tasks are cached by id and evicted on write; list pages use a **version-counter namespace**, so one `INCR` invalidates every cached page without `KEYS`/`SCAN`.
- **Redis rate limiting**: fixed-window limiter (`MULTI` + `INCR` + `EXPIRE`) shared across instances, with `X-RateLimit-*` and `Retry-After` headers.
- **Graceful degradation**: if Redis goes down, the API keeps serving from PostgreSQL and the limiter fails open.
- **Validation** of bodies, params and query strings with Zod; consistent JSON error responses.
- **Operational basics**: `/health` checks for Postgres and Redis, structured logging (pino), Helmet, CORS, graceful shutdown, multi-stage Docker image, GitHub Actions CI with real Postgres and Redis services.

## Architecture

```
HTTP ──▶ Express (helmet, cors, rate limit) ──▶ task.routes   (Zod validation)
                                                    │
                                                    ▼
                                              task.service   (cache-aside, invalidation)
                                               │         │
                                               ▼         ▼
                                     task.repository    Redis
                                               │
                                               ▼
                                          PostgreSQL
```

## Getting started

```bash
# Option 1: everything in Docker
docker compose up --build            # API on http://localhost:4000

# Option 2: run the API locally
docker compose up -d postgres redis
cp .env.example .env
npm install
npm run migrate
npm run dev
```

## API

| Method | Path              | Description                                              |
| ------ | ----------------- | -------------------------------------------------------- |
| GET    | `/health`         | Postgres and Redis status (`200` ok / `503` degraded)    |
| GET    | `/api/tasks`      | List tasks: `?status=todo\|in_progress\|done&limit=20&offset=0` |
| GET    | `/api/tasks/:id`  | Get one task                                             |
| POST   | `/api/tasks`      | Create: `{ title, description?, status?, dueDate? }`     |
| PATCH  | `/api/tasks/:id`  | Partial update                                           |
| DELETE | `/api/tasks/:id`  | Delete                                                   |

```bash
curl -X POST localhost:4000/api/tasks \
  -H 'content-type: application/json' \
  -d '{"title":"Ship v1","status":"in_progress"}'
```

## Testing

```bash
npm test          # Vitest + Supertest
npm run typecheck
```

The tests use in-memory implementations of the store and cache interfaces to cover caching, invalidation, validation, 404s and behaviour when Redis is unavailable. CI additionally runs the migrations against a real PostgreSQL service.

## Project structure

```
src/
  app.ts                 Express app factory (DI-friendly)
  server.ts              Wiring, health checks, graceful shutdown
  cache.ts               Cache interface + Redis implementation
  middleware/            Rate limiter, error handler
  tasks/                 Schema, repository, service, routes
  scripts/migrate.ts     Migration runner
db/migrations/           SQL migrations
tests/                   API tests
```

## License

MIT
