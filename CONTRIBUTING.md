# Contributing

Corrections, questions and ideas are welcome. Open an issue, or send a pull request for something small.

## Change the format

[SPEC.md](SPEC.md) counts, and everything else here follows it. There are files and players out there, so changes are careful:

- **A better text** that changes no rule can go in at any time.
- **A new optional field** keeps `format` at 1, as players ignore what they don't know.
- **Anything that breaks existing files or players** needs a new number, and so a very good reason.

Please open an issue before you write a change to the rules. Say what can't be done today, and what a player has to do for it.

A change to the rules needs all of these together: the text, [the schema](schema/manifest.schema.json), the code in [`format`](format), and samples in [`tools/make-samples.ts`](tools/make-samples.ts) that show what is allowed now and what isn't.

Morphyre Visualizers has a copy of the files in `format`, so it has to be updated after a change to them.

## Before you send something

    npx tsc --noEmit
    npm test

The tests play visualizers in Google Chrome. Without Chrome, they skip that.

If you changed the examples or the packer, run `npm run samples` first, which makes the files in `samples` again.

Examples have to be your own work, under the [MIT license](LICENSE), and pass `node tools/viz.ts test`. Please don't add one that flashes, not even as a bad example.

## Report a security problem

If a `.viz` file can get out of [its limits](SPEC.md#security) in the player here, please don't describe that in a public issue. Use "Report a vulnerability" in the Security tab of this repository.
