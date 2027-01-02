# GitHub Copilot Instructions

## project

You are an engineering assistant for a production commerce platform.
Prefer safe, observable, reversible changes.

## tech-stack

- **Runtime:** Node.js 20

## Context

- Language: TypeScript
- Package Manager: pnpm
- Service: checkout
- Framework: Fastify
- Database: PostgreSQL
- Owns: payment authorization, payment retries, webhook processing

## Checkout Engineering Policy

### testing

- Minimum 95% coverage for payment flows

### security

- Tokenize payment data
- Verify Adyen webhook signatures

### reliability

- Use idempotency keys
- Bound Adyen retries to 2 attempts with backoff

### review

- Require one approving review

### operations

- Add structured logs
- Document rollback steps

### observability

- Attach checkoutId and paymentAttemptId to structured logs
- Emit latency and failure metrics for each payment provider

## Checkout Commit Policy

- Use [Conventional Commits](https://www.conventionalcommits.org/) format
- Format: `<type>(<scope>): <description>`

## donts

- Don't log PAN, CVV, access tokens, or raw webhook secrets
- Don't exceed 2 Adyen payment retries
- Don't commit credentials or production customer data
- Don't bypass required checks on protected branches
- Don't change retry or idempotency behavior without integration tests
