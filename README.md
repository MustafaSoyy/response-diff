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

This is a comparison of samples. It cannot infer whether an API guarantees a field, detect changes to business rules or validate the full JSON Schema specification. Standard JSON mode loads one document at a time. Reports contain field paths and types, so review them before sharing.

[Read the regression tests](contract.test.cjs)

## Large samples and explicit contracts

```sh
printf '%s\n' '{"id":1}' '{"id":2}' > old.ndjson
printf '%s\n' '{"id":3}' '{}' > new.ndjson
echo '{"/*":"object","/*/id":"number"}' > fields.json
node engine.js --ndjson --schema fields.json old.ndjson new.ndjson
```

The command exits 1 because the second new record lacks an ID. Each nonblank line is an array element. Streaming keeps path statistics and a line buffer in memory, so many distinct keys or a very long line still increase memory use. Use ordinary JSON mode for formatted multi-line documents.

The optional contract checks the new sample. Each path must occur and match one type (object, array, string, number, boolean or null). A field is required on every observed parent. Specify parent paths too if they are required. Empty arrays have no observed child paths. Use an empty key for the root, * for array elements and ~0, ~1, ~2 for literal tilde, slash and star. Invalid input or a malformed contract exits 2.

## TestPilot · timed contract check
Run `node timing.cjs https://example.org/data.json baseline.json 1500` with your own public JSON endpoint and local baseline. One request measures elapsed milliseconds through body download, including connection overhead. No redirects. The limit is 1 MiB and 5 seconds. Exit 1 means a schema risk or exceeded budget. Exit 2 means the check could not complete. Reports include field names and types, so review before sharing.

## TestPilot browser suite

With Chrome and Python installed, run the following from this repository.

```sh
python -m pip install playwright==1.51.0
git clone --depth 1 https://github.com/MustafaSoyy/mustafasoyy.github.io.git portfolio
python testpilot.py portfolio
```

The runner serves the local checkout on loopback. Six checks cover JSON type changes, invalid input and duplicate CSV records at two viewport widths. Open report/index.html or report/report.pdf, or read report/results.json. A failed scenario captures the page as PNG and exits nonzero. Each CI run retains its report for 14 days. Use only trusted portfolio code and synthetic examples.
