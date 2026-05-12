<!-- Thanks for the PR! A few quick checks before you hit submit. -->

## Summary

<!-- One or two sentences: what does this PR do, and why? -->

## Type of change

<!-- Check one or more. -->

- [ ] Bug fix
- [ ] New physics problem
- [ ] New feature / UX improvement
- [ ] Refactor / cleanup
- [ ] Docs only
- [ ] CI / tooling

## How was this tested?

<!--
For UI changes: include a screenshot or short clip if at all visual.
For generation / worker / cache changes: confirm you ran it end-to-end with at
least one real OpenRouter model.
-->

## Checklist

- [ ] `pnpm lint` passes
- [ ] `pnpm build` passes
- [ ] No secrets committed (OpenRouter keys, `.env*.local`, etc.)
- [ ] If adding a physics problem, the PR description explains what phenomenon
      it's meant to expose (chaos, stiffness, shock formation, …)
- [ ] If touching `lib/prompt.ts`, I considered whether existing cached
      simulators under `generated-simulators/` are still valid

## Related issues

<!-- e.g. Closes #12 -->
