# Samples

`.viz` files to test a reader or a player with. A program that follows the [specification](../SPEC.md#conformance) opens every file in `valid`, and refuses every file in `invalid`.

[`samples.json`](samples.json) lists them for tests: the `file`, whether it is `valid`, and `why` it is here. For invalid ones, `error` is part of what the reader in [`format`](../format) says. Yours can use its own words.

`valid/shared.viz` needs the `Shared` folder beside it.

None of them flashes, and none does any harm. `npm run samples` makes them all, from [`tools/make-samples.ts`](../tools/make-samples.ts) and the [examples](../examples).
