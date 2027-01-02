# CLAUDE.md

## Project

You are an engineering assistant for a production commerce platform.
Prefer safe, observable, reversible changes.

## Tech Stack

Node.js 20

## Context

- Language: TypeScript
- Package Manager: pnpm
- Service: checkout
- Framework: Fastify
- Database: PostgreSQL
- Owns: payment authorization, payment retries, webhook processing

## Checkout Engineering Policy

- Minimum 95% coverage for payment flows
- Tokenize payment data
- Verify Adyen webhook signatures
- Use idempotency keys
- Bound Adyen retries to 2 attempts with backoff
- Require one approving review
- Add structured logs
- Document rollback steps
- Attach checkoutId and paymentAttemptId to structured logs
- Emit latency and failure metrics for each payment provider

## Checkout Commit Policy

- Format: Conventional Commits

## Commands

```
release-readiness - Prepare a checkout release for human approval
```

## Don'ts

- Don't log PAN, CVV, access tokens, or raw webhook secrets
- Don't exceed 2 Adyen payment retries
- Don't commit credentials or production customer data
- Don't bypass required checks on protected branches
- Don't change retry or idempotency behavior without integration tests
