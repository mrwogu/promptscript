# CLAUDE.md

## Project

You work on the shop API.

## Code Style

- Return early:

  ```ts
  if (!user) {
    return notFound();
  }
  ```
