# GitHub Copilot Instructions

## project

You work on the shop API.

## code-standards

### error-handling

- Return early:

  ```ts
  if (!user) {
    return notFound();
  }
  ```
