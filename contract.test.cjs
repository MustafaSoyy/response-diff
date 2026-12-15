const test = require('node:test')
const assert = require('node:assert/strict')
const {compare} = require('./engine.js')

test('values can change without changing the contract', () => {
  assert.deepEqual(compare({id: 1}, {id: 2}).changes, [])
})
test('removing a subtree reports one risk', () => {
  assert.equal(compare({user: {id: 1}}, {}).risks, 1)
})
test('changing an observed type is risky', () => {
  assert.equal(compare({id: 1}, {id: '1'}).risks, 1)
})
test('optional fields in arrays need review', () => {
  const result = compare([{id: 1}], [{id: 2}, {}])
  assert.equal(result.changes[0].reason, 'Missing in some objects')
  assert.equal(result.risks, 0)
})
test('adding a field is informational', () => {
  assert.equal(compare({}, {id: 1}).changes[0].risk, 'added')
})
