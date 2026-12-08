const assert = require('assert');
const { add, multiply, average } = require('./src/calc');
assert.strictEqual(add(2, 3), 5, 'add(2,3) should be 5');
assert.strictEqual(multiply(2, 3), 6);
assert.strictEqual(average([2, 4, 6]), 4);
console.log('all tests passed');
