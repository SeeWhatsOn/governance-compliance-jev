# 3. Compile CEL with a name check, not a type check

Date: 2026-10-22 · Status: Accepted · Issue: #4

## Context

Each requirement's CEL expression must be checked against the bundle's declared inputs before it can run. `@bufbuild/cel` 0.6.1 (the newest release, chosen in #14) has no usable type checker: `check()` is not exported, and its internal checker only handles constants and plain identifiers, so `intent.name` already fails. At run time CEL short-circuits, so an undeclared name in a branch that doesn't run gives no error at all.

## Decision

"Compile" means parse the expression and walk its AST, rejecting any name that is not declared.

```mermaid
flowchart LR
    E[CEL expression] --> P[parse]
    P -->|syntax error| X[Compile fails]
    P --> W[Walk AST: free names]
    W -->|name not in declarations or policy.*| X
    W --> OK[Compiles] --> T[Bundle tests must pass]
    T --> A[Can be approved]
```

| Check                        | How                                                                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Syntax                       | `parse()` throws                                                                                                                               |
| Undeclared name              | AST walk; a name is known if it, or a dotted prefix, is in `declarations` or is `policy.<key>`. Macro variables (`exists(i, ...)`) are skipped |
| Undeclared input at run time | Only declared names are bound                                                                                                                  |
| Result                       | Must be `Passed`, `Needs Review`, `Failed` or `Not Applicable`                                                                                 |
| Types                        | **Not checked.** The bundle's own tests must pass before approval                                                                              |

Code: `src/decisions/cel/compile-bundle.ts`.

## Alternatives rejected

- cel-go via WASM, or another JS CEL library: a new package (ask first), and more weight than M2 needs.
- Waiting for `@bufbuild/cel` to ship a checker: no date.

## Consequences

- A type mistake (e.g. `facts.trade_instruction == 'high'` on a double) compiles and quietly returns `false`. Only a bundle test that covers that branch catches it.
- If `@bufbuild/cel` exports a full checker, swap it in behind `compileRequirement` and keep the tests.
