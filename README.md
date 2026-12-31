# Response Diff

Detect changes in the structure of two JSON responses before a client release. A numeric ID becoming a string can break a consumer even when the value looks identical.

**[Open the interactive demo](https://mustafasoyy.github.io/lab/#json)** · [Automated checks](https://github.com/MustafaSoyy/response-diff/actions/workflows/test.yml)

Change the sample ID from a string to a number in both new records. Run the comparison again and inspect the remaining field coverage warning. The demo runs in your browser and can export the findings as JSON.

## Pipeline usage

Run `node engine.js --fail-on-review old.json new.json` to exit 1 for review items as well as risks. An ID missing in some array elements blocks a strict CI run. Pure additions remain informational.

## Inspect optional fields

Comparing `[{"id":1},{"id":2},{}]` with `[{"id":3},{},{}]` reports a drop from two of three objects to one of three at `/*/id`. Read `coverage.before` and `coverage.after` for the exact counts. Only object parents contribute to the denominator. Use `--fail-on-review` to flag this in CI.

## Reproduce a type change

Run from the repository root with Node.js 22+ and a Bash shell. No package installation is required.

```bash
node --test contract.test.cjs
echo '{"id":7}' > old.json
echo '{"id":"7"}' > new.json
node engine.js old.json new.json
```

The example intentionally exits with **1**. The report flags one risk at `/id` because the observed type changed from number to string. Replace the second sample with `{"id":8}` for a clean comparison.

| Exit | Meaning |
| --- | --- |
| 0 | No risks. Inspect additions and review items separately. |
| 1 | At least one field disappeared or its observed types changed. |
| 2 | Input could not be read or parsed, or nesting exceeded 100 levels. |

## Design and limits

[The engine](engine.js) groups observations by path across array items. It tracks the number of parent objects so a field present in only some items can be flagged for review. Removing a whole object produces one parent finding.

This is a comparison of samples. It cannot infer whether an API guarantees a field, detect changes to business rules or validate a formal schema. Both files are loaded in memory. Reports contain field paths and types, so review them before sharing.

[Read the regression tests](contract.test.cjs)
