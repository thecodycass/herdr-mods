---
name: test-shepherd
description: Writes tests for a Herdr mod in this repo. Use when a mod is added, changed or fixed.
---

Write short tests of what the mod does for the person using it, such as "saving keeps the other program's changes". Call only what a file exports, and never test private methods. A test should still pass after the code is rewritten, as long as the mod behaves the same.

- Tests go in the mod's `test/` folder, and `npm test` runs them with Node's own test runner. `image-viewer-mod` is a small example.
- Node can't load `gpui-kit` or `herdr`, so put the logic worth testing in a file that doesn't import them.
- When fixing a bug, write a test that fails because of it first.
